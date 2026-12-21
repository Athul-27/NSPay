import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../src/lib/prisma.js", () => ({
  prisma: {
    purchaseRequest: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    approvalStep: {
      findMany: vi.fn(),
      createMany: vi.fn(),
      updateMany: vi.fn(),
      update: vi.fn(),
      deleteMany: vi.fn(),
    },
    approvalTemplate: { findMany: vi.fn() },
    user: { findFirst: vi.fn() },
    budgetPolicy: { findMany: vi.fn() },
    projectBudget: { findUnique: vi.fn() },
    rate: { findMany: vi.fn() },
    notification: { findMany: vi.fn(), create: vi.fn() },
    auditLog: { create: vi.fn() },
    $transaction: vi.fn(),
  },
}));

import { prisma } from "../src/lib/prisma.js";
import {
  createAndSubmitRequest,
  decideRequest,
  validateBudgetOverride,
} from "../src/services/lifecycle.js";
import {
  SLA_HOURS,
  activateFirstStep,
  isOverdue,
  slaDueAt,
} from "../src/services/approval.js";
import {
  runSlaReminders,
  slaReminderCutoff,
  slaRemindersEnabled,
} from "../src/services/sla.js";

const admin = { id: "admin-1", role: "ADMIN" as const, name: "Ada Admin", email: "ada@x.dev" };
const requester = {
  id: "user-1",
  role: "REQUESTER" as const,
  name: "Rita Requester",
  email: "rita@x.dev",
};
const approver1 = {
  id: "appr-1",
  role: "APPROVER" as const,
  name: "Approver One",
  email: "appr1@x.dev",
};

const baseInput = {
  type: "MATERIAL" as const,
  title: "Laptops",
  description: "Need laptops for the team",
  amount: 20000,
  currency: "INR",
  department: "Engineering",
};

interface CreatedData {
  budgetOverride?: boolean;
  overrideReason?: string | null;
  approvalSteps?: { create?: Array<{ approverId: string; stepOrder: number; dueAt: Date | null }> };
}

function setupDefaults(): void {
  vi.mocked(prisma.budgetPolicy.findMany).mockResolvedValue([
    { department: "Engineering", category: null, monthlyLimitInr: 10000 },
  ] as never);
  vi.mocked(prisma.purchaseRequest.findMany).mockResolvedValue([] as never);
  vi.mocked(prisma.projectBudget.findUnique).mockResolvedValue(null as never);
  vi.mocked(prisma.approvalTemplate.findMany).mockResolvedValue([
    {
      id: "tpl-1",
      minAmountInr: null,
      maxAmountInr: null,
      steps: [
        { approverId: "appr-1", stepOrder: 1 },
        { approverId: "appr-2", stepOrder: 2 },
      ],
    },
  ] as never);
  vi.mocked(prisma.purchaseRequest.create).mockResolvedValue({
    id: "req-1",
    title: "Laptops",
    type: "MATERIAL",
    amount: 20000,
    currency: "INR",
    department: "Engineering",
    status: "PENDING",
    travelRequest: null,
  } as never);
  vi.mocked(prisma.notification.create).mockResolvedValue({} as never);
  vi.mocked(prisma.auditLog.create).mockResolvedValue({} as never);
  vi.mocked(prisma.rate.findMany).mockResolvedValue([] as never);
  vi.mocked(prisma.user.findFirst).mockResolvedValue({ id: "admin-1" } as never);
}

beforeEach(() => {
  vi.mocked(prisma.budgetPolicy.findMany).mockReset();
  vi.mocked(prisma.purchaseRequest.findMany).mockReset();
  vi.mocked(prisma.purchaseRequest.findUnique).mockReset();
  vi.mocked(prisma.purchaseRequest.create).mockReset();
  vi.mocked(prisma.purchaseRequest.update).mockReset();
  vi.mocked(prisma.approvalStep.findMany).mockReset();
  vi.mocked(prisma.approvalStep.update).mockReset();
  vi.mocked(prisma.approvalStep.updateMany).mockReset();
  vi.mocked(prisma.approvalTemplate.findMany).mockReset();
  vi.mocked(prisma.user.findFirst).mockReset();
  vi.mocked(prisma.projectBudget.findUnique).mockReset();
  vi.mocked(prisma.rate.findMany).mockReset();
  vi.mocked(prisma.notification.findMany).mockReset();
  vi.mocked(prisma.notification.create).mockReset();
  vi.mocked(prisma.auditLog.create).mockReset();
  vi.mocked(prisma.$transaction).mockReset();
  setupDefaults();
});

function createdData(): CreatedData {
  const call = vi.mocked(prisma.purchaseRequest.create).mock.calls[0];
  return (call?.[0] as unknown as { data: CreatedData }).data;
}

describe("budget override validation", () => {
  it("rejects budgetOverride for a non-admin with 403", async () => {
    await expect(
      createAndSubmitRequest(
        { ...baseInput, budgetOverride: true, overrideReason: "Executive approved exception" },
        requester
      )
    ).rejects.toMatchObject({ status: 403, message: "Only admins can override budget limits" });
    expect(prisma.purchaseRequest.create).not.toHaveBeenCalled();
  });

  it("requires an overrideReason of at least 10 characters for admins", async () => {
    await expect(
      createAndSubmitRequest({ ...baseInput, budgetOverride: true }, admin)
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      createAndSubmitRequest(
        { ...baseInput, budgetOverride: true, overrideReason: "short" },
        admin
      )
    ).rejects.toMatchObject({ status: 400 });
    expect(prisma.purchaseRequest.create).not.toHaveBeenCalled();
  });

  it("validateBudgetOverride allows non-admins without the flag and admins with a reason", () => {
    expect(() => validateBudgetOverride({ budgetOverride: false }, requester)).not.toThrow();
    expect(() =>
      validateBudgetOverride(
        { budgetOverride: true, overrideReason: "Executive approved exception" },
        admin
      )
    ).not.toThrow();
    expect(() => validateBudgetOverride({ budgetOverride: true }, requester)).toThrow(
      expect.objectContaining({ status: 403 })
    );
  });
});

describe("budget override on creation", () => {
  it("persists override, audits it, and sets dueAt on the first step when over budget", async () => {
    const before = Date.now();
    const { request } = await createAndSubmitRequest(
      { ...baseInput, budgetOverride: true, overrideReason: "Executive approved exception" },
      admin
    );
    expect(request.id).toBe("req-1");
    const data = createdData();
    expect(data.budgetOverride).toBe(true);
    expect(data.overrideReason).toBe("Executive approved exception");
    const steps = data.approvalSteps?.create ?? [];
    expect(steps).toHaveLength(2);
    expect(steps[0]?.dueAt).toBeInstanceOf(Date);
    expect(Math.abs((steps[0]?.dueAt?.getTime() ?? 0) - (before + 48 * 60 * 60 * 1000))).toBeLessThan(5000);
    expect(steps[1]?.dueAt).toBeNull();
    expect(prisma.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: "request.budget_overridden",
          entityType: "PurchaseRequest",
          entityId: "req-1",
          details: { reason: "Executive approved exception" },
        }),
      })
    );
  });

  it("still blocks over-budget requests without the flag", async () => {
    await expect(createAndSubmitRequest(baseInput, requester)).rejects.toMatchObject({
      status: 422,
    });
    expect(prisma.purchaseRequest.create).not.toHaveBeenCalled();
  });

  it("persists defaults and first-step dueAt for a normal under-budget request", async () => {
    await createAndSubmitRequest({ ...baseInput, amount: 5000 }, requester);
    const data = createdData();
    expect(data.budgetOverride).toBe(false);
    expect(data.overrideReason).toBeNull();
    expect(data.approvalSteps?.create?.[0]?.dueAt).toBeInstanceOf(Date);
    expect(data.approvalSteps?.create?.[1]?.dueAt).toBeNull();
  });
});

describe("SLA dueAt activation", () => {
  it("exports SLA_HOURS as 48 and computes dueAt from a fixed start", () => {
    expect(SLA_HOURS).toBe(48);
    expect(slaDueAt(new Date("2026-01-01T00:00:00Z")).toISOString()).toBe("2026-01-03T00:00:00.000Z");
  });

  it("activateFirstStep sets dueAt only on the lowest-order row", () => {
    const rows = activateFirstStep(
      [
        { approverId: "appr-2", stepOrder: 2, templateId: "tpl-1" },
        { approverId: "appr-1", stepOrder: 1, templateId: "tpl-1" },
      ],
      new Date("2026-01-01T00:00:00Z")
    );
    expect(rows.find((r) => r.stepOrder === 1)?.dueAt?.toISOString()).toBe("2026-01-03T00:00:00.000Z");
    expect(rows.find((r) => r.stepOrder === 2)?.dueAt).toBeNull();
  });

  it("sets dueAt on the next step when advancing on approve", async () => {
    vi.mocked(prisma.purchaseRequest.findUnique).mockResolvedValue({
      id: "req-1",
      title: "Laptops",
      type: "MATERIAL",
      amount: 100,
      currency: "INR",
      department: "Engineering",
      status: "PENDING",
      createdById: "user-1",
      approvalSteps: [
        { id: "step-1", approverId: "appr-1", stepOrder: 1, status: "PENDING" },
        { id: "step-2", approverId: "appr-2", stepOrder: 2, status: "PENDING" },
      ],
    } as never);
    const tx = {
      approvalStep: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        findMany: vi.fn().mockResolvedValue([
          { id: "step-1", approverId: "appr-1", stepOrder: 1, status: "APPROVED" },
          { id: "step-2", approverId: "appr-2", stepOrder: 2, status: "PENDING" },
        ]),
        update: vi.fn().mockResolvedValue({}),
      },
      purchaseRequest: { update: vi.fn().mockResolvedValue({}) },
    };
    const setTransaction = vi.mocked(prisma.$transaction) as unknown as {
      mockImplementation: (fn: (cb: (tx: unknown) => unknown) => Promise<unknown>) => void;
    };
    setTransaction.mockImplementation(async (cb) => cb(tx));
    const before = Date.now();
    const result = await decideRequest("req-1", approver1, "APPROVED");
    expect(result).toMatchObject({ status: "PENDING", nextStepOrder: 2 });
    expect(tx.approvalStep.update).toHaveBeenCalledTimes(1);
    const updateCall = tx.approvalStep.update.mock.calls[0]?.[0] as {
      where: { id: string };
      data: { dueAt: Date };
    };
    expect(updateCall.where).toEqual({ id: "step-2" });
    expect(updateCall.data.dueAt).toBeInstanceOf(Date);
    expect(Math.abs(updateCall.data.dueAt.getTime() - (before + 48 * 60 * 60 * 1000))).toBeLessThan(5000);
  });
});

describe("overdue computation", () => {
  const now = new Date("2026-01-10T12:00:00Z");
  it("is overdue when PENDING and dueAt is before now", () => {
    expect(isOverdue(new Date("2026-01-10T11:59:59Z"), "PENDING", now)).toBe(true);
  });
  it("is not overdue when dueAt is in the future", () => {
    expect(isOverdue(new Date("2026-01-10T12:00:01Z"), "PENDING", now)).toBe(false);
  });
  it("is not overdue when dueAt equals now or the step is not PENDING", () => {
    expect(isOverdue(now, "PENDING", now)).toBe(false);
    expect(isOverdue(new Date("2026-01-01T00:00:00Z"), "APPROVED", now)).toBe(false);
  });
  it("is not overdue when dueAt is null", () => {
    expect(isOverdue(null, "PENDING", now)).toBe(false);
    expect(isOverdue(undefined, "PENDING", now)).toBe(false);
  });
});

describe("SLA reminders", () => {
  it("respects the env flag and defaults on outside production", () => {
    expect(slaRemindersEnabled({ SLA_REMINDERS_ENABLED: "true", NODE_ENV: "production" })).toBe(true);
    expect(slaRemindersEnabled({ SLA_REMINDERS_ENABLED: "false", NODE_ENV: "development" })).toBe(false);
    expect(slaRemindersEnabled({ SLA_REMINDERS_ENABLED: "0", NODE_ENV: "development" })).toBe(false);
    expect(slaRemindersEnabled({ NODE_ENV: "development" })).toBe(true);
    expect(slaRemindersEnabled({ NODE_ENV: "production" })).toBe(false);
  });

  it("queries steps due more than 24h ago and notifies once per request+approver", async () => {
    const now = new Date("2026-01-10T12:00:00Z");
    vi.mocked(prisma.approvalStep.findMany).mockResolvedValue([
      {
        id: "step-1",
        requestId: "req-1",
        approverId: "appr-1",
        status: "PENDING",
        dueAt: new Date("2026-01-08T00:00:00Z"),
        request: { id: "req-1", title: "Laptops" },
      },
      {
        id: "step-2",
        requestId: "req-2",
        approverId: "appr-2",
        status: "PENDING",
        dueAt: new Date("2026-01-08T00:00:00Z"),
        request: { id: "req-2", title: "Monitors" },
      },
    ] as never);
    const findNotifications = vi.mocked(prisma.notification.findMany) as unknown as {
      mockImplementation: (fn: (args: { where: { userId: string } }) => Promise<unknown>) => void;
    };
    findNotifications.mockImplementation(async ({ where }) =>
      where.userId === "appr-2"
        ? [{ userId: "appr-2", type: "sla.reminder", message: "Approval for request req-2 is overdue" }]
        : []
    );
    const created = await runSlaReminders(now);
    expect(created).toBe(1);
    expect(prisma.approvalStep.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: "PENDING", dueAt: { lt: slaReminderCutoff(now) } },
      })
    );
    expect(prisma.notification.create).toHaveBeenCalledTimes(1);
    expect(prisma.notification.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: "appr-1",
          type: "sla.reminder",
          message: expect.stringContaining("req-1"),
        }),
      })
    );
  });

  it("creates no notifications when no step is past the grace period", async () => {
    vi.mocked(prisma.approvalStep.findMany).mockResolvedValue([] as never);
    await expect(runSlaReminders()).resolves.toBe(0);
    expect(prisma.notification.create).not.toHaveBeenCalled();
  });
});
