import type { Prisma, RequestType } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { AppError } from "../lib/errors.js";
import {
  asFormResponses,
  parseFormFields,
  validateFormResponses,
} from "../lib/dynamicForms.js";
import { fetchRates, toInrWithRates } from "../lib/rates.js";
import { combineWarnings, evaluateBudget, type BudgetVerdict } from "./policy.js";
import { activateFirstStep, currentStep, needsAdminRouting, pickTemplate, slaDueAt } from "./approval.js";
import { findDuplicateRequests } from "./duplicate.js";
import { detectAnomalies, type AnomalyWarning } from "./anomalies.js";
import {
  canCancelRequest,
  canEditRequest,
  validateStatusTransition,
  type StatusTransition,
} from "./status.js";
import { notify } from "./notifications.js";
import { recordAudit } from "./audit.js";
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
  passportNumber?: string | null;
  visaRequired?: boolean;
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
  budgetOverride?: boolean;
  overrideReason?: string;
  formResponses?: Record<string, unknown> | null;
}

export function validateBudgetOverride(
  input: Pick<CreateRequestInput, "budgetOverride" | "overrideReason">,
  user: AuthUser
): void {
  if (!input.budgetOverride) return;
  if (user.role !== "ADMIN") {
    throw new AppError(403, "Only admins can override budget limits");
  }
  const reason = input.overrideReason?.trim() ?? "";
  if (reason.length < 10) {
    throw new AppError(400, "overrideReason is required and must be at least 10 characters");
  }
}

export interface UpdateRequestInput {
  title?: string;
  description?: string;
  amount?: number;
  currency?: string;
  quantity?: number | null;
  deadline?: Date | null;
  projectId?: string | null;
}

const REQUEST_INCLUDE = {
  createdBy: { select: { id: true, name: true, email: true, department: true } },
  approvalSteps: {
    orderBy: { stepOrder: "asc" as const },
    include: {
      approver: { select: { id: true, name: true } },
      template: { select: { id: true, name: true, quorum: true, formFields: true } },
      decisions: {
        orderBy: { decidedAt: "asc" as const },
        include: { approver: { select: { id: true, name: true } } },
      },
    },
  },
  travelRequest: { include: { reimbursements: { include: { receipts: true } } } },
  receipts: true,
};

function monthStart(): Date {
  const d = new Date();
  d.setDate(1);
  d.setHours(0, 0, 0, 0);
  return d;
}

function matchPolicy(
  policies: Array<{ department: string; category: string | null; monthlyLimitInr: Prisma.Decimal }>,
  type: RequestType
) {
  return (
    policies.find((p) => p.category === type) ??
    policies.find((p) => p.category === null) ??
    null
  );
}

function withNumericBounds<
  T extends { minAmountInr: Prisma.Decimal | null; maxAmountInr: Prisma.Decimal | null }
>(templates: T[]) {
  return templates.map((t) => ({
    ...t,
    minAmountInr: t.minAmountInr === null ? null : Number(t.minAmountInr),
    maxAmountInr: t.maxAmountInr === null ? null : Number(t.maxAmountInr),
  }));
}

export function fxRateFor(rates: Record<string, number>, currency: string): number {
  return rates[currency.toUpperCase()] ?? 1;
}

export function inrSnapshot(amount: number | null, rate: number): number | null {
  return amount === null ? null : Math.round(amount * rate * 100) / 100;
}

function snapshotOrCompute(
  row: { amount: Prisma.Decimal; currency: string; amountInr: Prisma.Decimal | null },
  rates: Record<string, number>
): number {
  return row.amountInr === null
    ? toInrWithRates(Number(row.amount), row.currency, rates)
    : Number(row.amountInr);
}

export interface ReroutePlan {
  rebuild: boolean;
  needsAdmin: boolean;
}

export function planReroute<T extends { id: string; steps: unknown[] }>(
  amountOrCurrencyChanged: boolean,
  hasSteps: boolean,
  template: T | null,
  currentTemplateId: string | null
): ReroutePlan {
  if (!amountOrCurrencyChanged || !hasSteps) {
    return { rebuild: false, needsAdmin: false };
  }
  const needsAdmin = needsAdminRouting(template);
  const routedTemplateId = needsAdmin ? null : (template as T).id;
  const rebuild = routedTemplateId !== currentTemplateId;
  return { rebuild, needsAdmin: rebuild && needsAdmin };
}

async function checkBudget(
  department: string,
  type: RequestType,
  amount: number,
  currency: string,
  projectId: string | null = null,
  budgetOverride = false
): Promise<BudgetVerdict> {
  const start = monthStart();
  const rates = await fetchRates();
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
  const limitInr = policy ? Number(policy.monthlyLimitInr) : null;
  const additionInr = toInrWithRates(amount, currency, rates);
  const spendInr = monthRequests.reduce(
    (sum, r) => sum + snapshotOrCompute(r, rates),
    0
  );
  const deptVerdict = evaluateBudget(spendInr, additionInr, limitInr);
  if (!deptVerdict.allowed && !budgetOverride) {
    throw new AppError(422, "Budget limit exceeded for this department this month", {
      monthlySpendInr: deptVerdict.monthlySpendInr,
      additionInr: deptVerdict.additionInr,
      limitInr: deptVerdict.limitInr,
    });
  }

  let warning = deptVerdict.warning;
  if (projectId !== null) {
    const [projectBudget, projectRequests] = await Promise.all([
      prisma.projectBudget.findUnique({ where: { projectId } }),
      prisma.purchaseRequest.findMany({
        where: {
          projectId,
          status: { in: ["PENDING", "APPROVED", "PAID"] },
          createdAt: { gte: start },
        },
      }),
    ]);
    if (projectBudget !== null && projectBudget.isActive) {
      const projectLimitInr = Number(projectBudget.monthlyLimitInr);
      const projectSpendInr = projectRequests.reduce(
        (sum, r) => sum + snapshotOrCompute(r, rates),
        0
      );
      const projected = projectSpendInr + additionInr;
      if (projected > projectLimitInr && !budgetOverride) {
        throw new AppError(422, `Project budget exceeded for ${projectId} this month`, {
          monthlySpendInr: projectSpendInr,
          additionInr,
          limitInr: projectLimitInr,
        });
      }
      if (projected > projectLimitInr * 0.8) {
        const pct = Math.round((projected / projectLimitInr) * 100);
        warning = combineWarnings(
          warning,
          `This request puts project ${projectId} at ${pct}% of its monthly budget limit.`
        );
      }
    }
  }

  return { ...deptVerdict, warning };
}

export async function createAndSubmitRequest(
  input: CreateRequestInput,
  user: AuthUser
): Promise<{ request: Prisma.PurchaseRequestGetPayload<{ include: typeof REQUEST_INCLUDE }>; duplicateWarnings: Array<{ id: string; title: string; amount: number; currency: string; createdAt: Date; createdByName: string }>; anomalies: AnomalyWarning[] }> {
  validateBudgetOverride(input, user);
  const verdict = await checkBudget(
    input.department,
    input.type,
    input.amount,
    input.currency,
    input.projectId ?? null,
    input.budgetOverride ?? false
  );

  const rates = await fetchRates();
  const amountInr = toInrWithRates(input.amount, input.currency, rates);
  const requestRate = fxRateFor(rates, input.currency);
  const travelCurrency = input.travel?.currency ?? input.currency;
  const travelRate = fxRateFor(rates, travelCurrency);

  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const recentRequests = await prisma.purchaseRequest.findMany({
    where: {
      createdById: user.id,
      status: { not: "DRAFT" },
      createdAt: { gte: weekAgo },
    },
  });
  const duplicateWarnings = findDuplicateRequests(
    { createdById: user.id, amountInr, title: input.title },
    recentRequests.map((r) => ({
      id: r.id,
      title: r.title,
      amount: Number(r.amount),
      currency: r.currency,
      createdAt: r.createdAt,
      createdById: r.createdById,
      amountInr: snapshotOrCompute(r, rates),
    }))
  ).map((r) => ({
    id: r.id,
    title: r.title,
    amount: r.amount,
    currency: r.currency,
    createdAt: r.createdAt,
    createdByName: user.name,
  }));

  const templates = await prisma.approvalTemplate.findMany({
    where: { isActive: true, requestType: input.type },
    include: { steps: { orderBy: { stepOrder: "asc" } } },
  });
  const template = pickTemplate(withNumericBounds(templates), amountInr);
  if (input.formResponses != null && template !== null) {
    const templateFormFields = parseFormFields(template.formFields);
    if (templateFormFields.length > 0) {
      validateFormResponses(input.formResponses, templateFormFields);
    }
  }
  const needsRouting = needsAdminRouting(template);

  let admin: { id: string } | null = null;
  if (needsRouting) {
    admin = await prisma.user.findFirst({
      where: { role: "ADMIN" },
      select: { id: true },
    });
    if (!admin) {
      throw new AppError(
        422,
        "No active approval template for this request - submission blocked until an administrator configures one"
      );
    }
  }

  const stepRows = activateFirstStep(
    needsRouting
      ? [{ approverId: admin!.id, stepOrder: 1, templateId: null }]
      : template!.steps.map((s) => ({
          approverId: s.approverId,
          stepOrder: s.stepOrder,
          templateId: template!.id,
        }))
  );

  const request = await prisma.purchaseRequest.create({
    data: {
      type: input.type,
      title: input.title,
      description: input.description,
      amount: input.amount,
      currency: input.currency,
      amountInr,
      fxRateToInr: requestRate,
      quantity: input.quantity ?? null,
      deadline: input.deadline ?? null,
      projectId: input.projectId ?? null,
      department: input.department,
      budgetWarning: verdict.warning,
      budgetOverride: input.budgetOverride ?? false,
      overrideReason: input.budgetOverride ? (input.overrideReason ?? null) : null,
      status: "PENDING",
      createdById: user.id,
      ...(input.formResponses != null
        ? { formResponses: input.formResponses as Prisma.InputJsonValue }
        : {}),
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
                estimatedCostInr: inrSnapshot(input.travel.estimatedCost ?? null, travelRate),
                fxRateToInr: input.travel.estimatedCost != null ? travelRate : null,
                passportNumber: input.travel.passportNumber ?? null,
                visaRequired: input.travel.visaRequired ?? false,
              },
            },
          }
        : {}),
      approvalSteps: { create: stepRows },
    },
    include: REQUEST_INCLUDE,
  });

  await recordAudit(user, "request.created", "PurchaseRequest", request.id, {
    title: request.title,
    type: request.type,
    amount: Number(request.amount),
    currency: request.currency,
    department: request.department,
    status: request.status,
    templateId: needsRouting ? null : template!.id,
    adminRouted: needsRouting,
    travelRequestId: request.travelRequest?.id ?? null,
  });
  if (input.budgetOverride) {
    await recordAudit(user, "request.budget_overridden", "PurchaseRequest", request.id, {
      reason: input.overrideReason ?? null,
    });
  }

  if (needsRouting) {
    await notify(
      admin!.id,
      "APPROVAL_REQUIRED",
      "Approval needed",
      `${user.name} submitted "${request.title}" (${request.type}) - no matching approval template, routed to you as administrator.`
    );
  } else {
    const first = template!.steps[0];
    await notify(
      first.approverId,
      "APPROVAL_REQUIRED",
      "Approval needed",
      `${user.name} submitted "${request.title}" (${request.type}) — you are step ${first.stepOrder}.`
    );
  }

  const anomalies = await detectAnomalies({
    amountInr,
    department: input.department,
    type: input.type,
    requesterId: user.id,
    excludeRequestId: request.id,
    title: input.title,
  });

  return { request, duplicateWarnings, anomalies };
}

export async function createDraftRequest(input: CreateRequestInput, user: AuthUser) {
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
      status: "DRAFT",
      createdById: user.id,
      ...(input.formResponses != null
        ? { formResponses: input.formResponses as Prisma.InputJsonValue }
        : {}),
    },
    include: REQUEST_INCLUDE,
  });
  await recordAudit(user, "request.created", "PurchaseRequest", request.id, {
    title: request.title,
    type: request.type,
    amount: Number(request.amount),
    currency: request.currency,
    department: request.department,
    status: request.status,
  });
  return request;
}

export async function updateRequest(
  requestId: string,
  user: AuthUser,
  patch: UpdateRequestInput
) {
  const request = await prisma.purchaseRequest.findUnique({
    where: { id: requestId },
    include: { approvalSteps: { orderBy: { stepOrder: "asc" } } },
  });
  if (!request) throw new AppError(404, "Request not found");
  if (request.createdById !== user.id && user.role !== "ADMIN") {
    throw new AppError(403, "You can only edit your own requests");
  }
  if (!canEditRequest(request.status, request.approvalSteps.map((s) => s.status))) {
    throw new AppError(409, "Cannot edit request after approval decisions");
  }

  const data: Prisma.PurchaseRequestUpdateInput = {};
  if (patch.title !== undefined) data.title = patch.title;
  if (patch.description !== undefined) data.description = patch.description;
  if (patch.amount !== undefined) data.amount = patch.amount;
  if (patch.currency !== undefined) data.currency = patch.currency;
  if (patch.quantity !== undefined) data.quantity = patch.quantity;
  if (patch.deadline !== undefined) data.deadline = patch.deadline;
  if (patch.projectId !== undefined) data.projectId = patch.projectId;

  const amountOrCurrencyChanged = patch.amount !== undefined || patch.currency !== undefined;
  const projectChanged = patch.projectId !== undefined;
  if (amountOrCurrencyChanged || projectChanged) {
    const verdict = await checkBudget(
      request.department,
      request.type,
      patch.amount !== undefined ? patch.amount : Number(request.amount),
      patch.currency !== undefined ? patch.currency : request.currency,
      patch.projectId !== undefined ? patch.projectId : request.projectId
    );
    data.budgetWarning = verdict.warning;
  }

  let rerouteRows: Array<{ approverId: string; stepOrder: number; templateId: string | null; dueAt?: Date | null }> | null =
    null;
  let previousTemplateId: string | null = request.approvalSteps[0]?.templateId ?? null;
  let reroutedNeedsAdmin = false;
  if (amountOrCurrencyChanged) {
    const rates = await fetchRates();
    const newAmount = patch.amount !== undefined ? patch.amount : Number(request.amount);
    const newCurrency = patch.currency !== undefined ? patch.currency : request.currency;
    const newAmountInr = toInrWithRates(newAmount, newCurrency, rates);
    data.amountInr = newAmountInr;
    data.fxRateToInr = fxRateFor(rates, newCurrency);

    const templates = await prisma.approvalTemplate.findMany({
      where: { isActive: true, requestType: request.type },
      include: { steps: { orderBy: { stepOrder: "asc" } } },
    });
    const template = pickTemplate(withNumericBounds(templates), newAmountInr);
    const currentTemplateId = request.approvalSteps[0]?.templateId ?? null;
    const plan = planReroute(
      amountOrCurrencyChanged,
      request.approvalSteps.length > 0,
      template,
      currentTemplateId
    );
    if (plan.rebuild) {
      let admin: { id: string } | null = null;
      if (plan.needsAdmin) {
        admin = await prisma.user.findFirst({
          where: { role: "ADMIN" },
          select: { id: true },
        });
        if (!admin) {
          throw new AppError(
            422,
            "No active approval template for this request - submission blocked until an administrator configures one"
          );
        }
      }
      rerouteRows = activateFirstStep(
        plan.needsAdmin
          ? [{ approverId: admin!.id, stepOrder: 1, templateId: null }]
          : template!.steps.map((s) => ({
              approverId: s.approverId,
              stepOrder: s.stepOrder,
              templateId: template!.id,
            }))
      );
      reroutedNeedsAdmin = plan.needsAdmin;
    }
  }

  const updated = await prisma.$transaction(async (tx) => {
    const guarded = await tx.purchaseRequest.updateMany({
      where: {
        id: requestId,
        status: { in: ["DRAFT", "PENDING"] },
        approvalSteps: { none: { status: { in: ["APPROVED", "REJECTED"] } } },
      },
      data,
    });
    if (guarded.count === 0) {
      throw new AppError(409, "Request changed - refresh and try again");
    }
    if (rerouteRows !== null) {
      await tx.approvalStep.deleteMany({ where: { requestId } });
      await tx.approvalStep.createMany({
        data: rerouteRows.map((row) => ({ ...row, requestId })),
      });
    }
    return tx.purchaseRequest.findUniqueOrThrow({
      where: { id: requestId },
      include: REQUEST_INCLUDE,
    });
  });

  await recordAudit(user, "request.updated", "PurchaseRequest", requestId, {
    before: {
      title: request.title,
      description: request.description,
      amount: Number(request.amount),
      currency: request.currency,
      quantity: request.quantity,
      deadline: request.deadline?.toISOString() ?? null,
      projectId: request.projectId,
      status: request.status,
    },
    after: {
      title: updated.title,
      description: updated.description,
      amount: Number(updated.amount),
      currency: updated.currency,
      quantity: updated.quantity,
      deadline: updated.deadline?.toISOString() ?? null,
      projectId: updated.projectId,
      status: updated.status,
    },
  });
  if (rerouteRows !== null) {
    await recordAudit(user, "request.rerouted", "PurchaseRequest", requestId, {
      beforeTemplateId: previousTemplateId,
      afterTemplateId: rerouteRows[0]?.templateId ?? null,
      needsAdmin: reroutedNeedsAdmin,
      steps: rerouteRows.map((row) => ({
        approverId: row.approverId,
        stepOrder: row.stepOrder,
        templateId: row.templateId,
      })),
    });
  }
  return updated;
}

export async function cancelRequest(requestId: string, user: AuthUser) {
  const request = await prisma.purchaseRequest.findUnique({
    where: { id: requestId },
  });
  if (!request) throw new AppError(404, "Request not found");
  if (request.createdById !== user.id && user.role !== "ADMIN") {
    throw new AppError(403, "You can only cancel your own requests");
  }
  if (!canCancelRequest(request.status)) {
    throw new AppError(409, `Cannot cancel a ${request.status} request`);
  }

  const updated = await prisma.$transaction(async (tx) => {
    const guarded = await tx.purchaseRequest.updateMany({
      where: { id: requestId, status: { in: ["DRAFT", "PENDING"] } },
      data: { status: "CANCELLED" },
    });
    if (guarded.count === 0) {
      throw new AppError(409, "Request already finalized - refresh and try again");
    }
    await tx.approvalStep.updateMany({
      where: { requestId, status: "PENDING" },
      data: { status: "SKIPPED" },
    });
    return tx.purchaseRequest.findUniqueOrThrow({
      where: { id: requestId },
      include: REQUEST_INCLUDE,
    });
  });

  await recordAudit(user, "request.cancelled", "PurchaseRequest", requestId, {
    before: { status: request.status },
    after: { status: "CANCELLED" },
  });

  await notify(
    request.createdById,
    "CANCELLED",
    "Request cancelled",
    `"${request.title}" was cancelled by ${user.name}.`
  );

  return updated;
}

export async function transitionRequestStatus(
  requestId: string,
  user: AuthUser,
  next: StatusTransition
) {
  const request = await prisma.purchaseRequest.findUnique({
    where: { id: requestId },
    include: {
      approvalSteps: { orderBy: { stepOrder: "asc" } },
      travelRequest: true,
    },
  });
  if (!request) throw new AppError(404, "Request not found");
  validateStatusTransition(request.status, next, user, request.createdById);

  if (next === "PAID") {
    const updated = await prisma.purchaseRequest.update({
      where: { id: requestId },
      data: { status: "PAID" },
      include: REQUEST_INCLUDE,
    });
    await recordAudit(user, "request.paid", "PurchaseRequest", requestId, {
      before: { status: request.status },
      after: { status: "PAID" },
      amount: Number(updated.amount),
      currency: updated.currency,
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
    request.currency,
    request.projectId
  );

  const templates = await prisma.approvalTemplate.findMany({
    where: { isActive: true, requestType: request.type },
    include: { steps: { orderBy: { stepOrder: "asc" } } },
  });
  const rates = await fetchRates();
  const amountInr = toInrWithRates(Number(request.amount), request.currency, rates);
  const template = pickTemplate(withNumericBounds(templates), amountInr);
  if (template !== null) {
    const templateFormFields = parseFormFields(template.formFields);
    const storedResponses = asFormResponses(request.formResponses);
    if (templateFormFields.length > 0 && storedResponses !== null) {
      validateFormResponses(storedResponses, templateFormFields);
    }
  }

  const hasSteps = request.approvalSteps.length > 0;
  const needsRouting = !hasSteps && needsAdminRouting(template);
  const stepsTemplate = !hasSteps && !needsRouting ? template : null;

  let admin: { id: string } | null = null;
  if (needsRouting) {
    admin = await prisma.user.findFirst({
      where: { role: "ADMIN" },
      select: { id: true },
    });
    if (!admin) {
      throw new AppError(
        422,
        "No active approval template for this request - submission blocked until an administrator configures one"
      );
    }
  }

  const stepRows = activateFirstStep(
    needsRouting
      ? [{ approverId: admin!.id, stepOrder: 1, templateId: null }]
      : stepsTemplate
        ? stepsTemplate.steps.map((s) => ({
            approverId: s.approverId,
            stepOrder: s.stepOrder,
            templateId: stepsTemplate.id,
          }))
        : []
  );

  const updated = await prisma.purchaseRequest.update({
    where: { id: requestId },
    data: {
      status: "PENDING",
      budgetWarning: verdict.warning,
      amountInr,
      fxRateToInr: fxRateFor(rates, request.currency),
      ...(request.travelRequest
        ? {
            travelRequest: {
              update: {
                estimatedCostInr: inrSnapshot(
                  request.travelRequest.estimatedCost === null
                    ? null
                    : Number(request.travelRequest.estimatedCost),
                  fxRateFor(rates, request.travelRequest.currency)
                ),
                fxRateToInr:
                  request.travelRequest.estimatedCost === null
                    ? null
                    : fxRateFor(rates, request.travelRequest.currency),
              },
            },
          }
        : {}),
      ...(stepRows.length > 0 ? { approvalSteps: { create: stepRows } } : {}),
    },
    include: REQUEST_INCLUDE,
  });

  await recordAudit(user, "request.submitted", "PurchaseRequest", requestId, {
    before: { status: request.status },
    after: { status: "PENDING" },
    templateId: needsRouting ? null : (stepsTemplate?.id ?? request.approvalSteps[0]?.templateId ?? null),
    adminRouted: needsRouting,
    nextStepOrder: stepRows[0]?.stepOrder ?? null,
  });

  if (needsRouting) {
    await notify(
      admin!.id,
      "APPROVAL_REQUIRED",
      "Approval needed",
      `${user.name} submitted "${request.title}" (${request.type}) - no matching approval template, routed to you as administrator.`
    );
  } else if (stepsTemplate) {
    const first = stepsTemplate.steps[0];
    await notify(
      first.approverId,
      "APPROVAL_REQUIRED",
      "Approval needed",
      `${user.name} submitted "${request.title}" (${request.type}) — you are step ${first.stepOrder}.`
    );
  }

  return updated;
}

async function advanceAfterApproval(
  tx: Prisma.TransactionClient,
  requestId: string,
  decidedStepId: string
): Promise<
  | { outcome: "APPROVED" }
  | {
      outcome: "PENDING";
      nextStep:
        | { id: string; approverId: string; stepOrder: number; dueAt: Date | null }
        | null;
    }
> {
  const freshSteps = await tx.approvalStep.findMany({
    where: { requestId },
    orderBy: { stepOrder: "asc" },
  });
  const remaining = freshSteps.filter(
    (s) => s.status === "PENDING" && s.id !== decidedStepId
  );
  if (remaining.length === 0) {
    await tx.purchaseRequest.update({
      where: { id: requestId },
      data: { status: "APPROVED" },
    });
    return { outcome: "APPROVED" };
  }
  const nextStep = currentStep(remaining);
  if (nextStep) {
    const dueAt = slaDueAt();
    await tx.approvalStep.update({ where: { id: nextStep.id }, data: { dueAt } });
    return { outcome: "PENDING", nextStep: { ...nextStep, dueAt } };
  }
  return { outcome: "PENDING", nextStep: null };
}

async function stepQuorum(templateId: string | null | undefined): Promise<number> {
  if (!templateId) return 1;
  const template = await prisma.approvalTemplate.findUnique({
    where: { id: templateId },
    select: { quorum: true },
  });
  return template?.quorum === 2 ? 2 : 1;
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
  const quorum = await stepQuorum(step.templateId);

  const outcome = await prisma.$transaction(async (tx) => {
    if (quorum === 2) {
      const existing = await tx.stepDecision.findFirst({
        where: { stepId: step.id, approverId: user.id },
      });
      if (existing) {
        throw new AppError(409, "You have already decided on this step");
      }
      await tx.stepDecision.create({
        data: {
          stepId: step.id,
          approverId: user.id,
          decision,
          comment: comment ?? null,
          decidedAt: new Date(),
        },
      });

      if (decision === "REJECTED") {
        const guarded = await tx.approvalStep.updateMany({
          where: { id: step.id, status: "PENDING" },
          data: { status: decision, comment: comment ?? null, decidedAt: new Date() },
        });
        if (guarded.count === 0) {
          throw new AppError(409, "Approval step already decided - refresh and try again");
        }
        await tx.approvalStep.updateMany({
          where: { requestId, status: "PENDING" },
          data: { status: "SKIPPED" },
        });
        await tx.purchaseRequest.update({
          where: { id: requestId },
          data: { status: "REJECTED" },
        });
        return { outcome: "REJECTED" as const };
      }

      const approvals = await tx.stepDecision.findMany({
        where: { stepId: step.id, decision: "APPROVED" },
      });
      const approvalsCount = new Set(approvals.map((d) => d.approverId)).size;
      if (approvalsCount < quorum) {
        return { outcome: "QUORUM_PENDING" as const, approvalsCount };
      }

      const guarded = await tx.approvalStep.updateMany({
        where: { id: step.id, status: "PENDING" },
        data: { status: decision, comment: comment ?? null, decidedAt: new Date() },
      });
      if (guarded.count === 0) {
        throw new AppError(409, "Approval step already decided - refresh and try again");
      }
      return advanceAfterApproval(tx, requestId, step.id);
    }

    const guarded = await tx.approvalStep.updateMany({
      where: { id: step.id, status: "PENDING" },
      data: { status: decision, comment: comment ?? null, decidedAt: new Date() },
    });
    if (guarded.count === 0) {
      throw new AppError(409, "Approval step already decided - refresh and try again");
    }

    if (decision === "REJECTED") {
      await tx.approvalStep.updateMany({
        where: { requestId, status: "PENDING" },
        data: { status: "SKIPPED" },
      });
      await tx.purchaseRequest.update({
        where: { id: requestId },
        data: { status: "REJECTED" },
      });
      return { outcome: "REJECTED" as const };
    }

    return advanceAfterApproval(tx, requestId, step.id);
  });

  if (outcome.outcome === "REJECTED") {
    const skippedSteps = request.approvalSteps.filter(
      (s) => s.status === "PENDING" && s.id !== step.id
    );
    await recordAudit(user, "approval.rejected", "PurchaseRequest", requestId, {
      stepId: step.id,
      stepOrder: step.stepOrder,
      before: { status: request.status },
      after: { status: "REJECTED" },
      comment: comment ?? null,
    });
    if (skippedSteps.length > 0) {
      await recordAudit(user, "approval.skipped", "PurchaseRequest", requestId, {
        stepIds: skippedSteps.map((s) => s.id),
        stepOrders: skippedSteps.map((s) => s.stepOrder),
        reason: "REJECTED",
      });
    }
    await notify(
      request.createdById,
      "REJECTED",
      "Request rejected",
      `"${request.title}" was rejected by ${user.name}${comment ? `: ${comment}` : ""}.`
    );
    return { requestId, status: "REJECTED" as const };
  }

  if (outcome.outcome === "APPROVED") {
    await recordAudit(user, "approval.approved", "PurchaseRequest", requestId, {
      stepId: step.id,
      stepOrder: step.stepOrder,
      before: { status: request.status },
      after: { status: "APPROVED" },
      comment: comment ?? null,
    });
    await notify(
      request.createdById,
      "APPROVED",
      "Request approved",
      `"${request.title}" has been fully approved.`
    );
    return { requestId, status: "APPROVED" as const };
  }

  if (outcome.outcome === "QUORUM_PENDING") {
    await recordAudit(user, "approval.quorum_pending", "PurchaseRequest", requestId, {
      stepId: step.id,
      stepOrder: step.stepOrder,
      quorum,
      approvalsCount: outcome.approvalsCount,
      comment: comment ?? null,
    });
    const admins = await prisma.user.findMany({
      where: { role: "ADMIN" },
      select: { id: true },
    });
    const waitingApprovers = new Set<string>([
      step.approverId,
      ...admins.map((a) => a.id),
    ]);
    waitingApprovers.delete(user.id);
    for (const waitingId of waitingApprovers) {
      await notify(
        waitingId,
        "APPROVAL_REQUIRED",
        "Approval needed",
        `${user.name} approved step ${step.stepOrder} of "${request.title}" — ${outcome.approvalsCount} of ${quorum} required approvals in; your approval is needed to advance.`
      );
    }
    return {
      requestId,
      status: "PENDING" as const,
      nextStepOrder: null,
      quorumPending: true as const,
      quorum,
      approvalsCount: outcome.approvalsCount,
    };
  }

  const nextStep = outcome.nextStep;
  await recordAudit(user, "approval.approved", "PurchaseRequest", requestId, {
    stepId: step.id,
    stepOrder: step.stepOrder,
    before: { status: request.status },
    after: { status: "PENDING" },
    comment: comment ?? null,
    nextStepOrder: nextStep?.stepOrder ?? null,
  });
  if (nextStep) {
    await recordAudit(user, "approval.advanced", "PurchaseRequest", requestId, {
      fromStepOrder: step.stepOrder,
      nextStepId: nextStep.id,
      nextStepOrder: nextStep.stepOrder,
      nextApproverId: nextStep.approverId,
    });
    await notify(
      nextStep.approverId,
      "APPROVAL_REQUIRED",
      "Approval needed",
      `${user.name} approved a step of "${request.title}" — your approval is step ${nextStep.stepOrder}.`
    );
  }
  return { requestId, status: "PENDING" as const, nextStepOrder: nextStep?.stepOrder ?? null };
}