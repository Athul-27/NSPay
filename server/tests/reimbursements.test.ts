import { describe, it, expect, beforeEach, vi } from "vitest";
import express from "express";
import request from "supertest";

const { mockTx } = vi.hoisted(() => ({
  mockTx: {
    reimbursement: {
      updateMany: vi.fn(),
      findUniqueOrThrow: vi.fn(),
    },
  },
}));

vi.mock("../src/lib/prisma.js", () => ({
  prisma: {
    reimbursement: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
    },
    user: { findMany: vi.fn() },
    notification: { create: vi.fn() },
    rate: { findMany: vi.fn() },
    $transaction: vi.fn((fn: (tx: typeof mockTx) => Promise<unknown>) => fn(mockTx)),
  },
}));

import reimbursementRoutes from "../src/routes/reimbursements.js";
import { prisma } from "../src/lib/prisma.js";
import { signToken } from "../src/middleware/auth.js";
import { errorHandler } from "../src/middleware/error.js";

const app = express();
app.use(express.json());
app.use("/api/reimbursements", reimbursementRoutes);
app.use(errorHandler);

const adminToken = signToken({ id: "admin-1", role: "ADMIN", name: "Ada", email: "ada@nspay.dev" });
const approverToken = signToken({
  id: "approver-1",
  role: "APPROVER",
  name: "Ann",
  email: "ann@nspay.dev",
});

function reimbursementRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "reimb-1",
    travelRequestId: "travel-1",
    requesterId: "req-1",
    amount: 25000,
    currency: "INR",
    amountInr: 25000,
    fxRateToInr: 1,
    status: "SUBMITTED",
    submittedAt: new Date("2026-12-01T00:00:00.000Z"),
    receipts: [],
    requester: { id: "req-1", name: "Rex" },
    travelRequest: {
      id: "travel-1",
      passportNumber: "M4521879",
      request: { id: "tr-1", title: "Kyoto offsite", status: "APPROVED", createdById: "req-1" },
    },
    ...overrides,
  };
}

beforeEach(() => {
  vi.mocked(prisma.reimbursement.findUnique).mockReset();
  vi.mocked(prisma.notification.create).mockReset().mockResolvedValue({} as never);
  mockTx.reimbursement.updateMany.mockReset();
  mockTx.reimbursement.findUniqueOrThrow.mockReset();
});

describe("POST /api/reimbursements/:id/approve - decision guard", () => {
  it("returns 409 when the conditional update matches no row", async () => {
    vi.mocked(prisma.reimbursement.findUnique).mockResolvedValue(reimbursementRow() as never);
    mockTx.reimbursement.updateMany.mockResolvedValue({ count: 0 });

    const res = await request(app)
      .post("/api/reimbursements/reimb-1/approve")
      .set("Authorization", `Bearer ${approverToken}`)
      .send({});

    expect(res.status).toBe(409);
    expect(res.body.error).toBe("Reimbursement decision already recorded - refresh and try again");
    expect(mockTx.reimbursement.updateMany).toHaveBeenCalledWith({
      where: { id: "reimb-1", status: "SUBMITTED" },
      data: { status: "APPROVED" },
    });
    expect(prisma.notification.create).not.toHaveBeenCalled();
  });

  it("approves a SUBMITTED reimbursement and notifies the requester", async () => {
    vi.mocked(prisma.reimbursement.findUnique).mockResolvedValue(reimbursementRow() as never);
    mockTx.reimbursement.updateMany.mockResolvedValue({ count: 1 });
    mockTx.reimbursement.findUniqueOrThrow.mockResolvedValue(
      reimbursementRow({ status: "APPROVED" }) as never
    );

    const res = await request(app)
      .post("/api/reimbursements/reimb-1/approve")
      .set("Authorization", `Bearer ${approverToken}`)
      .send({ comment: "looks good" });

    expect(res.status).toBe(200);
    expect(res.body.reimbursement.status).toBe("APPROVED");
    expect(prisma.notification.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: "req-1",
          type: "REIMBURSEMENT_APPROVED",
          message: expect.stringContaining("approved your reimbursement of 25000 INR"),
        }),
      })
    );
  });

  it("returns 404 when the reimbursement does not exist", async () => {
    vi.mocked(prisma.reimbursement.findUnique).mockResolvedValue(null as never);

    const res = await request(app)
      .post("/api/reimbursements/missing/approve")
      .set("Authorization", `Bearer ${approverToken}`)
      .send({});

    expect(res.status).toBe(404);
    expect(res.body.error).toBe("Reimbursement not found");
    expect(mockTx.reimbursement.updateMany).not.toHaveBeenCalled();
  });
});

describe("POST /api/reimbursements/:id/pay", () => {
  it("marks an APPROVED reimbursement PAID and notifies the requester", async () => {
    vi.mocked(prisma.reimbursement.findUnique).mockResolvedValue(
      reimbursementRow({ status: "APPROVED" }) as never
    );
    mockTx.reimbursement.updateMany.mockResolvedValue({ count: 1 });
    mockTx.reimbursement.findUniqueOrThrow.mockResolvedValue(
      reimbursementRow({ status: "PAID" }) as never
    );

    const res = await request(app)
      .post("/api/reimbursements/reimb-1/pay")
      .set("Authorization", `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.reimbursement.status).toBe("PAID");
    expect(mockTx.reimbursement.updateMany).toHaveBeenCalledWith({
      where: { id: "reimb-1", status: "APPROVED" },
      data: { status: "PAID" },
    });
    expect(prisma.notification.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: "req-1",
          type: "PAID",
          title: "Reimbursement paid",
          message: expect.stringContaining("marked as paid"),
        }),
      })
    );
  });

  it("rejects non-admin callers with 403", async () => {
    const res = await request(app)
      .post("/api/reimbursements/reimb-1/pay")
      .set("Authorization", `Bearer ${approverToken}`);

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("Insufficient permissions");
    expect(prisma.reimbursement.findUnique).not.toHaveBeenCalled();
  });

  it("returns 409 when the reimbursement is not APPROVED", async () => {
    vi.mocked(prisma.reimbursement.findUnique).mockResolvedValue(reimbursementRow() as never);
    mockTx.reimbursement.updateMany.mockResolvedValue({ count: 0 });

    const res = await request(app)
      .post("/api/reimbursements/reimb-1/pay")
      .set("Authorization", `Bearer ${adminToken}`);

    expect(res.status).toBe(409);
    expect(res.body.error).toBe("Reimbursement is not approved for payment");
    expect(prisma.notification.create).not.toHaveBeenCalled();
  });

  it("returns 404 when the reimbursement does not exist", async () => {
    vi.mocked(prisma.reimbursement.findUnique).mockResolvedValue(null as never);

    const res = await request(app)
      .post("/api/reimbursements/missing/pay")
      .set("Authorization", `Bearer ${adminToken}`);

    expect(res.status).toBe(404);
    expect(res.body.error).toBe("Reimbursement not found");
    expect(mockTx.reimbursement.updateMany).not.toHaveBeenCalled();
  });
});