import { describe, it, expect, beforeEach, vi } from "vitest";
import express from "express";
import request from "supertest";

vi.mock("../src/lib/prisma.js", () => ({
  prisma: {
    purchaseRequest: {
      findUnique: vi.fn(),
      update: vi.fn(),
      findMany: vi.fn(),
    },
    approvalStep: {
      findMany: vi.fn(),
      updateMany: vi.fn(),
      update: vi.fn(),
    },
    approvalTemplate: {
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      findMany: vi.fn(),
    },
    stepDecision: {
      findFirst: vi.fn(),
      create: vi.fn(),
      findMany: vi.fn(),
    },
    user: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    notification: {
      create: vi.fn(),
    },
    auditLog: {
      create: vi.fn(),
    },
    policyVersion: {
      create: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}));

import adminRoutes from "../src/routes/admin.js";
import approvalRoutes from "../src/routes/approvals.js";
import requestRoutes from "../src/routes/requests.js";
import { decideRequest } from "../src/services/lifecycle.js";
import { prisma } from "../src/lib/prisma.js";
import { signToken, type AuthUser } from "../src/middleware/auth.js";
import { errorHandler } from "../src/middleware/error.js";

const app = express();
app.use(express.json());
app.use("/api/admin", adminRoutes);
app.use("/api/approvals", approvalRoutes);
app.use("/api/requests", requestRoutes);
app.use(errorHandler);

const adminToken = signToken({ id: "admin-1", role: "ADMIN", name: "Ada", email: "ada@nspay.dev" });
const approverToken = signToken({
  id: "approver-1",
  role: "APPROVER",
  name: "Ann",
  email: "ann@nspay.dev",
});
const requesterToken = signToken({
  id: "requester-1",
  role: "REQUESTER",
  name: "Rex",
  email: "rex@nspay.dev",
});

const approverUser: AuthUser = {
  id: "approver-1",
  role: "APPROVER",
  name: "Ann",
  email: "ann@nspay.dev",
};
const adminUser: AuthUser = {
  id: "admin-1",
  role: "ADMIN",
  name: "Ada",
  email: "ada@nspay.dev",
};

const FAR_FUTURE = new Date("2027-06-01T00:00:00.000Z");

function quorumRow(templateId: string | null = "tpl-1") {
  return {
    id: "req-1",
    title: "Quorum drill press",
    status: "PENDING",
    createdById: "requester-1",
    createdBy: { id: "requester-1", name: "Rex", email: "rex@nspay.dev" },
    approvalSteps: [
      {
        id: "step-1",
        requestId: "req-1",
        templateId,
        approverId: "approver-1",
        stepOrder: 1,
        status: "PENDING",
        comment: null,
        dueAt: FAR_FUTURE,
        decidedAt: null,
      },
      {
        id: "step-2",
        requestId: "req-1",
        templateId,
        approverId: "approver-2",
        stepOrder: 2,
        status: "PENDING",
        comment: null,
        dueAt: null,
        decidedAt: null,
      },
    ],
  };
}

interface TxOptions {
  existingDecision?: unknown;
  approvals?: Array<{ approverId: string; decision: string }>;
  freshSteps?: Array<{ id: string; approverId: string; stepOrder: number; status: string }>;
  guardedCount?: number;
}

function setupTx(options: TxOptions = {}) {
  const tx = {
    stepDecision: {
      findFirst: vi.fn().mockResolvedValue(options.existingDecision ?? null),
      create: vi.fn().mockResolvedValue({}),
      findMany: vi.fn().mockResolvedValue(options.approvals ?? []),
    },
    approvalStep: {
      updateMany: vi.fn().mockResolvedValue({ count: options.guardedCount ?? 1 }),
      findMany: vi.fn().mockResolvedValue(options.freshSteps ?? []),
      update: vi.fn().mockResolvedValue({}),
    },
    purchaseRequest: { update: vi.fn().mockResolvedValue({}) },
  };
  const setTransaction = vi.mocked(prisma.$transaction) as unknown as {
    mockImplementation: (fn: (cb: (tx: unknown) => unknown) => Promise<unknown>) => void;
  };
  setTransaction.mockImplementation(async (cb) => cb(tx));
  return tx;
}

beforeEach(() => {
  vi.mocked(prisma.purchaseRequest.findUnique).mockReset();
  vi.mocked(prisma.purchaseRequest.update).mockReset();
  vi.mocked(prisma.purchaseRequest.findMany).mockReset();
  vi.mocked(prisma.approvalStep.findMany).mockReset();
  vi.mocked(prisma.approvalStep.updateMany).mockReset();
  vi.mocked(prisma.approvalStep.update).mockReset();
  vi.mocked(prisma.approvalTemplate.findUnique).mockReset();
  vi.mocked(prisma.approvalTemplate.create).mockReset();
  vi.mocked(prisma.approvalTemplate.update).mockReset();
  vi.mocked(prisma.approvalTemplate.findMany).mockReset();
  vi.mocked(prisma.stepDecision.findFirst).mockReset();
  vi.mocked(prisma.stepDecision.create).mockReset();
  vi.mocked(prisma.stepDecision.findMany).mockReset();
  vi.mocked(prisma.user.findMany).mockReset();
  vi.mocked(prisma.notification.create).mockReset();
  vi.mocked(prisma.auditLog.create).mockReset();
  vi.mocked(prisma.policyVersion.create).mockReset();
  vi.mocked(prisma.$transaction).mockReset();
  vi.mocked(prisma.auditLog.create).mockResolvedValue({} as never);
  vi.mocked(prisma.notification.create).mockResolvedValue({} as never);
  vi.mocked(prisma.policyVersion.create).mockResolvedValue({} as never);
  vi.mocked(prisma.approvalTemplate.findMany).mockResolvedValue([] as never);
});

describe("decideRequest with quorum 2", () => {
  it("keeps the step pending after the first approval and notifies the other approver", async () => {
    vi.mocked(prisma.purchaseRequest.findUnique).mockResolvedValue(quorumRow() as never);
    vi.mocked(prisma.approvalTemplate.findUnique).mockResolvedValue({ quorum: 2 } as never);
    const tx = setupTx({ approvals: [{ approverId: "approver-1", decision: "APPROVED" }] });
    vi.mocked(prisma.user.findMany).mockResolvedValue([{ id: "admin-1" }] as never);

    const result = await decideRequest("req-1", approverUser, "APPROVED", "in budget");

    expect(result).toEqual({
      requestId: "req-1",
      status: "PENDING",
      nextStepOrder: null,
      quorumPending: true,
      quorum: 2,
      approvalsCount: 1,
    });
    expect(prisma.approvalTemplate.findUnique).toHaveBeenCalledWith({
      where: { id: "tpl-1" },
      select: { quorum: true },
    });
    expect(tx.stepDecision.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          stepId: "step-1",
          approverId: "approver-1",
          decision: "APPROVED",
          comment: "in budget",
        }),
      })
    );
    expect(tx.approvalStep.updateMany).not.toHaveBeenCalled();
    expect(tx.approvalStep.update).not.toHaveBeenCalled();
    expect(prisma.notification.create).toHaveBeenCalledTimes(1);
    expect(prisma.notification.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ userId: "admin-1", type: "APPROVAL_REQUIRED" }),
      })
    );
    expect(prisma.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: "approval.quorum_pending" }),
      })
    );
  });

  it("advances the chain when the second distinct approver approves", async () => {
    vi.mocked(prisma.purchaseRequest.findUnique).mockResolvedValue(quorumRow() as never);
    vi.mocked(prisma.approvalTemplate.findUnique).mockResolvedValue({ quorum: 2 } as never);
    const tx = setupTx({
      approvals: [
        { approverId: "approver-1", decision: "APPROVED" },
        { approverId: "admin-1", decision: "APPROVED" },
      ],
      freshSteps: [
        { id: "step-1", approverId: "approver-1", stepOrder: 1, status: "APPROVED" },
        { id: "step-2", approverId: "approver-2", stepOrder: 2, status: "PENDING" },
      ],
    });

    const result = await decideRequest("req-1", adminUser, "APPROVED");

    expect(result).toEqual({ requestId: "req-1", status: "PENDING", nextStepOrder: 2 });
    expect(tx.stepDecision.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          stepId: "step-1",
          approverId: "admin-1",
          decision: "APPROVED",
        }),
      })
    );
    expect(tx.approvalStep.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "step-1", status: "PENDING" },
        data: expect.objectContaining({ status: "APPROVED" }),
      })
    );
    expect(tx.approvalStep.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "step-2" },
        data: { dueAt: expect.any(Date) },
      })
    );
    expect(prisma.notification.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ userId: "approver-2", type: "APPROVAL_REQUIRED" }),
      })
    );
    expect(prisma.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: "approval.advanced" }),
      })
    );
  });

  it("rejects a second decision by the same approver with 409", async () => {
    vi.mocked(prisma.purchaseRequest.findUnique).mockResolvedValue(quorumRow() as never);
    vi.mocked(prisma.approvalTemplate.findUnique).mockResolvedValue({ quorum: 2 } as never);
    const tx = setupTx({
      existingDecision: {
        id: "dec-1",
        stepId: "step-1",
        approverId: "approver-1",
        decision: "APPROVED",
      },
    });

    await expect(decideRequest("req-1", approverUser, "APPROVED")).rejects.toMatchObject({
      status: 409,
      message: "You have already decided on this step",
    });

    expect(tx.stepDecision.create).not.toHaveBeenCalled();
    expect(tx.approvalStep.updateMany).not.toHaveBeenCalled();
  });

  it("rejects the request immediately when a quorum step is rejected", async () => {
    vi.mocked(prisma.purchaseRequest.findUnique).mockResolvedValue(quorumRow() as never);
    vi.mocked(prisma.approvalTemplate.findUnique).mockResolvedValue({ quorum: 2 } as never);
    const tx = setupTx();

    const result = await decideRequest("req-1", approverUser, "REJECTED", "no budget");

    expect(result).toEqual({ requestId: "req-1", status: "REJECTED" });
    expect(tx.stepDecision.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          stepId: "step-1",
          approverId: "approver-1",
          decision: "REJECTED",
          comment: "no budget",
        }),
      })
    );
    expect(tx.approvalStep.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "step-1", status: "PENDING" },
        data: expect.objectContaining({ status: "REJECTED" }),
      })
    );
    expect(tx.approvalStep.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { requestId: "req-1", status: "PENDING" },
        data: { status: "SKIPPED" },
      })
    );
    expect(tx.purchaseRequest.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: "REJECTED" } })
    );
    expect(prisma.notification.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ userId: "requester-1", type: "REJECTED" }),
      })
    );
  });

  it("still short-circuits when the second approver rejects after one approval", async () => {
    vi.mocked(prisma.purchaseRequest.findUnique).mockResolvedValue(quorumRow() as never);
    vi.mocked(prisma.approvalTemplate.findUnique).mockResolvedValue({ quorum: 2 } as never);
    const tx = setupTx({ approvals: [{ approverId: "approver-1", decision: "APPROVED" }] });

    const result = await decideRequest("req-1", adminUser, "REJECTED", "scope creep");

    expect(result).toEqual({ requestId: "req-1", status: "REJECTED" });
    expect(tx.stepDecision.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ approverId: "admin-1", decision: "REJECTED" }),
      })
    );
    expect(tx.stepDecision.findMany).not.toHaveBeenCalled();
    expect(tx.purchaseRequest.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: "REJECTED" } })
    );
  });
});

describe("decideRequest quorum 1 regression", () => {
  it("advances on a single approval without touching step decisions", async () => {
    vi.mocked(prisma.purchaseRequest.findUnique).mockResolvedValue(quorumRow() as never);
    vi.mocked(prisma.approvalTemplate.findUnique).mockResolvedValue({ quorum: 1 } as never);
    const tx = setupTx({
      freshSteps: [
        { id: "step-1", approverId: "approver-1", stepOrder: 1, status: "APPROVED" },
        { id: "step-2", approverId: "approver-2", stepOrder: 2, status: "PENDING" },
      ],
    });

    const result = await decideRequest("req-1", approverUser, "APPROVED");

    expect(result).toEqual({ requestId: "req-1", status: "PENDING", nextStepOrder: 2 });
    expect(tx.stepDecision.findFirst).not.toHaveBeenCalled();
    expect(tx.stepDecision.create).not.toHaveBeenCalled();
    expect(tx.stepDecision.findMany).not.toHaveBeenCalled();
    expect(tx.approvalStep.updateMany).toHaveBeenCalledTimes(1);
    expect(tx.approvalStep.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "step-2" },
        data: { dueAt: expect.any(Date) },
      })
    );
    expect(prisma.notification.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ userId: "approver-2", type: "APPROVAL_REQUIRED" }),
      })
    );
  });

  it("treats a step without a template as quorum 1", async () => {
    vi.mocked(prisma.purchaseRequest.findUnique).mockResolvedValue(quorumRow(null) as never);
    const tx = setupTx({
      freshSteps: [
        { id: "step-1", approverId: "approver-1", stepOrder: 1, status: "APPROVED" },
        { id: "step-2", approverId: "approver-2", stepOrder: 2, status: "PENDING" },
      ],
    });

    const result = await decideRequest("req-1", approverUser, "APPROVED");

    expect(result).toEqual({ requestId: "req-1", status: "PENDING", nextStepOrder: 2 });
    expect(prisma.approvalTemplate.findUnique).not.toHaveBeenCalled();
    expect(tx.stepDecision.create).not.toHaveBeenCalled();
  });
});

describe("admin template quorum", () => {
  it("creates a template with quorum 2", async () => {
    vi.mocked(prisma.approvalTemplate.create).mockResolvedValue({
      id: "tpl-9",
      name: "Quorum chain",
      requestType: "MATERIAL",
      isActive: true,
      quorum: 2,
      minAmountInr: null,
      maxAmountInr: null,
      createdAt: new Date("2026-12-21T10:00:00.000Z"),
      steps: [],
    } as never);

    const res = await request(app)
      .post("/api/admin/templates")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        name: "Quorum chain",
        requestType: "MATERIAL",
        approverIds: ["approver-1", "admin-1"],
        quorum: 2,
      });

    expect(res.status).toBe(201);
    expect(prisma.approvalTemplate.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ quorum: 2 }),
      })
    );
  });

  it("defaults quorum to 1 when omitted", async () => {
    vi.mocked(prisma.approvalTemplate.create).mockResolvedValue({
      id: "tpl-10",
      name: "Plain chain",
      requestType: "MATERIAL",
      isActive: true,
      quorum: 1,
      minAmountInr: null,
      maxAmountInr: null,
      createdAt: new Date("2026-12-21T10:00:00.000Z"),
      steps: [],
    } as never);

    const res = await request(app)
      .post("/api/admin/templates")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ name: "Plain chain", requestType: "MATERIAL", approverIds: ["approver-1"] });

    expect(res.status).toBe(201);
    expect(prisma.approvalTemplate.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ quorum: 1 }),
      })
    );
  });

  it("rejects quorum values other than 1 or 2 on create", async () => {
    const res = await request(app)
      .post("/api/admin/templates")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        name: "Bad quorum",
        requestType: "MATERIAL",
        approverIds: ["approver-1"],
        quorum: 3,
      });

    expect(res.status).toBe(422);
    expect(res.body.error).toBe("Validation failed");
    expect(prisma.approvalTemplate.create).not.toHaveBeenCalled();
  });

  it("updates the template quorum", async () => {
    vi.mocked(prisma.approvalTemplate.findUnique).mockResolvedValue({
      id: "tpl-1",
      name: "Standard",
      requestType: "MATERIAL",
      isActive: true,
      quorum: 1,
    } as never);
    vi.mocked(prisma.approvalTemplate.update).mockResolvedValue({
      id: "tpl-1",
      name: "Standard",
      requestType: "MATERIAL",
      isActive: true,
      quorum: 2,
      minAmountInr: null,
      maxAmountInr: null,
      createdAt: new Date("2026-12-21T10:00:00.000Z"),
      steps: [],
    } as never);

    const res = await request(app)
      .patch("/api/admin/templates/tpl-1")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ quorum: 2 });

    expect(res.status).toBe(200);
    expect(prisma.approvalTemplate.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { quorum: 2 } })
    );
  });

  it("rejects an invalid quorum on patch with 422", async () => {
    const res = await request(app)
      .patch("/api/admin/templates/tpl-1")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ quorum: 5 });

    expect(res.status).toBe(422);
    expect(res.body.error).toBe("quorum must be 1 or 2");
    expect(prisma.approvalTemplate.update).not.toHaveBeenCalled();
  });

  it("still toggles isActive without touching quorum", async () => {
    vi.mocked(prisma.approvalTemplate.findUnique).mockResolvedValue({
      id: "tpl-1",
      name: "Standard",
      requestType: "MATERIAL",
      isActive: true,
      quorum: 1,
    } as never);
    vi.mocked(prisma.approvalTemplate.update).mockResolvedValue({
      id: "tpl-1",
      name: "Standard",
      requestType: "MATERIAL",
      isActive: false,
      quorum: 1,
      minAmountInr: null,
      maxAmountInr: null,
      createdAt: new Date("2026-12-21T10:00:00.000Z"),
      steps: [],
    } as never);

    const res = await request(app)
      .patch("/api/admin/templates/tpl-1")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ isActive: false });

    expect(res.status).toBe(200);
    expect(prisma.approvalTemplate.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { isActive: false } })
    );
  });
});

describe("quorum payload exposure", () => {
  const decidedAt = new Date("2026-12-21T10:00:00.000Z");

  function pendingStep() {
    return {
      id: "step-1",
      requestId: "req-1",
      templateId: "tpl-1",
      approverId: "approver-1",
      stepOrder: 1,
      status: "PENDING",
      comment: null,
      dueAt: FAR_FUTURE,
      decidedAt: null,
      approver: { id: "approver-1", name: "Ann" },
      template: { id: "tpl-1", name: "Standard", quorum: 2 },
      decisions: [
        {
          id: "dec-1",
          stepId: "step-1",
          approverId: "admin-1",
          decision: "APPROVED",
          comment: null,
          decidedAt,
          approver: { id: "admin-1", name: "Ada" },
        },
      ],
    };
  }

  it("exposes quorum, approvalsCount and decisions on pending queue steps", async () => {
    vi.mocked(prisma.purchaseRequest.findMany).mockResolvedValue([
      {
        id: "req-1",
        title: "Quorum drill press",
        status: "PENDING",
        createdById: "requester-1",
        createdBy: { id: "requester-1", name: "Rex", email: "rex@nspay.dev", department: "Ops" },
        updatedAt: new Date("2026-12-21T09:00:00.000Z"),
        approvalSteps: [pendingStep()],
      },
    ] as never);

    const res = await request(app)
      .get("/api/approvals/pending")
      .set("Authorization", `Bearer ${approverToken}`);

    expect(res.status).toBe(200);
    const row = res.body.requests[0];
    const step = row.approvalSteps[0];
    expect(step.quorum).toBe(2);
    expect(step.approvalsCount).toBe(1);
    expect(step.decisions).toHaveLength(1);
    expect(step.decisions[0]).toEqual(
      expect.objectContaining({
        id: "dec-1",
        stepId: "step-1",
        approverId: "admin-1",
        approverName: "Ada",
        decision: "APPROVED",
        comment: null,
        decidedAt: decidedAt.toISOString(),
        approver: { id: "admin-1", name: "Ada" },
      })
    );
    expect(step.approver).toEqual({ id: "approver-1", name: "Ann" });
    expect(step.template).toEqual({ id: "tpl-1", name: "Standard", quorum: 2 });
    expect(step.overdue).toBe(false);
    expect(row.myStepOrder).toBe(1);
  });

  it("exposes quorum data on request detail steps", async () => {
    vi.mocked(prisma.purchaseRequest.findUnique).mockResolvedValue({
      id: "req-1",
      title: "Quorum drill press",
      status: "PENDING",
      createdById: "requester-1",
      createdBy: { id: "requester-1", name: "Rex", email: "rex@nspay.dev", department: "Ops" },
      approvalSteps: [pendingStep()],
      travelRequest: null,
      receipts: [],
    } as never);

    const res = await request(app)
      .get("/api/requests/req-1")
      .set("Authorization", `Bearer ${requesterToken}`);

    expect(res.status).toBe(200);
    const step = res.body.request.approvalSteps[0];
    expect(step.quorum).toBe(2);
    expect(step.approvalsCount).toBe(1);
    expect(step.decisions[0].approverName).toBe("Ada");
    expect(step.decisions[0].decision).toBe("APPROVED");
    expect(step.decisions[0].decidedAt).toBe(decidedAt.toISOString());
  });

  it("reports quorum-pending state in bulk-decide results", async () => {
    vi.mocked(prisma.purchaseRequest.findUnique).mockResolvedValue(quorumRow() as never);
    vi.mocked(prisma.approvalTemplate.findUnique).mockResolvedValue({ quorum: 2 } as never);
    setupTx({ approvals: [{ approverId: "approver-1", decision: "APPROVED" }] });
    vi.mocked(prisma.user.findMany).mockResolvedValue([{ id: "admin-1" }] as never);

    const res = await request(app)
      .post("/api/approvals/bulk-decide")
      .set("Authorization", `Bearer ${approverToken}`)
      .send({ requestIds: ["req-1"], decision: "APPROVE" });

    expect(res.status).toBe(200);
    expect(res.body.results).toEqual([
      {
        requestId: "req-1",
        ok: true,
        status: "PENDING",
        quorumPending: true,
        quorum: 2,
        approvalsCount: 1,
      },
    ]);
  });
});