import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

vi.mock("../src/lib/prisma.js", () => ({
  prisma: {
    purchaseRequest: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      count: vi.fn(),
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
import { detectAnomalies } from "../src/services/anomalies.js";
import { createAndSubmitRequest } from "../src/services/lifecycle.js";
import requestRoutes from "../src/routes/requests.js";
import { signToken } from "../src/middleware/auth.js";
import { errorHandler } from "../src/middleware/error.js";

const app = express();
app.use(express.json());
app.use("/api/requests", requestRoutes);
app.use(errorHandler);

const requester = {
  id: "user-1",
  role: "REQUESTER" as const,
  name: "Rita Requester",
  email: "rita@x.dev",
};
const token = signToken(requester);

interface AnomalyMocks {
  deptAmounts?: number[];
  recentCount?: number;
  dupCandidates?: Array<{ id: string; title: string; amountInr: number; createdById: string }>;
}

function mockAnomalyQueries(opts: AnomalyMocks = {}): void {
  const findMany = vi.mocked(prisma.purchaseRequest.findMany) as unknown as {
    mockImplementation: (fn: (args?: unknown) => Promise<unknown>) => void;
  };
  findMany.mockImplementation(async (args?: unknown) => {
    const where = (args as { where?: Record<string, unknown> } | undefined)?.where ?? {};
    if (where.department !== undefined && where.amountInr !== undefined) {
      return (opts.deptAmounts ?? []).map((amountInr) => ({ amountInr }));
    }
    if (where.amountInr !== undefined) {
      return opts.dupCandidates ?? [];
    }
    return [];
  });
  vi.mocked(prisma.purchaseRequest.count).mockResolvedValue(opts.recentCount ?? 0);
}

const baseInput = {
  amountInr: 1000,
  department: "Engineering",
  type: "MATERIAL",
  requesterId: "user-1",
};

beforeEach(() => {
  vi.mocked(prisma.purchaseRequest.findMany).mockReset();
  vi.mocked(prisma.purchaseRequest.findUnique).mockReset();
  vi.mocked(prisma.purchaseRequest.count).mockReset();
});

describe("detectAnomalies amount.outlier", () => {
  it("flags amounts beyond mean + 2 stddev with at least 5 prior samples", async () => {
    mockAnomalyQueries({ deptAmounts: [100, 100, 120, 80, 100] });
    const warnings = await detectAnomalies({ ...baseInput, amountInr: 200 });
    expect(warnings).toEqual([
      expect.objectContaining({ code: "amount.outlier", severity: "warn" }),
    ]);
  });

  it("does not flag amounts within mean + 2 stddev", async () => {
    mockAnomalyQueries({ deptAmounts: [100, 100, 120, 80, 100] });
    const warnings = await detectAnomalies({ ...baseInput, amountInr: 110 });
    expect(warnings).toEqual([]);
  });

  it("skips the stddev rule with fewer than 5 prior samples", async () => {
    mockAnomalyQueries({ deptAmounts: [100, 100, 100] });
    const warnings = await detectAnomalies({ ...baseInput, amountInr: 150 });
    expect(warnings).toEqual([]);
  });

  it("flags amounts above 5x the department median", async () => {
    mockAnomalyQueries({ deptAmounts: [100, 100, 100, 100] });
    const warnings = await detectAnomalies({ ...baseInput, amountInr: 600 });
    expect(warnings).toEqual([
      expect.objectContaining({ code: "amount.outlier", severity: "warn" }),
    ]);
    expect(warnings[0].message).toContain("median");
  });

  it("queries only approved/pending department requests from the last 90 days", async () => {
    mockAnomalyQueries({ deptAmounts: [100] });
    await detectAnomalies(baseInput);
    expect(prisma.purchaseRequest.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          department: "Engineering",
          status: { in: ["APPROVED", "PENDING"] },
          amountInr: { not: null },
        }),
      })
    );
  });
});

describe("detectAnomalies velocity", () => {
  it("flags when the requester created 5 requests in the last 24 hours", async () => {
    mockAnomalyQueries({ recentCount: 5 });
    const warnings = await detectAnomalies(baseInput);
    expect(warnings).toEqual([
      expect.objectContaining({ code: "velocity", severity: "warn" }),
    ]);
    expect(prisma.purchaseRequest.count).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ createdById: "user-1" }),
      })
    );
  });

  it("does not flag below the velocity threshold", async () => {
    mockAnomalyQueries({ recentCount: 4 });
    const warnings = await detectAnomalies(baseInput);
    expect(warnings).toEqual([]);
  });

  it("excludes the given request id from the velocity count", async () => {
    mockAnomalyQueries({ recentCount: 5 });
    await detectAnomalies({ ...baseInput, excludeRequestId: "req-current" });
    expect(prisma.purchaseRequest.count).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: { not: "req-current" } }),
      })
    );
  });
});

describe("detectAnomalies high.value.single", () => {
  it("flags amounts above 500000 as info", async () => {
    mockAnomalyQueries();
    const warnings = await detectAnomalies({ ...baseInput, amountInr: 600000 });
    expect(warnings).toEqual([
      expect.objectContaining({ code: "high.value.single", severity: "info" }),
    ]);
  });

  it("does not flag at exactly 500000", async () => {
    mockAnomalyQueries();
    const warnings = await detectAnomalies({ ...baseInput, amountInr: 500000 });
    expect(warnings).toEqual([]);
  });
});

describe("detectAnomalies duplicate.pattern", () => {
  it("flags a similar title and amount from the last 30 days", async () => {
    mockAnomalyQueries({
      dupCandidates: [
        { id: "req-old", title: "Laptops", amountInr: 5000, createdById: "user-1" },
      ],
    });
    const warnings = await detectAnomalies({
      ...baseInput,
      amountInr: 5000,
      title: "Laptops",
    });
    expect(warnings).toEqual([
      expect.objectContaining({ code: "duplicate.pattern", severity: "warn" }),
    ]);
  });

  it("skips the duplicate check when no title is provided", async () => {
    mockAnomalyQueries();
    const warnings = await detectAnomalies(baseInput);
    expect(warnings).toEqual([]);
  });
});

describe("detectAnomalies graceful degradation", () => {
  it("returns [] when a query fails", async () => {
    vi.mocked(prisma.purchaseRequest.findMany).mockRejectedValue(new Error("db down"));
    vi.mocked(prisma.purchaseRequest.count).mockResolvedValue(0);
    const warnings = await detectAnomalies({ ...baseInput, amountInr: 600000 });
    expect(warnings).toEqual([]);
  });

  it("returns [] when the velocity count fails", async () => {
    mockAnomalyQueries();
    vi.mocked(prisma.purchaseRequest.count).mockRejectedValue(new Error("db down"));
    const warnings = await detectAnomalies(baseInput);
    expect(warnings).toEqual([]);
  });
});

const createInput = {
  type: "MATERIAL" as const,
  title: "Industrial printer",
  description: "Printer for the engineering floor",
  amount: 600000,
  currency: "INR",
  department: "Engineering",
};

function setupCreateMocks(): void {
  vi.mocked(prisma.budgetPolicy.findMany).mockResolvedValue([] as never);
  vi.mocked(prisma.approvalTemplate.findMany).mockResolvedValue([
    {
      id: "tpl-1",
      minAmountInr: null,
      maxAmountInr: null,
      steps: [{ approverId: "appr-1", stepOrder: 1 }],
    },
  ] as never);
  vi.mocked(prisma.purchaseRequest.create).mockResolvedValue({
    id: "req-new",
    title: createInput.title,
    type: "MATERIAL",
    amount: createInput.amount,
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

describe("create response includes anomalies", () => {
  beforeEach(() => {
    setupCreateMocks();
    mockAnomalyQueries({ recentCount: 0 });
  });

  it("returns anomaly warnings alongside the created request", async () => {
    const result = await createAndSubmitRequest(createInput, requester);
    expect(result.request.id).toBe("req-new");
    expect(result.anomalies).toEqual([
      expect.objectContaining({ code: "high.value.single", severity: "info" }),
    ]);
    expect(prisma.purchaseRequest.count).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: { not: "req-new" } }),
      })
    );
  });

  it("returns no anomalies for a routine request", async () => {
    vi.mocked(prisma.purchaseRequest.create).mockResolvedValue({
      id: "req-new",
      title: "Laptops",
      type: "MATERIAL",
      amount: 5000,
      currency: "INR",
      department: "Engineering",
      status: "PENDING",
      travelRequest: null,
    } as never);
    const result = await createAndSubmitRequest(
      { ...createInput, title: "Laptops", description: "Laptops for the team", amount: 5000 },
      requester
    );
    expect(result.anomalies).toEqual([]);
  });

  it("exposes anomalies in the POST /api/requests response", async () => {
    const res = await request(app)
      .post("/api/requests")
      .set("Authorization", `Bearer ${token}`)
      .send(createInput);
    expect(res.status).toBe(201);
    expect(res.body.anomalies).toEqual([
      expect.objectContaining({ code: "high.value.single", severity: "info" }),
    ]);
  });
});

describe("GET /api/requests/:id includes anomalies", () => {
  it("computes anomalies for the stored request", async () => {
    mockAnomalyQueries({ recentCount: 0 });
    vi.mocked(prisma.purchaseRequest.findUnique).mockResolvedValue({
      id: "req-1",
      title: "Industrial printer",
      description: "Printer for the engineering floor",
      type: "MATERIAL",
      amount: 600000,
      amountInr: 600000,
      currency: "INR",
      department: "Engineering",
      status: "PENDING",
      createdById: "user-1",
      createdBy: { id: "user-1", name: "Rita Requester", email: "rita@x.dev", department: "Engineering" },
      approvalSteps: [],
      travelRequest: null,
      receipts: [],
    } as never);

    const res = await request(app)
      .get("/api/requests/req-1")
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.anomalies).toEqual([
      expect.objectContaining({ code: "high.value.single", severity: "info" }),
    ]);
  });
});