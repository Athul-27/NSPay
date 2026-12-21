import { describe, it, expect, beforeEach, vi } from "vitest";
import express from "express";
import request from "supertest";

vi.mock("../src/lib/prisma.js", () => ({
  prisma: {
    purchaseRequest: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    approvalStep: {
      findMany: vi.fn(),
      updateMany: vi.fn(),
      update: vi.fn(),
    },
    notification: {
      create: vi.fn(),
    },
    auditLog: {
      create: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}));

import approvalRoutes from "../src/routes/approvals.js";
import { prisma } from "../src/lib/prisma.js";
import { signToken } from "../src/middleware/auth.js";
import { errorHandler } from "../src/middleware/error.js";

const app = express();
app.use(express.json());
app.use("/api/approvals", approvalRoutes);
app.use(errorHandler);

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

function requestRow(id: string, approverId: string) {
  return {
    id,
    title: `Request ${id}`,
    status: "PENDING",
    createdById: "requester-1",
    createdBy: { id: "requester-1", name: "Rex", email: "rex@nspay.dev" },
    approvalSteps: [{ id: `step-${id}`, requestId: id, approverId, stepOrder: 1, status: "PENDING" }],
  };
}

function setupTx() {
  const tx = {
    approvalStep: {
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      findMany: vi.fn().mockResolvedValue([
        { id: "step-req-1", approverId: "approver-1", stepOrder: 1, status: "APPROVED" },
      ]),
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
  vi.mocked(prisma.approvalStep.findMany).mockReset();
  vi.mocked(prisma.approvalStep.updateMany).mockReset();
  vi.mocked(prisma.approvalStep.update).mockReset();
  vi.mocked(prisma.notification.create).mockReset();
  vi.mocked(prisma.auditLog.create).mockReset();
  vi.mocked(prisma.$transaction).mockReset();
  vi.mocked(prisma.auditLog.create).mockResolvedValue({} as never);
  vi.mocked(prisma.notification.create).mockResolvedValue({} as never);
  const findUnique = vi.mocked(prisma.purchaseRequest.findUnique) as unknown as {
    mockImplementation: (fn: (args: { where: { id: string } }) => Promise<unknown>) => void;
  };
  findUnique.mockImplementation(async (args) => {
    if (args.where.id === "req-1") return requestRow("req-1", "approver-1");
    if (args.where.id === "req-2") return requestRow("req-2", "approver-2");
    return null;
  });
});

describe("POST /api/approvals/bulk-decide", () => {
  it("processes each item independently and reports per-item success and failure", async () => {
    setupTx();

    const res = await request(app)
      .post("/api/approvals/bulk-decide")
      .set("Authorization", `Bearer ${approverToken}`)
      .send({ requestIds: ["req-1", "req-2", "missing"], decision: "APPROVE", comment: "ok" });

    expect(res.status).toBe(200);
    expect(res.body.results).toEqual([
      { requestId: "req-1", ok: true },
      {
        requestId: "req-2",
        ok: false,
        error: "You are not the current approver for this step",
      },
      { requestId: "missing", ok: false, error: "Request not found" },
    ]);
  });

  it("rejects a selected request through the shared decide path", async () => {
    const tx = setupTx();

    const res = await request(app)
      .post("/api/approvals/bulk-decide")
      .set("Authorization", `Bearer ${approverToken}`)
      .send({ requestIds: ["req-1"], decision: "REJECT" });

    expect(res.status).toBe(200);
    expect(res.body.results).toEqual([{ requestId: "req-1", ok: true }]);
    expect(tx.approvalStep.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "REJECTED" }),
      })
    );
    expect(tx.purchaseRequest.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: "REJECTED" } })
    );
  });

  it("returns 422 for an empty requestIds array", async () => {
    const res = await request(app)
      .post("/api/approvals/bulk-decide")
      .set("Authorization", `Bearer ${approverToken}`)
      .send({ requestIds: [], decision: "APPROVE" });

    expect(res.status).toBe(422);
    expect(res.body.error).toBe("Validation failed");
    expect(prisma.purchaseRequest.findUnique).not.toHaveBeenCalled();
  });

  it("returns 422 for an invalid decision", async () => {
    const res = await request(app)
      .post("/api/approvals/bulk-decide")
      .set("Authorization", `Bearer ${approverToken}`)
      .send({ requestIds: ["req-1"], decision: "MAYBE" });

    expect(res.status).toBe(422);
    expect(res.body.error).toBe("Validation failed");
    expect(prisma.purchaseRequest.findUnique).not.toHaveBeenCalled();
  });

  it("returns 403 for a requester", async () => {
    const res = await request(app)
      .post("/api/approvals/bulk-decide")
      .set("Authorization", `Bearer ${requesterToken}`)
      .send({ requestIds: ["req-1"], decision: "APPROVE" });

    expect(res.status).toBe(403);
    expect(prisma.purchaseRequest.findUnique).not.toHaveBeenCalled();
  });
});
