import "dotenv/config";
import fs from "node:fs/promises";
import path from "node:path";
import type { Prisma, ReceiptCategory, RequestType } from "@prisma/client";
import { prisma } from "../src/lib/prisma.js";
import { UPLOADS_DIR } from "../src/lib/paths.js";
import { fetchRates, toInrWithRates } from "../src/lib/rates.js";
import type { AuthUser } from "../src/middleware/auth.js";
import { pickTemplate } from "../src/services/approval.js";
import { recordAudit } from "../src/services/audit.js";
import {
  cancelRequest,
  createAndSubmitRequest,
  decideRequest,
  transitionRequestStatus,
  type CreateRequestInput,
  type TravelInput,
} from "../src/services/lifecycle.js";

const DEMO_PREFIX = "[Demo]";
const DAY_MS = 24 * 60 * 60 * 1000;
const SOURCE_RECEIPT = "53d32e11-140c-4648-a9b6-69884b1bc0c2.png";

const ADMIN_EMAIL = "admin@demo.com";
const PRIYA_EMAIL = "approver@demo.com";
const ARJUN_EMAIL = "approver2@demo.com";
const RAVI_EMAIL = "requester@demo.com";
const SAHIL_EMAIL = "sahil@demo.com";
const NEHA_EMAIL = "neha@demo.com";
const MEERA_EMAIL = "meera@demo.com";
const DIVYA_EMAIL = "divya@demo.com";
const KARAN_EMAIL = "karan@demo.com";

interface TemplateStepSpec {
  approverEmail: string;
  stepOrder: number;
}

interface TemplateSpec {
  name: string;
  requestType: RequestType;
  quorum?: number;
  minAmountInr?: number;
  maxAmountInr?: number;
  formFields?: Prisma.InputJsonValue;
  steps: TemplateStepSpec[];
}

interface DecideSpec {
  stepOrder: number;
  approverEmail: string;
  decision: "APPROVED" | "REJECTED";
  comment?: string;
  atDaysAgo: number;
}

interface CommentSpec {
  authorEmail: string;
  body: string;
  atDaysAgo: number;
}

interface PendingDueSpec {
  stepOrder: number;
  daysAgo?: number;
  daysAhead?: number;
}

interface RequestSpec {
  title: string;
  type: RequestType;
  requesterEmail: string;
  department: string;
  amount: number;
  currency?: string;
  description: string;
  ageDays: number;
  updatedAtDaysAgo?: number;
  decide?: DecideSpec[];
  pendingDue?: PendingDueSpec[];
  cancel?: { byEmail: string };
  payDaysAgo?: number;
  comments?: CommentSpec[];
  formResponses?: Record<string, unknown>;
  travel?: TravelInput;
}

interface ReceiptSpec {
  file: string;
  vendor: string;
  amount: number;
  dateDaysAgo: number;
  category: ReceiptCategory;
  ocr?: boolean;
}

interface ReimbSpec {
  requestTitle: string;
  requesterEmail: string;
  amount: number;
  status: "SUBMITTED" | "APPROVED";
  submittedAtDaysAgo: number;
  approvedAtDaysAgo?: number;
  approverEmail?: string;
  receipts: ReceiptSpec[];
}

function daysAgo(n: number): Date {
  return new Date(Date.now() - n * DAY_MS);
}

function daysAhead(n: number): Date {
  return new Date(Date.now() + n * DAY_MS);
}

function fmtDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

const TEMPLATE_SPECS: TemplateSpec[] = [
  {
    name: "[Demo] Misc — Quorum High Value",
    requestType: "MISC",
    quorum: 2,
    minAmountInr: 500000,
    maxAmountInr: 1000000,
    steps: [
      { approverEmail: PRIYA_EMAIL, stepOrder: 1 },
      { approverEmail: ARJUN_EMAIL, stepOrder: 2 },
    ],
  },
  {
    name: "[Demo] Service — Growth (form fields)",
    requestType: "SERVICE",
    minAmountInr: 240000,
    maxAmountInr: 350000,
    formFields: [
      { key: "project_code", label: "Project code", type: "text", required: true },
      { key: "urgency", label: "Urgency", type: "select", required: true, options: ["Low", "Medium", "High"] },
      { key: "campaign_deadline", label: "Campaign deadline", type: "date", required: false },
    ],
    steps: [
      { approverEmail: PRIYA_EMAIL, stepOrder: 1 },
      { approverEmail: ARJUN_EMAIL, stepOrder: 2 },
    ],
  },
  {
    name: "[Demo] Service — Security review",
    requestType: "SERVICE",
    minAmountInr: 320000,
    maxAmountInr: 345000,
    steps: [
      { approverEmail: ARJUN_EMAIL, stepOrder: 1 },
      { approverEmail: PRIYA_EMAIL, stepOrder: 2 },
    ],
  },
  {
    name: "[Demo] Service — 2-step high value",
    requestType: "SERVICE",
    minAmountInr: 400000,
    steps: [
      { approverEmail: PRIYA_EMAIL, stepOrder: 1 },
      { approverEmail: ARJUN_EMAIL, stepOrder: 2 },
    ],
  },
];

const REQUEST_SPECS: RequestSpec[] = [
  {
    title: "[Demo] Dell XPS 15 developer laptops",
    type: "MATERIAL",
    requesterEmail: RAVI_EMAIL,
    department: "Engineering",
    amount: 486000,
    description:
      "Replacement XPS 15 units for four platform engineers whose current machines fail weekly battery and thermal checks. Three-year warranty, same configuration as the last refresh cycle.",
    ageDays: 22,
    updatedAtDaysAgo: 21,
    decide: [
      {
        stepOrder: 1,
        approverEmail: PRIYA_EMAIL,
        decision: "APPROVED",
        comment: "Standard hardware refresh - approved.",
        atDaysAgo: 21,
      },
    ],
    pendingDue: [{ stepOrder: 2, daysAgo: 3 }],
  },
  {
    title: "[Demo] Grafana Cloud observability plan",
    type: "SERVICE",
    requesterEmail: RAVI_EMAIL,
    department: "Engineering",
    amount: 420000,
    description:
      "Annual Grafana Cloud observability plan for the platform team - metrics, logs and traces for the migration dashboards. Replaces the self-hosted stack that is past end-of-life.",
    ageDays: 35,
    updatedAtDaysAgo: 30,
    decide: [
      { stepOrder: 1, approverEmail: PRIYA_EMAIL, decision: "APPROVED", atDaysAgo: 33 },
      { stepOrder: 2, approverEmail: ARJUN_EMAIL, decision: "APPROVED", atDaysAgo: 30 },
    ],
    comments: [
      {
        authorEmail: PRIYA_EMAIL,
        body: "Growth tier keeps the migration dashboards intact - good fit for the platform team.",
        atDaysAgo: 33,
      },
      {
        authorEmail: RAVI_EMAIL,
        body: "Platform team has been blocked on this since the October migration - thanks for prioritising it.",
        atDaysAgo: 32,
      },
      {
        authorEmail: ARJUN_EMAIL,
        body: "Approved. Note this renews annually in Q3 - flag the renewal early next year.",
        atDaysAgo: 30,
      },
    ],
  },
  {
    title: "[Demo] MacBook Pro M4 replacements",
    type: "MATERIAL",
    requesterEmail: RAVI_EMAIL,
    department: "Engineering",
    amount: 396000,
    description:
      "MacBook Pro M4 replacements for the design and frontend pods. Current machines are four years old with failing batteries; keeping the same configuration as the last cycle.",
    ageDays: 3,
    pendingDue: [{ stepOrder: 1, daysAhead: 2 }],
    comments: [
      {
        authorEmail: RAVI_EMAIL,
        body: "Current machines are four years old and failing battery checks - happy to keep the same config as last cycle.",
        atDaysAgo: 2,
      },
    ],
  },
  {
    title: "[Demo] NAS build for the media team",
    type: "MISC",
    requesterEmail: RAVI_EMAIL,
    department: "Engineering",
    amount: 680000,
    description:
      "Custom NAS build for the media team - 40TB usable, 10GbE, for video assets and campaign files that no longer fit in cloud storage. Includes three-year parts warranty.",
    ageDays: 9,
    updatedAtDaysAgo: 8,
    decide: [
      { stepOrder: 1, approverEmail: PRIYA_EMAIL, decision: "APPROVED", atDaysAgo: 8 },
    ],
    pendingDue: [{ stepOrder: 1, daysAhead: 3 }],
  },
  {
    title: "[Demo] React workshop facilitator",
    type: "MISC",
    requesterEmail: RAVI_EMAIL,
    department: "Engineering",
    amount: 120000,
    description:
      "Facilitated two-day React workshop for the frontend guild, covering the migration to the new component library. Quote includes facilitator, materials and lab machines.",
    ageDays: 12,
    updatedAtDaysAgo: 10,
    decide: [
      {
        stepOrder: 1,
        approverEmail: PRIYA_EMAIL,
        decision: "REJECTED",
        comment: "Not this quarter - resubmit as a two-team pilot with a clearer adoption goal.",
        atDaysAgo: 10,
      },
    ],
    comments: [
      {
        authorEmail: RAVI_EMAIL,
        body: "Understood - will rescope to a pilot for the platform and checkout teams next term.",
        atDaysAgo: 9,
      },
    ],
  },
  {
    title: "[Demo] Figma organization seats",
    type: "SERVICE",
    requesterEmail: RAVI_EMAIL,
    department: "Engineering",
    amount: 96000,
    description:
      "Figma Organization seats for the design team - twelve editor seats plus viewer access for product and engineering stakeholders.",
    ageDays: 40,
    updatedAtDaysAgo: 35,
    decide: [
      { stepOrder: 1, approverEmail: ARJUN_EMAIL, decision: "APPROVED", atDaysAgo: 38 },
    ],
    payDaysAgo: 35,
  },
  {
    title: "[Demo] AWS reserved instances top-up",
    type: "SERVICE",
    requesterEmail: SAHIL_EMAIL,
    department: "Engineering",
    amount: 780000,
    description:
      "Reserved instance top-up for the production workload ahead of the festive traffic ramp. Covers compute and storage reservations for twelve months.",
    ageDays: 4,
    pendingDue: [{ stepOrder: 1, daysAhead: 3 }],
  },
  {
    title: "[Demo] Security awareness training credits",
    type: "MISC",
    requesterEmail: SAHIL_EMAIL,
    department: "Engineering",
    amount: 105000,
    description:
      "Security awareness training credits for all engineering staff - annual certification track with hands-on labs.",
    ageDays: 18,
    updatedAtDaysAgo: 16,
    decide: [
      { stepOrder: 1, approverEmail: PRIYA_EMAIL, decision: "APPROVED", atDaysAgo: 16 },
    ],
  },
  {
    title: "[Demo] Engineering offsite venue deposit",
    type: "MISC",
    requesterEmail: SAHIL_EMAIL,
    department: "Engineering",
    amount: 180000,
    description:
      "Venue deposit for the Q1 engineering offsite - holds the retreat dates through the end of the quarter. Refundable per the venue contract.",
    ageDays: 15,
    updatedAtDaysAgo: 13,
    decide: [
      { stepOrder: 1, approverEmail: PRIYA_EMAIL, decision: "APPROVED", atDaysAgo: 13 },
    ],
    comments: [
      {
        authorEmail: ARJUN_EMAIL,
        body: "Venue contract makes the deposit refundable - keep the cancellation clause in the file.",
        atDaysAgo: 14,
      },
      {
        authorEmail: SAHIL_EMAIL,
        body: "Confirmed with the venue - the deposit holds the dates through the end of the quarter.",
        atDaysAgo: 13,
      },
    ],
  },
  {
    title: "[Demo] Annual penetration test — payment service",
    type: "SERVICE",
    requesterEmail: SAHIL_EMAIL,
    department: "Engineering",
    amount: 340000,
    description:
      "Annual penetration test of the payment service and admin console by an external security firm, including remediation retest.",
    ageDays: 7,
    pendingDue: [{ stepOrder: 1, daysAhead: 2 }],
    comments: [
      {
        authorEmail: PRIYA_EMAIL,
        body: "Scope covers the payment service and the admin console - looping in compliance before final sign-off.",
        atDaysAgo: 6,
      },
    ],
  },
  {
    title: "[Demo] ZoomInfo enterprise subscription",
    type: "SERVICE",
    requesterEmail: NEHA_EMAIL,
    department: "Sales",
    amount: 312000,
    description:
      "ZoomInfo enterprise subscription renewal for the sales development team - contact and intent data for pipeline generation.",
    ageDays: 5,
    pendingDue: [{ stepOrder: 1, daysAgo: 2 }],
  },
  {
    title: "[Demo] Salesforce CRM add-on licenses",
    type: "SERVICE",
    requesterEmail: NEHA_EMAIL,
    department: "Sales",
    amount: 268000,
    description:
      "Salesforce add-on licenses for the new hires in the Q1 hiring plan - service cloud and advanced forecasting add-ons.",
    ageDays: 25,
    updatedAtDaysAgo: 20,
    decide: [
      { stepOrder: 1, approverEmail: PRIYA_EMAIL, decision: "APPROVED", atDaysAgo: 23 },
      { stepOrder: 2, approverEmail: ARJUN_EMAIL, decision: "APPROVED", atDaysAgo: 20 },
    ],
    comments: [
      {
        authorEmail: ARJUN_EMAIL,
        body: "Add-on seats line up with the Q1 hiring plan - approved.",
        atDaysAgo: 20,
      },
    ],
  },
  {
    title: "[Demo] Salesloft conversation intelligence",
    type: "SERVICE",
    requesterEmail: NEHA_EMAIL,
    department: "Sales",
    amount: 285000,
    description:
      "Salesloft conversation intelligence seats for the inside sales team - call recording, scoring and coaching workflows.",
    ageDays: 3,
    pendingDue: [{ stepOrder: 1, daysAhead: 2 }],
  },
  {
    title: "[Demo] Pipeline analysis consultant",
    type: "SERVICE",
    requesterEmail: NEHA_EMAIL,
    department: "Sales",
    amount: 450000,
    description:
      "Fractional pipeline analyst for two quarters - builds the territory model and cleans up stage definitions across CRM and spreadsheets.",
    ageDays: 30,
    updatedAtDaysAgo: 26,
    decide: [
      { stepOrder: 1, approverEmail: PRIYA_EMAIL, decision: "APPROVED", atDaysAgo: 28 },
      { stepOrder: 2, approverEmail: ARJUN_EMAIL, decision: "APPROVED", atDaysAgo: 26 },
    ],
  },
  {
    title: "[Demo] Mumbai client visit — pricing review",
    type: "TRAVEL",
    requesterEmail: NEHA_EMAIL,
    department: "Sales",
    amount: 55000,
    description:
      "Client visit to Mumbai for the pricing review - two days on-site with the enterprise account team. Estimate covers travel, stay and local transport.",
    ageDays: 25,
    updatedAtDaysAgo: 23,
    travel: {
      origin: "Pune",
      destination: "Mumbai",
      domestic: true,
      departDate: fmtDate(daysAgo(21)),
      returnDate: fmtDate(daysAgo(19)),
      travelers: 1,
      estimatedCost: 55000,
      currency: "INR",
    },
    decide: [
      { stepOrder: 1, approverEmail: PRIYA_EMAIL, decision: "APPROVED", atDaysAgo: 23 },
    ],
  },
  {
    title: "[Demo] Bengaluru south zone roadmap trip",
    type: "TRAVEL",
    requesterEmail: NEHA_EMAIL,
    department: "Sales",
    amount: 60000,
    description:
      "South zone roadmap trip to Bengaluru - partner reviews and on-site enablement. Estimate covers travel, stay and local transport.",
    ageDays: 14,
    updatedAtDaysAgo: 13,
    travel: {
      origin: "Pune",
      destination: "Bengaluru",
      domestic: true,
      departDate: fmtDate(daysAgo(12)),
      returnDate: fmtDate(daysAgo(10)),
      travelers: 1,
      estimatedCost: 60000,
      currency: "INR",
    },
    decide: [
      { stepOrder: 1, approverEmail: PRIYA_EMAIL, decision: "APPROVED", atDaysAgo: 13 },
    ],
  },
  {
    title: "[Demo] HubSpot Marketing Hub renewal",
    type: "SERVICE",
    requesterEmail: MEERA_EMAIL,
    department: "Marketing",
    amount: 240000,
    description:
      "HubSpot Marketing Hub renewal - pro seats for the growth team plus the marketing analytics add-on.",
    ageDays: 4,
    pendingDue: [{ stepOrder: 1, daysAhead: 2 }],
  },
  {
    title: "[Demo] Product launch video production",
    type: "SERVICE",
    requesterEmail: MEERA_EMAIL,
    department: "Marketing",
    amount: 310000,
    description:
      "Product launch video production - script, shoot and post-production for the launch teaser and two cutdowns.",
    ageDays: 28,
    updatedAtDaysAgo: 24,
    decide: [
      { stepOrder: 1, approverEmail: PRIYA_EMAIL, decision: "APPROVED", atDaysAgo: 26 },
      { stepOrder: 2, approverEmail: ARJUN_EMAIL, decision: "APPROVED", atDaysAgo: 24 },
    ],
  },
  {
    title: "[Demo] Brand refresh agency retainer",
    type: "SERVICE",
    requesterEmail: MEERA_EMAIL,
    department: "Marketing",
    amount: 295000,
    description:
      "Agency retainer for the brand refresh - identity system, guidelines and rollout support for the first quarter.",
    ageDays: 7,
    pendingDue: [{ stepOrder: 1, daysAhead: 3 }],
  },
  {
    title: "[Demo] SaaS India campaign bundle",
    type: "SERVICE",
    requesterEmail: MEERA_EMAIL,
    department: "Marketing",
    amount: 250000,
    description:
      "SaaS India campaign bundle - localized landing pages, nurture tracks and paid media setup for the India expansion push.",
    ageDays: 6,
    formResponses: { project_code: "PRJ-GROWTH", urgency: "Medium" },
    pendingDue: [{ stepOrder: 1, daysAhead: 2 }],
    comments: [
      {
        authorEmail: RAVI_EMAIL,
        body: "Heads up - the landing page rebuild depends on this campaign going live by end of month.",
        atDaysAgo: 5,
      },
    ],
  },
  {
    title: "[Demo] Ergonomic assessment and chairs",
    type: "MATERIAL",
    requesterEmail: DIVYA_EMAIL,
    department: "Operations",
    amount: 165000,
    description:
      "Ergonomic assessment for the operations floor plus adjustable chairs and sit-stand converters for the packing bay.",
    ageDays: 8,
    travel: {
      origin: "Operations HQ, Chennai",
      destination: "ErgoWorks Assessment Lab, Chennai",
      domestic: true,
      departDate: fmtDate(daysAgo(6)),
      returnDate: fmtDate(daysAgo(6)),
      travelers: 2,
      estimatedCost: 3500,
      currency: "INR",
    },
    pendingDue: [{ stepOrder: 1, daysAhead: 2 }],
  },
  {
    title: "[Demo] Print fleet maintenance contract",
    type: "MISC",
    requesterEmail: DIVYA_EMAIL,
    department: "Operations",
    amount: 205000,
    description:
      "Annual maintenance contract for the print fleet across all offices - parts, labour and toner allocation.",
    ageDays: 22,
    updatedAtDaysAgo: 20,
    decide: [
      { stepOrder: 1, approverEmail: PRIYA_EMAIL, decision: "APPROVED", atDaysAgo: 20 },
    ],
  },
  {
    title: "[Demo] SSL wildcard certificate renewal",
    type: "MISC",
    requesterEmail: DIVYA_EMAIL,
    department: "Operations",
    amount: 118000,
    description:
      "Wildcard certificate renewal for the public endpoints, including the staging subdomains.",
    ageDays: 45,
    updatedAtDaysAgo: 40,
    decide: [
      { stepOrder: 1, approverEmail: PRIYA_EMAIL, decision: "APPROVED", atDaysAgo: 43 },
    ],
    payDaysAgo: 40,
  },
  {
    title: "[Demo] Fleet telematics renewal",
    type: "MISC",
    requesterEmail: DIVYA_EMAIL,
    department: "Operations",
    amount: 240000,
    description:
      "Fleet telematics renewal - GPS tracking and fuel monitoring for the delivery vehicles.",
    ageDays: 16,
    updatedAtDaysAgo: 14,
    cancel: { byEmail: DIVYA_EMAIL },
  },
  {
    title: "[Demo] Onboarding kit laptops and badges",
    type: "MATERIAL",
    requesterEmail: KARAN_EMAIL,
    department: "HR",
    amount: 214000,
    description:
      "Onboarding kit laptops and badge printers for the January cohort - twelve laptops, peripherals and badge stock.",
    ageDays: 6,
    pendingDue: [{ stepOrder: 1, daysAgo: 4 }],
  },
  {
    title: "[Demo] HRIS annual license",
    type: "SERVICE",
    requesterEmail: KARAN_EMAIL,
    department: "HR",
    amount: 101000,
    description:
      "HRIS annual license renewal - payroll, attendance and performance modules for all staff.",
    ageDays: 5,
    pendingDue: [{ stepOrder: 1, daysAhead: 3 }],
  },
];

const REIMBURSEMENT_SPECS: ReimbSpec[] = [
  {
    requestTitle: "[Demo] Mumbai client visit — pricing review",
    requesterEmail: NEHA_EMAIL,
    amount: 28600,
    status: "SUBMITTED",
    submittedAtDaysAgo: 17,
    receipts: [
      { file: "demo-mumbai-indigo.png", vendor: "IndiGo", amount: 6400, dateDaysAgo: 21, category: "FLIGHT" },
      { file: "demo-mumbai-itc-windsor.png", vendor: "ITC Windsor", amount: 18000, dateDaysAgo: 20, category: "HOTEL" },
      { file: "demo-mumbai-bombay-adda.png", vendor: "Bombay Adda", amount: 4200, dateDaysAgo: 19, category: "FOOD" },
    ],
  },
  {
    requestTitle: "[Demo] Bengaluru south zone roadmap trip",
    requesterEmail: NEHA_EMAIL,
    amount: 30500,
    status: "APPROVED",
    submittedAtDaysAgo: 11,
    approvedAtDaysAgo: 9,
    approverEmail: PRIYA_EMAIL,
    receipts: [
      { file: "demo-bengaluru-flight.png", vendor: "IndiGo", amount: 8900, dateDaysAgo: 12, category: "FLIGHT" },
      {
        file: "demo-bengaluru-grand-mercantile.png",
        vendor: "Grand Mercantile",
        amount: 21600,
        dateDaysAgo: 10,
        category: "HOTEL",
        ocr: true,
      },
    ],
  },
  {
    requestTitle: "[Demo] Ergonomic assessment and chairs",
    requesterEmail: DIVYA_EMAIL,
    amount: 165000,
    status: "SUBMITTED",
    submittedAtDaysAgo: 7,
    receipts: [
      { file: "demo-ergoworks.png", vendor: "ErgoWorks", amount: 165000, dateDaysAgo: 6, category: "OTHER" },
    ],
  },
];

async function loadUsers(): Promise<Map<string, AuthUser>> {
  const emails = [
    ADMIN_EMAIL,
    PRIYA_EMAIL,
    ARJUN_EMAIL,
    RAVI_EMAIL,
    SAHIL_EMAIL,
    NEHA_EMAIL,
    MEERA_EMAIL,
    DIVYA_EMAIL,
    KARAN_EMAIL,
  ];
  const users = await prisma.user.findMany({ where: { email: { in: emails } } });
  const byEmail = new Map<string, AuthUser>();
  for (const u of users) {
    byEmail.set(u.email, { id: u.id, role: u.role, name: u.name, email: u.email });
  }
  const missing = emails.filter((e) => !byEmail.has(e));
  if (missing.length > 0) {
    throw new Error(`Missing demo users: ${missing.join(", ")} - run the seed scripts first`);
  }
  return byEmail;
}

async function cleanup(): Promise<void> {
  const demoRequestIds = (
    await prisma.purchaseRequest.findMany({
      where: { title: { startsWith: DEMO_PREFIX } },
      select: { id: true },
    })
  ).map((r) => r.id);
  const reimbIds = (
    await prisma.reimbursement.findMany({
      where: { travelRequest: { request: { title: { startsWith: DEMO_PREFIX } } } },
      select: { id: true },
    })
  ).map((r) => r.id);

  await prisma.stepDecision.deleteMany({ where: { step: { requestId: { in: demoRequestIds } } } });
  await prisma.comment.deleteMany({ where: { request: { title: { startsWith: DEMO_PREFIX } } } });
  await prisma.reimbursement.deleteMany({ where: { id: { in: reimbIds } } });
  await prisma.receipt.deleteMany({ where: { requestId: { in: demoRequestIds } } });
  await prisma.approvalStep.deleteMany({ where: { requestId: { in: demoRequestIds } } });
  await prisma.notification.deleteMany({ where: { message: { contains: DEMO_PREFIX } } });
  await prisma.auditLog.deleteMany({
    where: {
      OR: [
        { entityType: "PurchaseRequest", entityId: { in: demoRequestIds } },
        { entityType: "Reimbursement", entityId: { in: reimbIds } },
      ],
    },
  });
  await prisma.purchaseRequest.deleteMany({ where: { title: { startsWith: DEMO_PREFIX } } });
  await prisma.approvalTemplate.deleteMany({ where: { name: { startsWith: DEMO_PREFIX } } });
}

async function createTemplates(users: Map<string, AuthUser>): Promise<void> {
  for (const t of TEMPLATE_SPECS) {
    await prisma.approvalTemplate.create({
      data: {
        name: t.name,
        requestType: t.requestType,
        quorum: t.quorum ?? 1,
        minAmountInr: t.minAmountInr ?? null,
        maxAmountInr: t.maxAmountInr ?? null,
        ...(t.formFields ? { formFields: t.formFields } : {}),
        steps: {
          create: t.steps.map((s) => ({
            approverId: users.get(s.approverEmail)!.id,
            stepOrder: s.stepOrder,
          })),
        },
      },
    });
  }
}

async function assertRouting(spec: RequestSpec, users: Map<string, AuthUser>): Promise<void> {
  const rates = await fetchRates();
  const amountInr = toInrWithRates(spec.amount, spec.currency ?? "INR", rates);
  const templates = await prisma.approvalTemplate.findMany({
    where: { isActive: true, requestType: spec.type },
    include: {
      steps: {
        orderBy: { stepOrder: "asc" },
        include: { approver: { select: { email: true } } },
      },
    },
  });
  const template = pickTemplate(
    templates.map((t) => ({
      name: t.name,
      minAmountInr: t.minAmountInr === null ? null : Number(t.minAmountInr),
      maxAmountInr: t.maxAmountInr === null ? null : Number(t.maxAmountInr),
      steps: t.steps,
    })),
    amountInr
  );
  if (template === null) {
    throw new Error(
      `No active ${spec.type} template matches "${spec.title}" at ${amountInr} INR - it would be admin-routed`
    );
  }
  const decide = spec.decide ?? [];
  for (let i = 0; i < decide.length; i += 1) {
    const d = decide[i];
    const step = template.steps[i];
    const approver = users.get(d.approverEmail);
    if (!step || !approver || step.approverId !== approver.id || step.stepOrder !== d.stepOrder) {
      throw new Error(
        `Routing mismatch for "${spec.title}": decision for ${d.approverEmail} at step ${d.stepOrder} but template "${template.name}" has ${
          step ? `step ${step.stepOrder} -> ${step.approver.email}` : "no such step"
        }`
      );
    }
  }
}

async function createSpec(spec: RequestSpec, users: Map<string, AuthUser>): Promise<string> {
  const requester = users.get(spec.requesterEmail)!;
  const admin = users.get(ADMIN_EMAIL)!;
  const input: CreateRequestInput = {
    type: spec.type,
    title: spec.title,
    description: spec.description,
    amount: spec.amount,
    currency: spec.currency ?? "INR",
    department: spec.department,
  };
  if (spec.formResponses) input.formResponses = spec.formResponses;
  if (spec.travel) input.travel = spec.travel;
  const { request } = await createAndSubmitRequest(input, requester);
  for (const d of spec.decide ?? []) {
    await decideRequest(request.id, users.get(d.approverEmail)!, d.decision, d.comment);
  }
  if (spec.cancel) {
    await cancelRequest(request.id, users.get(spec.cancel.byEmail)!);
  }
  if (spec.payDaysAgo !== undefined) {
    await transitionRequestStatus(request.id, admin, "PAID");
  }
  await backdateRequest(request.id, spec);
  return request.id;
}

async function interpolateTimestamps(
  table: "auditLog" | "notification",
  rows: Array<{ id: string }>,
  start: number,
  end: number
): Promise<void> {
  if (rows.length === 0) return;
  const upper = Math.max(end, start);
  for (let i = 0; i < rows.length; i += 1) {
    const t = rows.length === 1 ? start : start + ((upper - start) * i) / (rows.length - 1);
    const createdAt = new Date(t);
    if (table === "auditLog") {
      await prisma.auditLog.update({ where: { id: rows[i].id }, data: { createdAt } });
    } else {
      await prisma.notification.update({ where: { id: rows[i].id }, data: { createdAt } });
    }
  }
}

async function backdateRequest(requestId: string, spec: RequestSpec): Promise<void> {
  const createdAt = daysAgo(spec.ageDays);
  const rawUpdatedAt = daysAgo(spec.updatedAtDaysAgo ?? spec.ageDays);
  const updatedAt =
    rawUpdatedAt.getTime() < createdAt.getTime() + 60_000
      ? new Date(createdAt.getTime() + 60_000)
      : rawUpdatedAt;
  await prisma.purchaseRequest.update({
    where: { id: requestId },
    data: { createdAt, updatedAt },
  });

  const steps = await prisma.approvalStep.findMany({
    where: { requestId },
    orderBy: { stepOrder: "asc" },
  });
  for (const step of steps) {
    const decide = (spec.decide ?? []).find((d) => d.stepOrder === step.stepOrder);
    if (decide && step.status !== "PENDING") {
      await prisma.approvalStep.update({
        where: { id: step.id },
        data: {
          decidedAt: daysAgo(decide.atDaysAgo),
          dueAt: daysAgo(Math.max(spec.ageDays - 2, 0)),
        },
      });
    }
    const pendingDue = (spec.pendingDue ?? []).find((p) => p.stepOrder === step.stepOrder);
    if (step.status === "PENDING" && pendingDue) {
      await prisma.approvalStep.update({
        where: { id: step.id },
        data: {
          dueAt:
            pendingDue.daysAgo !== undefined
              ? daysAgo(pendingDue.daysAgo)
              : daysAhead(pendingDue.daysAhead ?? 2),
        },
      });
    }
  }

  for (const d of spec.decide ?? []) {
    const approverId = (
      await prisma.user.findUnique({ where: { email: d.approverEmail }, select: { id: true } })
    )!.id;
    await prisma.stepDecision.updateMany({
      where: { step: { requestId }, approverId },
      data: { decidedAt: daysAgo(d.atDaysAgo) },
    });
  }

  const audits = await prisma.auditLog.findMany({
    where: { entityType: "PurchaseRequest", entityId: requestId },
    orderBy: { createdAt: "asc" },
  });
  await interpolateTimestamps(
    "auditLog",
    audits.map((a) => ({ id: a.id })),
    createdAt.getTime() + 60_000,
    updatedAt.getTime()
  );

  const notifications = await prisma.notification.findMany({
    where: { message: { contains: spec.title }, type: { not: "sla.reminder" } },
    orderBy: { createdAt: "asc" },
  });
  await interpolateTimestamps(
    "notification",
    notifications.map((n) => ({ id: n.id })),
    createdAt.getTime() + 120_000,
    updatedAt.getTime()
  );
}

function hotelOcrData(date: Date): Prisma.InputJsonValue {
  const day = date.toISOString().slice(0, 10);
  const rawText = [
    "GRAND MERCANTILE HOTEL",
    "12 Residency Road, Bengaluru 560025",
    "GSTIN 29ABCDE1234F1Z5",
    "Invoice No INV-2026-4482",
    `Check-out ${day}`,
    "Room Charges (3 nights) 18,305.00",
    "GST @ 18% 3,295.00",
    "Total Amount Due: INR 21,600.00",
  ].join("\n");
  return {
    rawText,
    parsed: { amount: 21600, currency: "INR", date: date.toISOString(), vendor: "Grand Mercantile" },
    engine: "tesseract.js",
    confidence: 91,
  };
}

async function seedReimbursements(users: Map<string, AuthUser>): Promise<void> {
  const approvers = await prisma.user.findMany({
    where: { role: { in: ["APPROVER", "ADMIN"] } },
    select: { id: true },
  });
  for (const spec of REIMBURSEMENT_SPECS) {
    const requester = users.get(spec.requesterEmail)!;
    const travel = await prisma.travelRequest.findFirstOrThrow({
      where: { request: { title: spec.requestTitle } },
      select: { id: true },
    });
    const request = await prisma.purchaseRequest.findFirstOrThrow({
      where: { title: spec.requestTitle },
      select: { id: true },
    });
    const submittedAt = daysAgo(spec.submittedAtDaysAgo);
    const reimbursement = await prisma.reimbursement.create({
      data: {
        travelRequestId: travel.id,
        requesterId: requester.id,
        amount: spec.amount,
        currency: "INR",
        amountInr: spec.amount,
        fxRateToInr: 1,
        status: "SUBMITTED",
        submittedAt,
        receipts: {
          create: spec.receipts.map((r) => ({
            filePath: `receipts/${r.file}`,
            vendor: r.vendor,
            amount: r.amount,
            currency: "INR",
            date: daysAgo(r.dateDaysAgo),
            category: r.category,
            ...(r.ocr
              ? { ocrStatus: "done", ocrData: hotelOcrData(daysAgo(r.dateDaysAgo)) }
              : {}),
          })),
        },
      },
    });
    await recordAudit(requester, "reimbursement.submitted", "Reimbursement", reimbursement.id, {
      travelRequestId: travel.id,
      requestId: request.id,
      amount: spec.amount,
      currency: "INR",
      status: "SUBMITTED",
    });
    await prisma.auditLog.updateMany({
      where: {
        entityType: "Reimbursement",
        entityId: reimbursement.id,
        action: "reimbursement.submitted",
      },
      data: { createdAt: new Date(submittedAt.getTime() + 60_000) },
    });
    for (const approver of approvers) {
      await prisma.notification.create({
        data: {
          userId: approver.id,
          type: "REIMBURSEMENT_SUBMITTED",
          title: "Reimbursement submitted",
          message: `${requester.name} submitted a reimbursement of ${spec.amount} INR for "${spec.requestTitle}".`,
          createdAt: new Date(submittedAt.getTime() + 60_000),
        },
      });
    }
    if (spec.status === "APPROVED" && spec.approvedAtDaysAgo !== undefined && spec.approverEmail) {
      const approver = users.get(spec.approverEmail)!;
      const approvedAt = daysAgo(spec.approvedAtDaysAgo);
      await prisma.reimbursement.update({
        where: { id: reimbursement.id },
        data: { status: "APPROVED" },
      });
      await recordAudit(approver, "reimbursement.approved", "Reimbursement", reimbursement.id, {
        travelRequestId: travel.id,
        requestId: request.id,
        amount: spec.amount,
        currency: "INR",
        before: { status: "SUBMITTED" },
        after: { status: "APPROVED" },
        comment: null,
      });
      await prisma.auditLog.updateMany({
        where: {
          entityType: "Reimbursement",
          entityId: reimbursement.id,
          action: "reimbursement.approved",
        },
        data: { createdAt: new Date(approvedAt.getTime() + 60_000) },
      });
      await prisma.notification.create({
        data: {
          userId: requester.id,
          type: "REIMBURSEMENT_APPROVED",
          title: "Reimbursement approved",
          message: `${approver.name} approved your reimbursement of ${spec.amount} INR for "${spec.requestTitle}".`,
          createdAt: new Date(approvedAt.getTime() + 60_000),
        },
      });
    }
  }
}

async function seedComments(
  users: Map<string, AuthUser>,
  idByTitle: Map<string, string>
): Promise<void> {
  for (const spec of REQUEST_SPECS) {
    const requestId = idByTitle.get(spec.title);
    if (!requestId) continue;
    for (const c of spec.comments ?? []) {
      await prisma.comment.create({
        data: {
          requestId,
          authorId: users.get(c.authorEmail)!.id,
          body: c.body,
          createdAt: daysAgo(c.atDaysAgo),
          updatedAt: daysAgo(c.atDaysAgo),
        },
      });
    }
  }
}

async function copyReceiptFiles(): Promise<void> {
  const source = path.join(UPLOADS_DIR, SOURCE_RECEIPT);
  try {
    await fs.access(source);
  } catch {
    throw new Error(`Source receipt not found: ${source}`);
  }
  const dir = path.join(UPLOADS_DIR, "receipts");
  await fs.mkdir(dir, { recursive: true });
  const names = new Set(REIMBURSEMENT_SPECS.flatMap((s) => s.receipts.map((r) => r.file)));
  for (const name of names) {
    await fs.copyFile(source, path.join(dir, name));
  }
}

async function printSummary(): Promise<void> {
  const requests = await prisma.purchaseRequest.findMany({
    where: { title: { startsWith: DEMO_PREFIX } },
    orderBy: { createdAt: "asc" },
    include: {
      approvalSteps: {
        orderBy: { stepOrder: "asc" },
        include: {
          approver: { select: { name: true } },
          template: { select: { name: true } },
        },
      },
    },
  });

  const statusCounts = new Map<string, number>();
  for (const r of requests) {
    statusCounts.set(r.status, (statusCounts.get(r.status) ?? 0) + 1);
  }
  console.log(`\nPurchaseRequests tagged [Demo]: ${requests.length}`);
  for (const [status, count] of statusCounts) {
    console.log(`  ${status}: ${count}`);
  }

  const now = Date.now();
  console.log("\nRouting:");
  for (const r of requests) {
    const templateName = r.approvalSteps[0]?.template?.name ?? "(admin-routed)";
    const current = r.approvalSteps.find((s) => s.status === "PENDING");
    let detail: string = r.status;
    if (current) {
      const overdue = current.dueAt !== null && current.dueAt.getTime() < now;
      detail = `step ${current.stepOrder} -> ${current.approver.name}${overdue ? " (OVERDUE)" : ""}`;
    }
    console.log(`  ${r.title} | ${templateName} | ${detail}`);
  }

  const overdueSteps = await prisma.approvalStep.findMany({
    where: {
      status: "PENDING",
      dueAt: { lt: new Date() },
      request: { title: { startsWith: DEMO_PREFIX } },
    },
    include: { request: { select: { title: true } }, approver: { select: { name: true } } },
    orderBy: { dueAt: "asc" },
  });
  console.log(`\nOverdue pending steps: ${overdueSteps.length}`);
  for (const s of overdueSteps) {
    console.log(
      `  ${s.request.title} - step ${s.stepOrder} (${s.approver.name}), due ${s.dueAt?.toISOString() ?? "?"}`
    );
  }

  const quorumSteps = await prisma.approvalStep.findMany({
    where: {
      status: "PENDING",
      template: { quorum: 2, name: { startsWith: DEMO_PREFIX } },
      request: { title: { startsWith: DEMO_PREFIX } },
      decisions: { some: {} },
    },
    include: {
      request: { select: { title: true } },
      decisions: { include: { approver: { select: { name: true } } } },
    },
  });
  console.log(`\nQuorum-pending steps: ${quorumSteps.length}`);
  for (const s of quorumSteps) {
    const approvals = s.decisions.filter((d) => d.decision === "APPROVED").length;
    const decidedBy = s.decisions.map((d) => d.approver.name).join(", ");
    console.log(
      `  ${s.request.title} - step ${s.stepOrder}: ${approvals}/2 approvals in (${decidedBy || "none"})`
    );
  }

  const [comments, reimbursements, receipts, ocrReceipts, travels, templates, notifications] =
    await Promise.all([
      prisma.comment.count({ where: { request: { title: { startsWith: DEMO_PREFIX } } } }),
      prisma.reimbursement.findMany({
        where: { travelRequest: { request: { title: { startsWith: DEMO_PREFIX } } } },
        select: { status: true },
      }),
      prisma.receipt.count({
        where: {
          OR: [
            { reimbursement: { travelRequest: { request: { title: { startsWith: DEMO_PREFIX } } } } },
            { request: { title: { startsWith: DEMO_PREFIX } } },
          ],
        },
      }),
      prisma.receipt.count({
        where: {
          ocrStatus: "done",
          OR: [
            { reimbursement: { travelRequest: { request: { title: { startsWith: DEMO_PREFIX } } } } },
            { request: { title: { startsWith: DEMO_PREFIX } } },
          ],
        },
      }),
      prisma.travelRequest.count({ where: { request: { title: { startsWith: DEMO_PREFIX } } } }),
      prisma.approvalTemplate.count({ where: { name: { startsWith: DEMO_PREFIX } } }),
      prisma.notification.count({
        where: { message: { contains: DEMO_PREFIX }, type: { not: "sla.reminder" } },
      }),
    ]);
  const reimbByStatus = new Map<string, number>();
  for (const r of reimbursements) {
    reimbByStatus.set(r.status, (reimbByStatus.get(r.status) ?? 0) + 1);
  }
  console.log(
    `\nComments: ${comments}` +
      `\nReimbursements: ${reimbursements.length} (${[...reimbByStatus].map(([s, c]) => `${s}: ${c}`).join(", ")})` +
      `\nReceipts: ${receipts} (with simulated OCR data: ${ocrReceipts})` +
      `\nTravelRequests: ${travels}` +
      `\n[Demo] approval templates: ${templates}` +
      `\n[Demo] notifications (excl. sla.reminder): ${notifications}`
  );

  console.log("\nDeviations:");
  console.log(
    "  - Reimbursement.travelRequestId is non-null in the schema, so the ergonomics claim (a MATERIAL request) hangs off a same-day site-visit TravelRequest carrier created with the request."
  );
  console.log(
    "  - \"[Demo] SaaS India campaign bundle\" is the only request carrying formResponses (project_code, urgency); it routes to \"[Demo] Service — Growth (form fields)\". No projectId is set anywhere because the PRJ-GROWTH monthly cap would block submission."
  );
  console.log(
    "  - Anomaly and duplicate flags are computed at submission time and not persisted; the 680000 INR NAS request trips high.value.single when created."
  );
  console.log("\nseed:demo complete");
}

async function main(): Promise<void> {
  const users = await loadUsers();
  console.log("Cleaning previous [Demo] data...");
  await cleanup();
  console.log("Creating [Demo] approval templates...");
  await createTemplates(users);
  const idByTitle = new Map<string, string>();
  for (const spec of REQUEST_SPECS) {
    await assertRouting(spec, users);
    const id = await createSpec(spec, users);
    idByTitle.set(spec.title, id);
  }
  console.log(`Created ${REQUEST_SPECS.length} [Demo] purchase requests.`);
  await seedReimbursements(users);
  await seedComments(users, idByTitle);
  await copyReceiptFiles();
  await printSummary();
}

main()
  .catch((err: unknown) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => {
    void prisma.$disconnect();
  });
