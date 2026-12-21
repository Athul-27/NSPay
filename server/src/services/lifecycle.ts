import type { Prisma, RequestType } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { AppError } from "../lib/errors.js";
import { toUsd } from "../lib/rates.js";
import { evaluateBudget, type BudgetVerdict } from "./policy.js";
import { currentStep } from "./approval.js";
import { notify } from "./notifications.js";
import { validateStatusTransition, type StatusTransition } from "./status.js";
import type { AuthUser } from "../middleware/auth.js";

export interface TravelInput {
  origin: string;
  destination: string;
  domestic: boolean;
  departDate: string;
  returnDate: string;
  travelers: number;
  estimatedCost?: number;
  currency?: string;
}

export interface CreateRequestInput {
  type: RequestType;
  title: string;
  description: string;
  amount: number;
  currency: string;
  quantity?: number | null;
  deadline?: Date | null;
  projectId?: string | null;
  department: string;
  travel?: TravelInput | null;
}

const REQUEST_INCLUDE = {
  createdBy: { select: { id: true, name: true, email: true, department: true } },
  approvalSteps: {
    orderBy: { stepOrder: "asc" as const },
    include: { approver: { select: { id: true, name: true } } },
  },
  travelRequest: { include: { reimbursements: { include: { receipts: true } } } },
};

function monthStart(): Date {
  const d = new Date();
  d.setDate(1);
  d.setHours(0, 0, 0, 0);
  return d;
}

function matchPolicy(
  policies: Array<{ department: string; category: string | null; monthlyLimitUsd: Prisma.Decimal }>,
  type: RequestType
) {
  return (
    policies.find((p) => p.category === type) ??
    policies.find((p) => p.category === null) ??
    null
  );
}

async function checkBudget(
  department: string,
  type: RequestType,
  amount: number,
  currency: string
): Promise<BudgetVerdict> {
  const start = monthStart();
  const [policies, monthRequests] = await Promise.all([
    prisma.budgetPolicy.findMany({ where: { isActive: true, department } }),
    prisma.purchaseRequest.findMany({
      where: {
        department,
        status: { in: ["PENDING", "APPROVED", "PAID"] },
        createdAt: { gte: start },
      },
    }),
  ]);

  const policy = matchPolicy(policies, type);
  const limitUsd = policy ? Number(policy.monthlyLimitUsd) : null;
  const additionUsd = toUsd(amount, currency);
  const spendUsd = monthRequests.reduce(
    (sum, r) => sum + toUsd(Number(r.amount), r.currency),
    0
  );
  const verdict = evaluateBudget(spendUsd, additionUsd, limitUsd);
  if (!verdict.allowed) {
    throw new AppError(422, "Budget limit exceeded for this department this month", {
      monthlySpendUsd: verdict.monthlySpendUsd,
      additionUsd: verdict.additionUsd,
      limitUsd: verdict.limitUsd,
    });
  }
  return verdict;
}

export async function createAndSubmitRequest(input: CreateRequestInput, user: AuthUser) {
  const verdict = await checkBudget(input.department, input.type, input.amount, input.currency);

  const template = await prisma.approvalTemplate.findFirst({
    where: { isActive: true, requestType: input.type },
    include: { steps: { orderBy: { stepOrder: "asc" } } },
  });

  const request = await prisma.purchaseRequest.create({
    data: {
      type: input.type,
      title: input.title,
      description: input.description,
      amount: input.amount,
      currency: input.currency,
      quantity: input.quantity ?? null,
      deadline: input.deadline ?? null,
      projectId: input.projectId ?? null,
      department: input.department,
      budgetWarning: verdict.warning,
      status: template ? "PENDING" : "APPROVED",
      createdById: user.id,
      ...(input.travel
        ? {
            travelRequest: {
              create: {
                origin: input.travel.origin,
                destination: input.travel.destination,
                domestic: input.travel.domestic,
                departDate: new Date(input.travel.departDate),
                returnDate: new Date(input.travel.returnDate),
                travelers: input.travel.travelers,
                estimatedCost: input.travel.estimatedCost ?? null,
                currency: input.travel.currency ?? input.currency,
              },
            },
          }
        : {}),
      ...(template
        ? {
            approvalSteps: {
              create: template.steps.map((s) => ({
                approverId: s.approverId,
                stepOrder: s.stepOrder,
                templateId: template.id,
              })),
            },
          }
        : {}),
    },
    include: {
      approvalSteps: { orderBy: { stepOrder: "asc" }, include: { approver: true } },
      travelRequest: true,
      createdBy: true,
    },
  });

  if (template && template.steps.length > 0) {
    const first = template.steps[0];
    await notify(
      first.approverId,
      "APPROVAL_REQUIRED",
      "Approval needed",
      `${user.name} submitted "${request.title}" (${request.type}) — you are step ${first.stepOrder}.`
    );
  } else {
    await notify(
      user.id,
      "AUTO_APPROVED",
      "Request auto-approved",
      `"${request.title}" had no active approval template and was auto-approved.`
    );
  }

  return request;
}

export async function createDraftRequest(input: CreateRequestInput, user: AuthUser) {
  return prisma.purchaseRequest.create({
    data: {
      type: input.type,
      title: input.title,
      description: input.description,
      amount: input.amount,
      currency: input.currency,
      quantity: input.quantity ?? null,
      deadline: input.deadline ?? null,
      projectId: input.projectId ?? null,
      department: input.department,
      status: "DRAFT",
      createdById: user.id,
    },
    include: REQUEST_INCLUDE,
  });
}

export async function transitionRequestStatus(
  requestId: string,
  user: AuthUser,
  next: StatusTransition
) {
  const request = await prisma.purchaseRequest.findUnique({
    where: { id: requestId },
    include: { approvalSteps: { orderBy: { stepOrder: "asc" } } },
  });
  if (!request) throw new AppError(404, "Request not found");
  validateStatusTransition(request.status, next, user, request.createdById);

  if (next === "PAID") {
    const updated = await prisma.purchaseRequest.update({
      where: { id: requestId },
      data: { status: "PAID" },
      include: REQUEST_INCLUDE,
    });
    await notify(
      request.createdById,
      "PAID",
      "Request paid",
      `"${request.title}" has been marked as paid.`
    );
    return updated;
  }

  const verdict = await checkBudget(
    request.department,
    request.type,
    Number(request.amount),
    request.currency
  );

  const template = await prisma.approvalTemplate.findFirst({
    where: { isActive: true, requestType: request.type },
    include: { steps: { orderBy: { stepOrder: "asc" } } },
  });

  const stepsTemplate =
    request.approvalSteps.length === 0 && template !== null && template.steps.length > 0
      ? template
      : null;
  const status = request.approvalSteps.length > 0 || template !== null ? "PENDING" : "APPROVED";

  const updated = await prisma.purchaseRequest.update({
    where: { id: requestId },
    data: {
      status,
      budgetWarning: verdict.warning,
      ...(stepsTemplate
        ? {
            approvalSteps: {
              create: stepsTemplate.steps.map((s) => ({
                approverId: s.approverId,
                stepOrder: s.stepOrder,
                templateId: stepsTemplate.id,
              })),
            },
          }
        : {}),
    },
    include: REQUEST_INCLUDE,
  });

  if (stepsTemplate) {
    const first = stepsTemplate.steps[0];
    await notify(
      first.approverId,
      "APPROVAL_REQUIRED",
      "Approval needed",
      `${user.name} submitted "${request.title}" (${request.type}) — you are step ${first.stepOrder}.`
    );
  } else if (status === "APPROVED") {
    await notify(
      request.createdById,
      "AUTO_APPROVED",
      "Request auto-approved",
      `"${request.title}" had no active approval template and was auto-approved.`
    );
  }

  return updated;
}

export async function decideRequest(
  requestId: string,
  user: AuthUser,
  decision: "APPROVED" | "REJECTED",
  comment?: string
) {
  const request = await prisma.purchaseRequest.findUnique({
    where: { id: requestId },
    include: {
      approvalSteps: { orderBy: { stepOrder: "asc" } },
      createdBy: true,
    },
  });
  if (!request) throw new AppError(404, "Request not found");
  if (request.status !== "PENDING") {
    throw new AppError(409, `Request is already ${request.status}`);
  }
  const step = currentStep(request.approvalSteps);
  if (!step) throw new AppError(409, "No pending approval step");
  if (step.approverId !== user.id && user.role !== "ADMIN") {
    throw new AppError(403, "You are not the current approver for this step");
  }

  await prisma.approvalStep.update({
    where: { id: step.id },
    data: { status: decision, comment: comment ?? null, decidedAt: new Date() },
  });

  if (decision === "REJECTED") {
    await prisma.approvalStep.updateMany({
      where: { requestId, status: "PENDING" },
      data: { status: "SKIPPED" },
    });
    await prisma.purchaseRequest.update({
      where: { id: requestId },
      data: { status: "REJECTED" },
    });
    await notify(
      request.createdById,
      "REJECTED",
      "Request rejected",
      `"${request.title}" was rejected by ${user.name}${comment ? `: ${comment}` : ""}.`
    );
    return { requestId, status: "REJECTED" as const };
  }

  const remaining = request.approvalSteps.filter(
    (s) => s.status === "PENDING" && s.id !== step.id
  );
  if (remaining.length === 0) {
    await prisma.purchaseRequest.update({
      where: { id: requestId },
      data: { status: "APPROVED" },
    });
    await notify(
      request.createdById,
      "APPROVED",
      "Request approved",
      `"${request.title}" has been fully approved.`
    );
    return { requestId, status: "APPROVED" as const };
  }

  const next = currentStep(remaining);
  if (next) {
    await notify(
      next.approverId,
      "APPROVAL_REQUIRED",
      "Approval needed",
      `${user.name} approved a step of "${request.title}" — your approval is step ${next.stepOrder}.`
    );
  }
  return { requestId, status: "PENDING" as const, nextStepOrder: next?.stepOrder ?? null };
}