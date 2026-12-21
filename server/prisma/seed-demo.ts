import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pickTemplate } from "../src/services/approval.js";
import { UPLOADS_DIR } from "../src/lib/paths.js";

const prisma = new PrismaClient();

const PASSWORD = "password123";

const countArg = process.argv.find((a) => a.startsWith("--count="));
const parsedCount = countArg ? Number.parseInt(countArg.slice(8), 10) : NaN;
const COUNT = Number.isFinite(parsedCount) && parsedCount > 0 ? parsedCount : 60;

type RequestStatus = "DRAFT" | "PENDING" | "APPROVED" | "REJECTED" | "PAID" | "CANCELLED";
type RequestTypeName = "MATERIAL" | "SERVICE" | "TRAVEL" | "MISC";
type StepState = "PENDING" | "APPROVED" | "REJECTED" | "SKIPPED";
type Notif = {
  userId: string;
  type: string;
  title: string;
  message: string;
  read: boolean;
  createdAt: Date;
};

const DEPARTMENTS = ["Engineering", "Sales", "Marketing", "Finance", "HR", "Operations"];
const PROJECTS = ["PRJ-PLATFORM", "PRJ-WEB", "PRJ-MOBILE", "PRJ-INFRA", "PRJ-GROWTH", "PRJ-OPS"];
const CURRENCIES = ["INR", "INR", "INR", "INR", "INR", "INR", "INR", "USD", "EUR", "GBP", "SGD"];
const RATES_TO_INR: Record<string, number> = { USD: 83.33, INR: 1, EUR: 90.09, GBP: 105.83, SGD: 64.94 };

const NEW_REQUESTERS = [
  { name: "Meera Nair", email: "meera@demo.com", department: "Marketing" },
  { name: "Karan Verma", email: "karan@demo.com", department: "HR" },
  { name: "Divya Rao", email: "divya@demo.com", department: "Operations" },
  { name: "Sahil Jain", email: "sahil@demo.com", department: "Engineering" },
  { name: "Ananya Iyer", email: "ananya@demo.com", department: "Sales" },
];

const TITLE_POOLS: Record<RequestTypeName, string[]> = {
  MATERIAL: [
    "Dell 27-inch Monitors (x4)",
    "Standing Desks (x4)",
    "Ergonomic Office Chairs",
    "Top-of-Rack Network Switch",
    "Webcams and Headsets",
    "Android Test Devices",
    "USB-C Docking Stations",
    "Conference Room Whiteboards",
    "Mechanical Keyboards (x10)",
    "Server RAM Modules 64GB",
    "Noise-Cancelling Headsets",
    "Laptop Carts and Locks",
  ],
  SERVICE: [
    "Figma Enterprise License",
    "AWS Reserved Instances",
    "Design Agency Retainer",
    "Penetration Testing Engagement",
    "Datadog Monitoring Plan",
    "Recruiting Agency Fee",
    "Video Production - Q3 Campaign",
    "Salesforce Admin Support",
    "SOC 2 Security Audit",
    "GitHub Enterprise Upgrade",
    "Zendesk Support Plan",
    "Cloudflare Business Plan",
  ],
  TRAVEL: [],
  MISC: [
    "Team Offsite Catering",
    "DevConf Conference Tickets",
    "Company Swag Refresh",
    "Diwali Office Decorations",
    "Sprint Completion Team Lunch",
    "Office Plant Maintenance",
    "Client Appreciation Hampers",
    "Standing Meeting Room Upgrade",
  ],
};

const TRAVEL_PURPOSES = [
  "Client visit",
  "Conference attendance",
  "Team offsite",
  "Sales kickoff",
  "Hiring roadshow",
  "Partner meeting",
];
const DESTINATIONS_DOMESTIC = ["Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune", "Kolkata"];
const DESTINATIONS_INTL = ["Singapore", "Dubai", "London", "San Francisco"];

const DESCRIPTIONS = [
  "Required for the upcoming sprint cycle; vendor quote attached in email.",
  "Replacement for aging equipment that is out of warranty.",
  "Requested by the team lead after capacity review.",
  "Annual renewal - needed to avoid service interruption.",
  "Budgeted for this quarter under the department plan.",
  "Pilot purchase to evaluate before a larger rollout.",
  "Client-facing requirement; delay impacts delivery timelines.",
  "Restock of consumables running below minimum threshold.",
];

const APPROVE_COMMENTS = [
  "Approved",
  "Looks good - approved",
  "Within budget, approved",
  "Approved per discussion with finance",
  "Fine by me, go ahead",
];
const REJECT_COMMENTS = [
  "Over the monthly department budget",
  "Duplicate of an existing request",
  "Vendor not on the approved list",
  "Insufficient business justification",
  "Please resubmit with a detailed quote",
];
const BUDGET_WARNINGS = [
  "Exceeds 80% of monthly department budget",
  "Approaching the quarterly project budget cap",
  "High spend relative to department history",
];

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function randInt(min: number, max: number): number {
  return min + Math.floor(Math.random() * (max - min + 1));
}

function chance(p: number): boolean {
  return Math.random() < p;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function daysAgo(days: number): Date {
  return new Date(Date.now() - days * 86400000);
}

function clampPast(d: Date): Date {
  const cap = Date.now() - 3600000;
  return d.getTime() > cap ? new Date(cap) : d;
}

function createdAtDate(): Date {
  return chance(0.4) ? daysAgo(randInt(0, 30)) : daysAgo(randInt(31, 180));
}

function ensureUploadFile(relativePath: string): void {
  const absolutePath = path.join(UPLOADS_DIR, relativePath);
  const dir = path.dirname(absolutePath);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  if (!existsSync(absolutePath)) {
    writeFileSync(absolutePath, "NSPay demo receipt placeholder\n");
  }
}

function buildPlan(count: number): RequestStatus[] {
  const quota: Array<[RequestStatus, number]> = [
    ["DRAFT", Math.max(1, Math.round(count * 0.1))],
    ["PENDING", Math.max(2, Math.round(count * 0.2))],
    ["APPROVED", Math.max(2, Math.round(count * 0.2))],
    ["REJECTED", Math.max(1, Math.round(count * 0.15))],
    ["PAID", Math.max(1, count - Math.round(count * 0.65))],
  ];
  const plan: RequestStatus[] = [];
  for (const [status, n] of quota) {
    for (let i = 0; i < n; i++) plan.push(status);
  }
  while (plan.length < count) plan.push("PAID");
  const trimmed = plan.slice(0, count);
  for (let i = trimmed.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = trimmed[i];
    trimmed[i] = trimmed[j];
    trimmed[j] = tmp;
  }
  return trimmed;
}

function pickType(status: RequestStatus): RequestTypeName {
  const roll = Math.random();
  if (status === "PENDING" || status === "REJECTED") {
    if (roll < 0.45) return "MATERIAL";
    if (roll < 0.75) return "SERVICE";
    return "TRAVEL";
  }
  if (roll < 0.38) return "MATERIAL";
  if (roll < 0.66) return "SERVICE";
  if (roll < 0.84) return "TRAVEL";
  return "MISC";
}

async function main() {
  const hash = await bcrypt.hash(PASSWORD, 10);

  await Promise.all(
    NEW_REQUESTERS.map((u) =>
      prisma.user.upsert({
        where: { email: u.email },
        update: {},
        create: { ...u, passwordHash: hash, role: "REQUESTER" },
      })
    )
  );

  const [priya, arjun] = await Promise.all([
    prisma.user.findUnique({ where: { email: "approver@demo.com" } }),
    prisma.user.findUnique({ where: { email: "approver2@demo.com" } }),
  ]);

  const templateCount = await prisma.approvalTemplate.count();
  if (templateCount === 0 && priya && arjun) {
    await prisma.approvalTemplate.create({
      data: {
        name: "Material — 2-step",
        requestType: "MATERIAL",
        steps: {
          create: [
            { approverId: priya.id, stepOrder: 1 },
            { approverId: arjun.id, stepOrder: 2 },
          ],
        },
      },
    });
    await prisma.approvalTemplate.create({
      data: {
        name: "Travel — 1-step",
        requestType: "TRAVEL",
        steps: { create: [{ approverId: priya.id, stepOrder: 1 }] },
      },
    });
    await prisma.approvalTemplate.create({
      data: {
        name: "Service — 1-step",
        requestType: "SERVICE",
        steps: { create: [{ approverId: arjun.id, stepOrder: 1 }] },
      },
    });
  }

  const miscTemplateCount = await prisma.approvalTemplate.count({
    where: { requestType: "MISC" },
  });
  if (miscTemplateCount === 0 && priya) {
    await prisma.approvalTemplate.create({
      data: {
        name: "Misc — 1-step",
        requestType: "MISC",
        steps: { create: [{ approverId: priya.id, stepOrder: 1 }] },
      },
    });
  }

  const policyCount = await prisma.budgetPolicy.count();
  if (policyCount === 0) {
    await prisma.budgetPolicy.createMany({
      data: [
        { department: "Engineering", category: null, monthlyLimitInr: 8000000 },
        { department: "Sales", category: null, monthlyLimitInr: 2000000 },
        { department: "Marketing", category: null, monthlyLimitInr: 1600000 },
        { department: "Finance", category: null, monthlyLimitInr: 1200000 },
        { department: "HR", category: null, monthlyLimitInr: 1200000 },
        { department: "Operations", category: null, monthlyLimitInr: 2500000 },
      ],
    });
  }

  const requesters = await prisma.user.findMany({ where: { role: "REQUESTER" } });
  if (requesters.length === 0) throw new Error("No requester users found - run db:seed first");

  const templates = await prisma.approvalTemplate.findMany({
    where: { isActive: true },
    include: { steps: { orderBy: { stepOrder: "asc" }, include: { approver: true } } },
  });
  const templateByType = new Map<RequestTypeName, typeof templates>();
  for (const t of templates) {
    const list = templateByType.get(t.requestType);
    if (list) list.push(t);
    else templateByType.set(t.requestType, [t]);
  }

  const plan = buildPlan(COUNT);
  const stats = { requests: 0, travel: 0, reimbursements: 0, notifications: 0, steps: 0 };
  const byStatus: Record<string, number> = {};

  await prisma.$transaction(
    async (tx) => {
      for (const status of plan) {
        const type = pickType(status);
        const creator = pick(requesters);
        const createdAt = createdAtDate();
        const currency = pick(CURRENCIES);
        const rate = RATES_TO_INR[currency] ?? 1;
        const baseInr = round2(3000 + Math.pow(Math.random(), 2) * 997000);
        const amount = currency === "INR" ? Math.round(baseInr / rate) : round2(baseInr / rate);
        const department = pick(DEPARTMENTS);
        const projectId = chance(0.75) ? pick(PROJECTS) : null;
        const quantity = chance(0.6) ? randInt(1, 20) : null;
        const deadline = chance(0.5)
          ? new Date(createdAt.getTime() + randInt(7, 56) * 86400000)
          : null;
        const budgetWarning = chance(0.1) ? pick(BUDGET_WARNINGS) : null;
        const isTravel = type === "TRAVEL";
        const destination = isTravel
          ? chance(0.6)
            ? pick(DESTINATIONS_DOMESTIC)
            : pick(DESTINATIONS_INTL)
          : null;
        const domestic = destination !== null && DESTINATIONS_DOMESTIC.includes(destination);
        const departDate = isTravel
          ? new Date(createdAt.getTime() + randInt(10, 45) * 86400000)
          : null;
        const returnDate =
          isTravel && departDate
            ? new Date(departDate.getTime() + randInt(2, 7) * 86400000)
            : null;
        const travelers = isTravel ? randInt(1, 3) : null;
        const title = isTravel ? `${pick(TRAVEL_PURPOSES)} - ${destination}` : pick(TITLE_POOLS[type]);
        const description = pick(DESCRIPTIONS);

        const candidates = templateByType.get(type) ?? [];
        const template =
          candidates.length > 0
            ? pickTemplate(
                candidates.map((t) => ({
                  ...t,
                  minAmountInr: t.minAmountInr === null ? null : Number(t.minAmountInr),
                  maxAmountInr: t.maxAmountInr === null ? null : Number(t.maxAmountInr),
                })),
                baseInr
              )
            : null;
        const tplSteps = template?.steps ?? [];
        const stepCreate: Array<{
          approverId: string;
          stepOrder: number;
          templateId: string | null;
          status: StepState;
          comment?: string;
          decidedAt?: Date;
        }> = [];
        const notifs: Notif[] = [];
        const decided = (offsetDays: number) =>
          clampPast(new Date(createdAt.getTime() + offsetDays * 86400000));

        if (status === "PENDING") {
          const midFlow = tplSteps.length >= 2 && chance(0.3);
          tplSteps.forEach((s, i) => {
            const approved = midFlow && i === 0;
            stepCreate.push({
              approverId: s.approverId,
              stepOrder: s.stepOrder,
              templateId: template?.id ?? null,
              status: approved ? "APPROVED" : "PENDING",
              comment: approved ? pick(APPROVE_COMMENTS) : undefined,
              decidedAt: approved ? decided(randInt(1, 3)) : undefined,
            });
          });
          const current = midFlow ? tplSteps[1] : tplSteps[0];
          if (current) {
            notifs.push({
              userId: current.approverId,
              type: "APPROVAL_REQUIRED",
              title: "Approval needed",
              message: midFlow
                ? `${creator.name} approved a step of "${title}" - your approval is step ${current.stepOrder}.`
                : `${creator.name} submitted "${title}" (${type}) - you are step ${current.stepOrder}.`,
              read: chance(0.25),
              createdAt: midFlow ? decided(1) : createdAt,
            });
          }
        } else if (status === "APPROVED" || status === "PAID") {
          if (tplSteps.length > 0 && template) {
            tplSteps.forEach((s) =>
              stepCreate.push({
                approverId: s.approverId,
                stepOrder: s.stepOrder,
                templateId: template.id,
                status: "APPROVED",
                comment: pick(APPROVE_COMMENTS),
                decidedAt: decided(randInt(1, 5)),
              })
            );
            notifs.push({
              userId: creator.id,
              type: "APPROVED",
              title: "Request approved",
              message: `"${title}" has been fully approved.`,
              read: chance(0.5),
              createdAt: decided(5),
            });
          } else {
            const adminUser = await tx.user.findFirst({
              where: { role: "ADMIN" },
              select: { id: true },
            });
            if (adminUser) {
              stepCreate.push({
                approverId: adminUser.id,
                stepOrder: 1,
                templateId: null,
                status: "APPROVED",
                comment: "Routed to administrator - no active approval template",
                decidedAt: decided(1),
              });
              notifs.push({
                userId: adminUser.id,
                type: "APPROVAL_REQUIRED",
                title: "Approval needed",
                message: `${creator.name} submitted "${title}" (${type}) - no matching approval template, routed to you as administrator.`,
                read: chance(0.25),
                createdAt: decided(1),
              });
            }
            notifs.push({
              userId: creator.id,
              type: "APPROVED",
              title: "Request approved",
              message: `"${title}" has been fully approved.`,
              read: chance(0.5),
              createdAt: decided(5),
            });
          }
          if (status === "PAID") {
            notifs.push({
              userId: creator.id,
              type: "PAID",
              title: "Request paid",
              message: `"${title}" has been marked as paid.`,
              read: chance(0.5),
              createdAt: decided(8),
            });
          }
        } else if (status === "REJECTED" && template) {
          const k = tplSteps.length > 1 && chance(0.4) ? 1 : 0;
          const comment = pick(REJECT_COMMENTS);
          tplSteps.forEach((s, i) => {
            stepCreate.push({
              approverId: s.approverId,
              stepOrder: s.stepOrder,
              templateId: template.id,
              status: i < k ? "APPROVED" : i === k ? "REJECTED" : "SKIPPED",
              comment: i === k ? comment : i < k ? pick(APPROVE_COMMENTS) : undefined,
              decidedAt: i <= k ? decided(randInt(1, 4)) : undefined,
            });
          });
          const rejector = tplSteps[k]?.approver;
          notifs.push({
            userId: creator.id,
            type: "REJECTED",
            title: "Request rejected",
            message: `"${title}" was rejected by ${rejector?.name ?? "an approver"}: ${comment}.`,
            read: chance(0.6),
            createdAt: decided(3),
          });
        }

        const request = await tx.purchaseRequest.create({
          data: {
            type,
            title,
            description,
            amount,
            currency,
            quantity,
            deadline,
            projectId,
            department,
            status,
            budgetWarning,
            createdById: creator.id,
            createdAt,
            approvalSteps: stepCreate.length > 0 ? { create: stepCreate } : undefined,
          },
        });

        let travelId: string | null = null;
        if (isTravel && departDate && returnDate) {
          const travel = await tx.travelRequest.create({
            data: {
              requestId: request.id,
              origin: "Bengaluru",
              destination: destination ?? "",
              domestic,
              departDate,
              returnDate,
              travelers: travelers ?? 1,
              estimatedCost: amount,
              currency,
            },
          });
          travelId = travel.id;
        }

        stats.requests += 1;
        stats.steps += stepCreate.length;
        byStatus[status] = (byStatus[status] ?? 0) + 1;
        if (isTravel) stats.travel += 1;

        if (
          travelId !== null &&
          (status === "APPROVED" || status === "PAID") &&
          returnDate &&
          returnDate.getTime() < Date.now() &&
          chance(0.5)
        ) {
          const reimbAmount = round2(amount * (0.65 + Math.random() * 0.3));
          const reimbStatus =
            status === "PAID" ? (chance(0.6) ? "PAID" : "APPROVED") : chance(0.7) ? "SUBMITTED" : "APPROVED";
          const submittedAt = clampPast(
            new Date(returnDate.getTime() + randInt(1, 5) * 86400000)
          );
          await tx.reimbursement.create({
            data: {
              travelRequestId: travelId,
              requesterId: creator.id,
              amount: reimbAmount,
              currency,
              status: reimbStatus,
              submittedAt,
            },
          });
          stats.reimbursements += 1;
          const travelApprover = template?.steps[0];
          if (travelApprover) {
            notifs.push({
              userId: travelApprover.approverId,
              type: "REIMBURSEMENT_SUBMITTED",
              title: "Reimbursement submitted",
              message: `${creator.name} submitted a reimbursement of ${reimbAmount} ${currency} for "${title}".`,
              read: chance(0.3),
              createdAt: submittedAt,
            });
          }
          if (reimbStatus !== "SUBMITTED") {
            notifs.push({
              userId: creator.id,
              type: "REIMBURSEMENT_APPROVED",
              title: "Reimbursement approved",
              message: `Your reimbursement of ${reimbAmount} ${currency} for "${title}" was approved.`,
              read: chance(0.5),
              createdAt: submittedAt,
            });
          }
        }

        if (notifs.length > 0) {
          await tx.notification.createMany({ data: notifs });
          stats.notifications += notifs.length;
        }
      }
    },
    { maxWait: 10000, timeout: 120000 }
  );

  const steppedTpl = templates.find(
    (t) => t.requestType === "MATERIAL" && t.steps.length >= 2
  );

  const cancelledSteppedCreator = pick(requesters);
  const cancelledPlainCreator = pick(requesters);
  const cancelledStepped = await prisma.purchaseRequest.create({
    data: {
      type: "MATERIAL",
      title: "Cancelled - server rack expansion",
      description: "Vendor could not deliver within the required window.",
      amount: 400000,
      currency: "INR",
      department: "Operations",
      projectId: "PRJ-INFRA",
      status: "CANCELLED",
      createdById: cancelledSteppedCreator.id,
      createdAt: daysAgo(randInt(20, 60)),
      approvalSteps: steppedTpl
        ? {
            create: steppedTpl.steps.map((s) => ({
              approverId: s.approverId,
              stepOrder: s.stepOrder,
              templateId: steppedTpl.id,
              status: "SKIPPED" as StepState,
            })),
          }
        : undefined,
    },
  });
  await prisma.notification.create({
    data: {
      userId: cancelledSteppedCreator.id,
      type: "CANCELLED",
      title: "Request cancelled",
      message: `"${cancelledStepped.title}" was cancelled by ${cancelledSteppedCreator.name}.`,
      read: false,
      createdAt: daysAgo(randInt(1, 10)),
    },
  });
  await prisma.purchaseRequest.create({
    data: {
      type: "MISC",
      title: "Cancelled - Diwali decorations",
      description: "Event postponed to next quarter.",
      amount: 75000,
      currency: "INR",
      department: "Marketing",
      status: "CANCELLED",
      createdById: cancelledPlainCreator.id,
      createdAt: daysAgo(randInt(5, 45)),
    },
  });
  byStatus.CANCELLED = (byStatus.CANCELLED ?? 0) + 2;

  const RECEIPT_VENDORS: Record<string, string> = {
    FLIGHT: "IndiGo Airlines",
    HOTEL: "ITC Garden Hotel",
    FOOD: "Team Dinner",
    LOCAL_TRANSPORT: "Ola Cabs",
  };
  const RECEIPT_CATEGORIES = ["FLIGHT", "HOTEL", "FOOD", "LOCAL_TRANSPORT"] as const;

  const receiptTargets = await prisma.reimbursement.findMany({
    where: { receipts: { none: {} } },
    orderBy: { submittedAt: "desc" },
    take: 4,
  });
  for (let i = 0; i < receiptTargets.length; i++) {
    const reimb = receiptTargets[i];
    const parts = 2 + (i % 2);
    const total = Number(reimb.amount);
    let allocated = 0;
    for (let j = 0; j < parts; j++) {
      const category = RECEIPT_CATEGORIES[j % RECEIPT_CATEGORIES.length];
      const isLast = j === parts - 1;
      const part = isLast ? round2(total - allocated) : round2(total / parts);
      allocated = round2(allocated + part);
      const filePath = `demo/${reimb.id}-${j + 1}.pdf`;
      ensureUploadFile(filePath);
      await prisma.receipt.create({
        data: {
          reimbursementId: reimb.id,
          filePath,
          vendor: RECEIPT_VENDORS[category],
          amount: part,
          currency: reimb.currency,
          date: new Date(reimb.submittedAt.getTime() - randInt(1, 6) * 86400000),
          category,
        },
      });
    }
  }

  const draftRequest = await prisma.purchaseRequest.findFirst({
    where: { status: "DRAFT", receipts: { none: {} } },
    orderBy: { createdAt: "desc" },
  });
  if (draftRequest) {
    const total = Number(draftRequest.amount);
    const first = round2(total * 0.55);
    const draftParts = [first, round2(total - first)];
    const draftVendors = ["OfficeSupply Co", "TechMart"];
    for (let j = 0; j < draftParts.length; j++) {
      const filePath = `demo/draft-${draftRequest.id}-${j + 1}.pdf`;
      ensureUploadFile(filePath);
      await prisma.receipt.create({
        data: {
          requestId: draftRequest.id,
          filePath,
          vendor: draftVendors[j],
          amount: draftParts[j],
          currency: draftRequest.currency,
          date: new Date(draftRequest.createdAt.getTime() - randInt(1, 5) * 86400000),
          category: "OTHER",
        },
      });
    }
  }

  const demoReceipts = await prisma.receipt.findMany({
    where: { filePath: { startsWith: "demo/" } },
    select: { filePath: true },
  });
  for (const rc of demoReceipts) {
    ensureUploadFile(rc.filePath);
  }

  const intlTravel = await prisma.travelRequest.findFirst({
    where: { domestic: false, passportNumber: null },
    orderBy: { request: { createdAt: "desc" } },
  });
  if (intlTravel) {
    await prisma.travelRequest.update({
      where: { id: intlTravel.id },
      data: { passportNumber: "M4521879", visaRequired: true },
    });
  }

  const platformBudget = await prisma.projectBudget.findUnique({
    where: { projectId: "PRJ-PLATFORM" },
  });
  if (platformBudget) {
    const limitInr = Number(platformBudget.monthlyLimitInr);
    const monthStart = new Date();
    monthStart.setDate(1);
    monthStart.setHours(0, 0, 0, 0);
    const platformRows = await prisma.purchaseRequest.findMany({
      where: {
        projectId: "PRJ-PLATFORM",
        status: { in: ["PENDING", "APPROVED", "PAID"] },
        createdAt: { gte: monthStart },
      },
      select: { amount: true, currency: true },
    });
    const spendInr = platformRows.reduce(
      (sum, r) => sum + round2(Number(r.amount) * (RATES_TO_INR[r.currency] ?? 1)),
      0
    );
    const platformWarning = (projectedInr: number) =>
      `This request puts project PRJ-PLATFORM at ${Math.round(
        (projectedInr / limitInr) * 100
      )}% of its monthly budget limit.`;
    if (spendInr < limitInr * 0.8) {
      const additionInr = round2(limitInr * 0.85 - spendInr);
      if (additionInr > 0) {
        const creator = pick(requesters);
        const createdAt = daysAgo(randInt(1, 10));
        const decidedAt = clampPast(new Date(createdAt.getTime() + 2 * 86400000));
        await prisma.purchaseRequest.create({
          data: {
            type: "MATERIAL",
            title: "PRJ-PLATFORM capacity top-up",
            description: "Seeded to exercise the project budget warning path.",
            amount: additionInr,
            currency: "INR",
            department: "Operations",
            projectId: "PRJ-PLATFORM",
            status: "APPROVED",
            budgetWarning: platformWarning(round2(spendInr + additionInr)),
            createdById: creator.id,
            createdAt,
            approvalSteps: steppedTpl
              ? {
                  create: steppedTpl.steps.map((s) => ({
                    approverId: s.approverId,
                    stepOrder: s.stepOrder,
                    templateId: steppedTpl.id,
                    status: "APPROVED" as StepState,
                    comment: "Approved",
                    decidedAt,
                  })),
                }
              : undefined,
          },
        });
        await prisma.notification.create({
          data: {
            userId: creator.id,
            type: "APPROVED",
            title: "Request approved",
            message: `"PRJ-PLATFORM capacity top-up" has been fully approved.`,
            read: false,
            createdAt: decidedAt,
          },
        });
      }
    } else if (spendInr <= limitInr) {
      const existing = await prisma.purchaseRequest.findFirst({
        where: {
          projectId: "PRJ-PLATFORM",
          status: { in: ["PENDING", "APPROVED", "PAID"] },
          createdAt: { gte: monthStart },
        },
        orderBy: { createdAt: "desc" },
        select: { id: true },
      });
      if (existing) {
        await prisma.purchaseRequest.update({
          where: { id: existing.id },
          data: { budgetWarning: platformWarning(spendInr) },
        });
      }
    }
  }

  const [totalRequests, totalTravel, totalReimb, totalNotifs, totalSteps] = await Promise.all([
    prisma.purchaseRequest.count(),
    prisma.travelRequest.count(),
    prisma.reimbursement.count(),
    prisma.notification.count(),
    prisma.approvalStep.count(),
  ]);

  console.log(`Demo seed complete (+${stats.requests} appended):`);
  console.log(
    `  by status: ${Object.entries(byStatus)
      .map(([s, n]) => `${s}=${n}`)
      .join(", ")}`
  );
  console.log(
    `  travel: +${stats.travel}, reimbursements: +${stats.reimbursements}, steps: +${stats.steps}, notifications: +${stats.notifications}`
  );
  console.log(
    `  DB totals: ${totalRequests} requests, ${totalTravel} travel, ${totalReimb} reimbursements, ${totalNotifs} notifications, ${totalSteps} steps`
  );
  console.log(`  New demo logins: ${NEW_REQUESTERS.map((u) => u.email).join(", ")} / ${PASSWORD}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());