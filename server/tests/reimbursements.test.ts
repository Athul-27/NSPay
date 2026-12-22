import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import path from "node:path";
import { mkdir, readdir, rm } from "node:fs/promises";
import express from "express";
import request from "supertest";

const { mockTx, uploadDir } = vi.hoisted(() => ({
  mockTx: {
    reimbursement: {
      updateMany: vi.fn(),
      findUniqueOrThrow: vi.fn(),
    },
  },
  uploadDir: `${process.env.TEMP ?? process.env.TMPDIR ?? "/tmp"}/nspay-reimbursements-test-uploads`,
}));

vi.mock("../src/lib/paths.js", () => ({ UPLOADS_DIR: uploadDir }));

vi.mock("../src/lib/prisma.js", () => ({
  prisma: {
    reimbursement: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
    },
    travelRequest: { findUnique: vi.fn() },
    receipt: { findMany: vi.fn() },
    auditLog: { create: vi.fn() },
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
    expect(prisma.reimbursement.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "missing" } })
    );
    expect(mockTx.reimbursement.updateMany).not.toHaveBeenCalled();
  });
});

const PNG_BYTES = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");

const RECEIPT_ENTRY = {
  vendor: "ACME STORES",
  amount: 1234.5,
  currency: "INR",
  date: "2026-12-01",
  category: "FOOD",
};

describe("POST /api/reimbursements", () => {
  beforeAll(async () => {
    await mkdir(uploadDir, { recursive: true });
  });

  afterAll(async () => {
    await rm(uploadDir, { recursive: true, force: true });
  });

  beforeEach(async () => {
    for (const name of await readdir(uploadDir)) {
      await rm(path.join(uploadDir, name), { force: true });
    }
    vi.mocked(prisma.travelRequest.findUnique).mockResolvedValue({
      id: "travel-1",
      request: { id: "tr-1", title: "Kyoto offsite", status: "APPROVED", createdById: "req-1" },
    } as never);
    vi.mocked(prisma.receipt.findMany).mockResolvedValue([]);
    vi.mocked(prisma.user.findMany).mockResolvedValue([]);
    vi.mocked(prisma.rate.findMany).mockResolvedValue([]);
    vi.mocked(prisma.auditLog.create).mockResolvedValue({} as never);
    vi.mocked(prisma.reimbursement.create).mockResolvedValue(
      reimbursementRow({
        amount: 25000,
        receipts: [
          {
            id: "rc-1",
            reimbursementId: "reimb-1",
            requestId: null,
            filePath: "receipt.png",
            vendor: "ACME STORES",
            amount: 1234.5,
            currency: "INR",
            date: new Date("2026-12-01T00:00:00.000Z"),
            category: "FOOD",
            ocrStatus: null,
            ocrData: null,
          },
        ],
      }) as never
    );
  });

  function submitForm(amount: string, receipts: unknown[] = [RECEIPT_ENTRY]) {
    return request(app)
      .post("/api/reimbursements")
      .set("Authorization", `Bearer ${adminToken}`)
      .field("travelRequestId", "travel-1")
      .field("amount", amount)
      .field("currency", "INR")
      .field("receipts", JSON.stringify(receipts))
      .attach("files", PNG_BYTES, { filename: "receipt.png", contentType: "image/png" });
  }

  it("creates a reimbursement when amount arrives as a multipart string", async () => {
    const res = await submitForm("25000");

    expect(res.status).toBe(201);
    expect(prisma.reimbursement.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          travelRequestId: "travel-1",
          amount: 25000,
          currency: "INR",
          amountInr: 25000,
          receipts: expect.objectContaining({
            create: [expect.objectContaining({ vendor: "ACME STORES", amount: 1234.5 })],
          }),
        }),
      })
    );
    expect(await readdir(uploadDir)).toHaveLength(1);
  });

  it("coerces string receipt amounts inside the receipts JSON", async () => {
    const res = await submitForm("25000", [{ ...RECEIPT_ENTRY, amount: "1234.50" }]);

    expect(res.status).toBe(201);
    expect(prisma.reimbursement.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          receipts: expect.objectContaining({
            create: [expect.objectContaining({ amount: 1234.5 })],
          }),
        }),
      })
    );
  });

  it("returns 422 for a non-numeric amount and unlinks the uploaded file", async () => {
    const res = await submitForm("not-a-number");

    expect(res.status).toBe(422);
    expect(prisma.reimbursement.create).not.toHaveBeenCalled();
    expect(await readdir(uploadDir)).toHaveLength(0);
  });
});