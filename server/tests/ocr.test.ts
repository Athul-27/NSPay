import { describe, it, expect, beforeEach, vi } from "vitest";
import express from "express";
import request from "supertest";

const createWorkerMock = vi.fn();
const recognizeMock = vi.fn();
const terminateMock = vi.fn();

vi.mock("tesseract.js", () => ({
  createWorker: (...args: unknown[]) => createWorkerMock(...args),
}));

vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  return { ...actual, existsSync: vi.fn(() => true) };
});

vi.mock("../src/lib/prisma.js", () => ({
  prisma: {
    receipt: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
  },
}));

import receiptRoutes from "../src/routes/receipts.js";
import { prisma } from "../src/lib/prisma.js";
import { signToken } from "../src/middleware/auth.js";
import { errorHandler } from "../src/middleware/error.js";
import {
  parseAmount,
  parseDate,
  parseVendor,
  parseOcrText,
  runOcrOnReceipt,
} from "../src/services/ocr.js";

const app = express();
app.use(express.json());
app.use("/api/receipts", receiptRoutes);
app.use(errorHandler);

const ownerToken = signToken({
  id: "requester-1",
  role: "REQUESTER",
  name: "Rex",
  email: "rex@nspay.dev",
});
const outsiderToken = signToken({
  id: "requester-2",
  role: "REQUESTER",
  name: "Ora",
  email: "ora@nspay.dev",
});
const adminToken = signToken({
  id: "admin-1",
  role: "ADMIN",
  name: "Ada",
  email: "ada@nspay.dev",
});

const RECEIPT_TEXT = [
  "ACME STORES PVT LTD",
  "GSTIN 29ABCDE1234F1Z5",
  "Invoice Date: 12/01/2026",
  "Item Qty Price",
  "Widgets 2 500.00",
  "Subtotal 1000.00",
  "Grand Total: ₹1,20,000.00",
].join("\n");

function receiptRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "rec-1",
    filePath: "abc123.png",
    vendor: "Old Vendor",
    amount: "100.00",
    currency: "INR",
    date: new Date("2026-01-01T00:00:00.000Z"),
    ocrStatus: null,
    ocrData: null,
    request: { createdById: "requester-1", approvalSteps: [] },
    reimbursement: null,
    ...overrides,
  };
}

beforeEach(() => {
  vi.mocked(prisma.receipt.findUnique).mockReset();
  vi.mocked(prisma.receipt.update).mockReset();
  vi.mocked(prisma.receipt.update).mockResolvedValue({} as never);
  recognizeMock.mockReset();
  terminateMock.mockReset();
  createWorkerMock.mockReset();
  createWorkerMock.mockResolvedValue({ recognize: recognizeMock, terminate: terminateMock });
  recognizeMock.mockResolvedValue({ data: { text: RECEIPT_TEXT, confidence: 91.5 } });
});

describe("parseAmount", () => {
  it("parses Indian grouping with rupee symbol near a keyword", () => {
    expect(parseAmount("Grand Total: ₹1,20,000.00")).toEqual({ amount: 120000, currency: "INR" });
  });

  it("parses plain decimal amounts on keyword lines", () => {
    expect(parseAmount("Total 120000.00")).toEqual({ amount: 120000, currency: "INR" });
  });

  it("parses dollar amounts", () => {
    expect(parseAmount("Amount Due: $450.00")).toEqual({ amount: 450, currency: "USD" });
  });

  it("prefers the largest amount on keyword lines over subtotals", () => {
    const result = parseAmount("Subtotal 500.00\nGrand Total 1200.00");
    expect(result).toEqual({ amount: 1200, currency: "INR" });
  });

  it("falls back to symbol-marked amounts when no keywords match", () => {
    expect(parseAmount("Paid via UPI\n₹250 received")).toEqual({ amount: 250, currency: "INR" });
  });

  it("supports currency words before and after the number", () => {
    expect(parseAmount("INR 750.50")).toEqual({ amount: 750.5, currency: "INR" });
    expect(parseAmount("Total 750.50 INR")).toEqual({ amount: 750.5, currency: "INR" });
  });

  it("returns undefined when nothing money-like is present", () => {
    expect(parseAmount("Thank you for your business")).toBeUndefined();
  });

  it("invoice-number-line-must-not-win-over-total-line", () => {
    expect(parseAmount("Invoice No: INV-2026-04217\nTotal: INR 1234.50")).toEqual({
      amount: 1234.5,
      currency: "INR",
    });
  });

  it("excludes reference-number lines from amount candidacy", () => {
    expect(parseAmount("Invoice Number: 4217\nSubtotal: 500.00")).toEqual({
      amount: 500,
      currency: "INR",
    });
    expect(parseAmount("GST No: 29ABCDE1234F1Z5\nGrand Total: 900.00")).toEqual({
      amount: 900,
      currency: "INR",
    });
    expect(parseAmount("Bill No: 777\nReceipt No: 888\nTotal: 120.00")).toEqual({
      amount: 120,
      currency: "INR",
    });
    expect(parseAmount("Ref: INV-2026-04217")).toBeUndefined();
  });

  it("keyword-priority-order-total-subtotal-invoice", () => {
    expect(parseAmount("Invoice: 9000\nSubtotal: 5000\nTotal: 100")).toEqual({
      amount: 100,
      currency: "INR",
    });
    expect(parseAmount("Invoice: 9000\nSubtotal: 5000")).toEqual({
      amount: 5000,
      currency: "INR",
    });
    expect(parseAmount("Invoice: 9000")).toEqual({ amount: 9000, currency: "INR" });
  });
});

describe("parseDate", () => {
  it("parses dd/mm/yyyy", () => {
    expect(parseDate("Invoice Date: 12/01/2026")).toBe("2026-01-12T00:00:00.000Z");
  });

  it("parses dd-mm-yy", () => {
    expect(parseDate("05-03-24")).toBe("2024-03-05T00:00:00.000Z");
  });

  it("parses yyyy-mm-dd", () => {
    expect(parseDate("Issued on 2026-01-12")).toBe("2026-01-12T00:00:00.000Z");
  });

  it('parses "12 Jan 2026" style', () => {
    expect(parseDate("Date: 12 Jan 2026")).toBe("2026-01-12T00:00:00.000Z");
  });

  it("rejects impossible dates", () => {
    expect(parseDate("31/02/2026")).toBeUndefined();
  });

  it("returns undefined when no date is present", () => {
    expect(parseDate("ACME STORES")).toBeUndefined();
  });
});

describe("parseVendor", () => {
  it("takes the first meaningful line", () => {
    expect(parseVendor("ACME STORES PVT LTD\nInvoice #123\nTotal: ₹500")).toBe(
      "ACME STORES PVT LTD"
    );
  });

  it("skips lines that are only digits or symbols", () => {
    expect(parseVendor("1234567890\n12/01/2026\nAcme Traders")).toBe("Acme Traders");
  });

  it("caps the vendor at 80 characters", () => {
    const long = "A".repeat(120);
    expect(parseVendor(long)).toHaveLength(80);
  });
});

describe("parseOcrText", () => {
  it("extracts amount, currency, date, and vendor together", () => {
    expect(parseOcrText(RECEIPT_TEXT)).toEqual({
      amount: 120000,
      currency: "INR",
      date: "2026-01-12T00:00:00.000Z",
      vendor: "ACME STORES PVT LTD",
    });
  });
});

describe("runOcrOnReceipt", () => {
  it("creates one worker lazily and reuses it across calls", async () => {
    vi.mocked(prisma.receipt.findUnique).mockResolvedValue(receiptRow() as never);

    await runOcrOnReceipt("rec-1");
    await runOcrOnReceipt("rec-1");

    expect(createWorkerMock).toHaveBeenCalledTimes(1);
    expect(recognizeMock).toHaveBeenCalledTimes(2);
  });

  it("persists ocrStatus done with parsed result and engine metadata", async () => {
    vi.mocked(prisma.receipt.findUnique).mockResolvedValue(receiptRow() as never);

    await runOcrOnReceipt("rec-1");

    expect(recognizeMock).toHaveBeenCalledTimes(1);
    expect(prisma.receipt.update).toHaveBeenCalledTimes(1);
    const arg = vi.mocked(prisma.receipt.update).mock.calls[0][0] as unknown as {
      data: { ocrStatus: string; ocrData: Record<string, unknown> };
    };
    expect(arg.data.ocrStatus).toBe("done");
    expect(arg.data.ocrData.engine).toBe("tesseract.js");
    expect(arg.data.ocrData.confidence).toBe(91.5);
    expect(arg.data.ocrData.parsed).toEqual({
      amount: 120000,
      currency: "INR",
      date: "2026-01-12T00:00:00.000Z",
      vendor: "ACME STORES PVT LTD",
    });
    expect(String(arg.data.ocrData.rawText)).toContain("ACME STORES PVT LTD");
    expect(arg.data).not.toHaveProperty("amount");
    expect(arg.data).not.toHaveProperty("vendor");
    expect(arg.data).not.toHaveProperty("date");
  });

  it("truncates rawText to 4000 characters", async () => {
    vi.mocked(prisma.receipt.findUnique).mockResolvedValue(receiptRow() as never);
    recognizeMock.mockResolvedValue({ data: { text: "x".repeat(5000), confidence: 50 } });

    await runOcrOnReceipt("rec-1");

    const arg = vi.mocked(prisma.receipt.update).mock.calls[0][0] as unknown as {
      data: { ocrData: { rawText: string } };
    };
    expect(arg.data.ocrData.rawText).toHaveLength(4000);
  });

  it("marks ocrStatus failed when OCR throws and never rethrows", async () => {
    vi.mocked(prisma.receipt.findUnique).mockResolvedValue(receiptRow() as never);
    recognizeMock.mockRejectedValue(new Error("wasm exploded"));

    await expect(runOcrOnReceipt("rec-1")).resolves.toBeUndefined();

    const arg = vi.mocked(prisma.receipt.update).mock.calls[0][0] as unknown as {
      data: { ocrStatus: string; ocrData: { error: string } };
    };
    expect(arg.data.ocrStatus).toBe("failed");
    expect(arg.data.ocrData.error).toBe("wasm exploded");
  });

  it("marks ocrStatus failed when the file is missing on disk", async () => {
    const fs = await import("node:fs");
    vi.mocked(fs.existsSync).mockReturnValueOnce(false);
    vi.mocked(prisma.receipt.findUnique).mockResolvedValue(receiptRow() as never);

    await expect(runOcrOnReceipt("rec-1")).resolves.toBeUndefined();

    const arg = vi.mocked(prisma.receipt.update).mock.calls[0][0] as unknown as {
      data: { ocrStatus: string; ocrData: { error: string } };
    };
    expect(arg.data.ocrStatus).toBe("failed");
    expect(arg.data.ocrData.error).toBe("Receipt file not found");
  });
});

describe("POST /api/receipts/:id/ocr", () => {
  const doneRow = receiptRow({
    ocrStatus: "done",
    ocrData: {
      rawText: RECEIPT_TEXT,
      parsed: {
        amount: 120000,
        currency: "INR",
        date: "2026-01-12T00:00:00.000Z",
        vendor: "ACME STORES PVT LTD",
      },
      engine: "tesseract.js",
      confidence: 91.5,
    },
  });

  function mockOcrRoundTrip() {
    vi.mocked(prisma.receipt.findUnique)
      .mockResolvedValueOnce(receiptRow() as never)
      .mockResolvedValue(doneRow as never);
  }

  it("returns 200 with the OCR result for the owner", async () => {
    mockOcrRoundTrip();

    const res = await request(app)
      .post("/api/receipts/rec-1/ocr")
      .set("Authorization", `Bearer ${ownerToken}`);

    expect(res.status).toBe(200);
    expect(res.body.ocrStatus).toBe("done");
    expect(res.body.ocr.engine).toBe("tesseract.js");
    expect(res.body.ocr.parsed.amount).toBe(120000);
  });

  it("allows admins", async () => {
    mockOcrRoundTrip();

    const res = await request(app)
      .post("/api/receipts/rec-1/ocr")
      .set("Authorization", `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
  });

  it("returns 403 for unrelated users", async () => {
    vi.mocked(prisma.receipt.findUnique).mockResolvedValue(receiptRow() as never);

    const res = await request(app)
      .post("/api/receipts/rec-1/ocr")
      .set("Authorization", `Bearer ${outsiderToken}`);

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("Access denied");
    expect(prisma.receipt.update).not.toHaveBeenCalled();
  });

  it("returns 404 for a missing receipt", async () => {
    vi.mocked(prisma.receipt.findUnique).mockResolvedValue(null as never);

    const res = await request(app)
      .post("/api/receipts/nope/ocr")
      .set("Authorization", `Bearer ${ownerToken}`);

    expect(res.status).toBe(404);
  });

  it("returns 401 without a token", async () => {
    const res = await request(app).post("/api/receipts/rec-1/ocr");
    expect(res.status).toBe(401);
  });
});

describe("GET /api/receipts/:id/ocr", () => {
  it("returns the current ocrStatus and ocrData", async () => {
    vi.mocked(prisma.receipt.findUnique).mockResolvedValue(
      receiptRow({ ocrStatus: "done", ocrData: { engine: "tesseract.js", parsed: {} } }) as never
    );

    const res = await request(app)
      .get("/api/receipts/rec-1/ocr")
      .set("Authorization", `Bearer ${ownerToken}`);

    expect(res.status).toBe(200);
    expect(res.body.ocrStatus).toBe("done");
    expect(res.body.ocr.engine).toBe("tesseract.js");
  });

  it("returns 404 for a missing receipt", async () => {
    vi.mocked(prisma.receipt.findUnique).mockResolvedValue(null as never);

    const res = await request(app)
      .get("/api/receipts/nope/ocr")
      .set("Authorization", `Bearer ${ownerToken}`);

    expect(res.status).toBe(404);
  });

  it("returns 403 for unrelated users", async () => {
    vi.mocked(prisma.receipt.findUnique).mockResolvedValue(receiptRow() as never);

    const res = await request(app)
      .get("/api/receipts/rec-1/ocr")
      .set("Authorization", `Bearer ${outsiderToken}`);

    expect(res.status).toBe(403);
  });
});

describe("POST /api/receipts/:id/ocr/apply", () => {
  it("copies parsed fields onto the receipt", async () => {
    vi.mocked(prisma.receipt.findUnique).mockResolvedValue(
      receiptRow({
        ocrStatus: "done",
        ocrData: {
          parsed: {
            amount: 120000,
            currency: "INR",
            date: "2026-01-12T00:00:00.000Z",
            vendor: "ACME STORES PVT LTD",
          },
        },
      }) as never
    );

    const res = await request(app)
      .post("/api/receipts/rec-1/ocr/apply")
      .set("Authorization", `Bearer ${ownerToken}`);

    expect(res.status).toBe(200);
    expect(prisma.receipt.update).toHaveBeenCalledTimes(1);
    const arg = vi.mocked(prisma.receipt.update).mock.calls[0][0] as unknown as {
      where: { id: string };
      data: Record<string, unknown>;
    };
    expect(arg.where.id).toBe("rec-1");
    expect(arg.data.amount).toBe(120000);
    expect(arg.data.currency).toBe("INR");
    expect(arg.data.vendor).toBe("ACME STORES PVT LTD");
    expect(arg.data.date).toEqual(new Date("2026-01-12T00:00:00.000Z"));
  });

  it("allows admins", async () => {
    vi.mocked(prisma.receipt.findUnique).mockResolvedValue(
      receiptRow({ ocrStatus: "done", ocrData: { parsed: { amount: 50 } } }) as never
    );

    const res = await request(app)
      .post("/api/receipts/rec-1/ocr/apply")
      .set("Authorization", `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(prisma.receipt.update).toHaveBeenCalledTimes(1);
  });

  it("returns 403 for unrelated users", async () => {
    vi.mocked(prisma.receipt.findUnique).mockResolvedValue(
      receiptRow({ ocrStatus: "done", ocrData: { parsed: { amount: 50 } } }) as never
    );

    const res = await request(app)
      .post("/api/receipts/rec-1/ocr/apply")
      .set("Authorization", `Bearer ${outsiderToken}`);

    expect(res.status).toBe(403);
    expect(prisma.receipt.update).not.toHaveBeenCalled();
  });

  it("returns 400 when there is no parsed data", async () => {
    vi.mocked(prisma.receipt.findUnique).mockResolvedValue(
      receiptRow({ ocrStatus: "done", ocrData: { parsed: {} } }) as never
    );

    const res = await request(app)
      .post("/api/receipts/rec-1/ocr/apply")
      .set("Authorization", `Bearer ${ownerToken}`);

    expect(res.status).toBe(400);
    expect(prisma.receipt.update).not.toHaveBeenCalled();
  });

  it("returns 400 when OCR has not run", async () => {
    vi.mocked(prisma.receipt.findUnique).mockResolvedValue(receiptRow() as never);

    const res = await request(app)
      .post("/api/receipts/rec-1/ocr/apply")
      .set("Authorization", `Bearer ${ownerToken}`);

    expect(res.status).toBe(400);
  });
});