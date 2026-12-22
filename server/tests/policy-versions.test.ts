import { describe, it, expect, beforeEach, vi } from "vitest";
import express from "express";
import request from "supertest";

vi.mock("../src/lib/prisma.js", () => ({
  prisma: {
    user: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    approvalTemplate: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    budgetPolicy: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      delete: vi.fn(),
    },
    projectBudget: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    rate: {
      findMany: vi.fn(),
      upsert: vi.fn(),
    },
    auditLog: {
      create: vi.fn(),
    },
    policyVersion: {
      create: vi.fn(),
      findMany: vi.fn(),
    },
  },
}));

import adminRoutes from "../src/routes/admin.js";
import { prisma } from "../src/lib/prisma.js";
import { signToken } from "../src/middleware/auth.js";
import { errorHandler } from "../src/middleware/error.js";
import {
  recordPolicyVersion,
  snapshotBudgetPolicy,
  snapshotTemplate,
} from "../src/services/policyVersions.js";

const app = express();
app.use(express.json());
app.use("/api/admin", adminRoutes);
app.use(errorHandler);

const adminToken = signToken({ id: "admin-1", role: "ADMIN", name: "Ada", email: "ada@nspay.dev" });
const approverToken = signToken({
  id: "approver-1",
  role: "APPROVER",
  name: "Ann",
  email: "ann@nspay.dev",
});

function fakeDecimal(value: string) {
  return { toString: () => value, toNumber: () => Number(value) };
}

beforeEach(() => {
  vi.mocked(prisma.user.findMany).mockReset();
  vi.mocked(prisma.user.findUnique).mockReset();
  vi.mocked(prisma.user.update).mockReset();
  vi.mocked(prisma.approvalTemplate.findMany).mockReset();
  vi.mocked(prisma.approvalTemplate.findUnique).mockReset();
  vi.mocked(prisma.approvalTemplate.create).mockReset();
  vi.mocked(prisma.approvalTemplate.update).mockReset();
  vi.mocked(prisma.budgetPolicy.findMany).mockReset();
  vi.mocked(prisma.budgetPolicy.findUnique).mockReset();
  vi.mocked(prisma.budgetPolicy.create).mockReset();
  vi.mocked(prisma.budgetPolicy.delete).mockReset();
  vi.mocked(prisma.projectBudget.findMany).mockReset();
  vi.mocked(prisma.projectBudget.findUnique).mockReset();
  vi.mocked(prisma.projectBudget.create).mockReset();
  vi.mocked(prisma.projectBudget.update).mockReset();
  vi.mocked(prisma.projectBudget.delete).mockReset();
  vi.mocked(prisma.rate.findMany).mockReset();
  vi.mocked(prisma.rate.upsert).mockReset();
  vi.mocked(prisma.auditLog.create).mockReset();
  vi.mocked(prisma.policyVersion.create).mockReset();
  vi.mocked(prisma.policyVersion.findMany).mockReset();
  vi.mocked(prisma.auditLog.create).mockResolvedValue({} as never);
  vi.mocked(prisma.policyVersion.create).mockResolvedValue({} as never);
  vi.mocked(prisma.approvalTemplate.findMany).mockResolvedValue([] as never);
});

describe("recordPolicyVersion", () => {
  it("inserts a version with entity, snapshot and changedById", async () => {
    await recordPolicyVersion("ApprovalTemplate", "tpl-1", { id: "tpl-1", name: "Standard" }, "admin-1");

    expect(prisma.policyVersion.create).toHaveBeenCalledTimes(1);
    expect(prisma.policyVersion.create).toHaveBeenCalledWith({
      data: {
        entityType: "ApprovalTemplate",
        entityId: "tpl-1",
        snapshot: { id: "tpl-1", name: "Standard" },
        changedById: "admin-1",
      },
    });
  });

  it("records a null changedById", async () => {
    await recordPolicyVersion("BudgetPolicy", "pol-1", { id: "pol-1" }, null);

    expect(prisma.policyVersion.create).toHaveBeenCalledWith({
      data: { entityType: "BudgetPolicy", entityId: "pol-1", snapshot: { id: "pol-1" }, changedById: null },
    });
  });

  it("swallows rejected inserts instead of throwing", async () => {
    vi.mocked(prisma.policyVersion.create).mockRejectedValue(new Error("table missing"));

    await expect(
      recordPolicyVersion("ApprovalTemplate", "tpl-1", { id: "tpl-1" }, "admin-1")
    ).resolves.toBeUndefined();
  });

  it("swallows synchronous insert errors instead of throwing", async () => {
    vi.mocked(prisma.policyVersion.create).mockImplementation(() => {
      throw new Error("boom");
    });

    await expect(
      recordPolicyVersion("BudgetPolicy", "pol-1", { id: "pol-1" }, null)
    ).resolves.toBeUndefined();
  });
});

describe("snapshotTemplate", () => {
  it("converts Decimal bounds to numbers and orders steps", () => {
    const snapshot = snapshotTemplate({
      id: "tpl-1",
      name: "Standard",
      requestType: "MATERIAL",
      isActive: true,
      quorum: 1,
      minAmountInr: fakeDecimal("1000.00"),
      maxAmountInr: fakeDecimal("50000.00"),
      createdAt: new Date("2026-12-21T10:00:00.000Z"),
      steps: [
        {
          id: "step-2",
          templateId: "tpl-1",
          approverId: "approver-2",
          stepOrder: 2,
          approver: { id: "approver-2", name: "Ann", email: "ann@nspay.dev" },
        },
        {
          id: "step-1",
          templateId: "tpl-1",
          approverId: "approver-1",
          stepOrder: 1,
          approver: { id: "approver-1", name: "Ada", email: "ada@nspay.dev" },
        },
      ],
    });

    expect(snapshot.minAmountInr).toBe(1000);
    expect(snapshot.maxAmountInr).toBe(50000);
    expect(snapshot.createdAt).toBe("2026-12-21T10:00:00.000Z");
    expect(snapshot.steps).toEqual([
      {
        id: "step-1",
        templateId: "tpl-1",
        approverId: "approver-1",
        stepOrder: 1,
        approver: { id: "approver-1", name: "Ada", email: "ada@nspay.dev" },
      },
      {
        id: "step-2",
        templateId: "tpl-1",
        approverId: "approver-2",
        stepOrder: 2,
        approver: { id: "approver-2", name: "Ann", email: "ann@nspay.dev" },
      },
    ]);
  });

  it("keeps null bounds and defaults to an empty steps array", () => {
    const snapshot = snapshotTemplate({
      id: "tpl-2",
      name: "Unbounded",
      requestType: "MISC",
      isActive: false,
      quorum: 1,
      minAmountInr: null,
      maxAmountInr: null,
    });

    expect(snapshot.minAmountInr).toBeNull();
    expect(snapshot.maxAmountInr).toBeNull();
    expect(snapshot.steps).toEqual([]);
  });

  it("converts string and plain numbers for bounds", () => {
    const snapshot = snapshotTemplate({
      id: "tpl-3",
      name: "Mixed",
      requestType: "SERVICE",
      isActive: true,
      quorum: 2,
      minAmountInr: "250.50",
      maxAmountInr: 9000,
      steps: [{ approverId: "approver-1", stepOrder: 1 }],
    });

    expect(snapshot.minAmountInr).toBe(250.5);
    expect(snapshot.maxAmountInr).toBe(9000);
    expect(snapshot.steps).toEqual([{ approverId: "approver-1", stepOrder: 1 }]);
  });
});

describe("snapshotBudgetPolicy", () => {
  it("converts the monthly limit Decimal to a number", () => {
    const snapshot = snapshotBudgetPolicy({
      id: "pol-1",
      department: "Engineering",
      category: "MATERIAL",
      monthlyLimitInr: fakeDecimal("25000.00"),
      isActive: true,
    });

    expect(snapshot).toEqual({
      id: "pol-1",
      department: "Engineering",
      category: "MATERIAL",
      monthlyLimitInr: 25000,
      isActive: true,
    });
  });

  it("converts a toString-only Decimal and preserves a null category", () => {
    const snapshot = snapshotBudgetPolicy({
      id: "pol-2",
      department: "Operations",
      category: null,
      monthlyLimitInr: { toString: () => "12345.67" },
      isActive: false,
    });

    expect(snapshot.monthlyLimitInr).toBe(12345.67);
    expect(snapshot.category).toBeNull();
  });
});

describe("GET /api/admin/policy-versions", () => {
  function versionRow(overrides: Record<string, unknown> = {}) {
    return {
      id: "ver-1",
      entityType: "ApprovalTemplate",
      entityId: "tpl-1",
      snapshot: { id: "tpl-1", name: "Standard", minAmountInr: 1000 },
      changedAt: new Date("2026-12-21T10:00:00.000Z"),
      changedBy: { id: "admin-1", name: "Ada", email: "ada@nspay.dev" },
      ...overrides,
    };
  }

  it("returns versions newest first with changedBy details", async () => {
    vi.mocked(prisma.policyVersion.findMany).mockResolvedValue([
      versionRow({
        id: "ver-2",
        changedAt: new Date("2026-12-21T11:00:00.000Z"),
        snapshot: { id: "tpl-1", name: "Standard v2", minAmountInr: 2000 },
      }),
      versionRow({ id: "ver-1", changedBy: null }),
    ] as never);

    const res = await request(app)
      .get("/api/admin/policy-versions?entityType=ApprovalTemplate&entityId=tpl-1")
      .set("Authorization", `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(prisma.policyVersion.findMany).toHaveBeenCalledWith({
      where: { entityType: "ApprovalTemplate", entityId: "tpl-1" },
      include: { changedBy: { select: { id: true, name: true, email: true } } },
      orderBy: { changedAt: "desc" },
    });
    expect(res.body.versions).toHaveLength(2);
    expect(res.body.versions[0].id).toBe("ver-2");
    expect(res.body.versions[0].changedAt).toBe("2026-12-21T11:00:00.000Z");
    expect(res.body.versions[0].changedBy).toEqual({
      id: "admin-1",
      name: "Ada",
      email: "ada@nspay.dev",
    });
    expect(res.body.versions[1].id).toBe("ver-1");
    expect(res.body.versions[1].changedBy).toBeNull();
  });

  it("accepts BudgetPolicy as entityType", async () => {
    vi.mocked(prisma.policyVersion.findMany).mockResolvedValue([] as never);

    const res = await request(app)
      .get("/api/admin/policy-versions?entityType=BudgetPolicy&entityId=pol-1")
      .set("Authorization", `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.versions).toEqual([]);
  });

  it("returns 400 when entityType is missing", async () => {
    const res = await request(app)
      .get("/api/admin/policy-versions?entityId=tpl-1")
      .set("Authorization", `Bearer ${adminToken}`);

    expect(res.status).toBe(400);
    expect(prisma.policyVersion.findMany).not.toHaveBeenCalled();
  });

  it("returns 400 when entityId is missing", async () => {
    const res = await request(app)
      .get("/api/admin/policy-versions?entityType=ApprovalTemplate")
      .set("Authorization", `Bearer ${adminToken}`);

    expect(res.status).toBe(400);
    expect(prisma.policyVersion.findMany).not.toHaveBeenCalled();
  });

  it("returns 400 for an invalid entityType", async () => {
    const res = await request(app)
      .get("/api/admin/policy-versions?entityType=ProjectBudget&entityId=proj-1")
      .set("Authorization", `Bearer ${adminToken}`);

    expect(res.status).toBe(400);
    expect(prisma.policyVersion.findMany).not.toHaveBeenCalled();
  });

  it("returns 403 for a non-admin caller", async () => {
    const res = await request(app)
      .get("/api/admin/policy-versions?entityType=ApprovalTemplate&entityId=tpl-1")
      .set("Authorization", `Bearer ${approverToken}`);

    expect(res.status).toBe(403);
    expect(prisma.policyVersion.findMany).not.toHaveBeenCalled();
  });

  it("returns 401 without a token", async () => {
    const res = await request(app).get(
      "/api/admin/policy-versions?entityType=ApprovalTemplate&entityId=tpl-1"
    );

    expect(res.status).toBe(401);
    expect(prisma.policyVersion.findMany).not.toHaveBeenCalled();
  });
});

describe("policy versioning on admin writes", () => {
  it("records a version when a template is created", async () => {
    vi.mocked(prisma.approvalTemplate.create).mockResolvedValue({
      id: "tpl-1",
      name: "Standard",
      requestType: "MATERIAL",
      isActive: true,
      quorum: 1,
      minAmountInr: fakeDecimal("1000.00"),
      maxAmountInr: null,
      createdAt: new Date("2026-12-21T10:00:00.000Z"),
      steps: [
        {
          id: "step-2",
          templateId: "tpl-1",
          approverId: "approver-2",
          stepOrder: 2,
          approver: { id: "approver-2", name: "Ann" },
        },
        {
          id: "step-1",
          templateId: "tpl-1",
          approverId: "approver-1",
          stepOrder: 1,
          approver: { id: "approver-1", name: "Ada" },
        },
      ],
    } as never);

    const res = await request(app)
      .post("/api/admin/templates")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ name: "Standard", requestType: "MATERIAL", approverIds: ["approver-1", "approver-2"], minAmountInr: 1000 });

    expect(res.status).toBe(201);
    expect(prisma.policyVersion.create).toHaveBeenCalledTimes(1);
    expect(prisma.policyVersion.create).toHaveBeenCalledWith({
      data: {
        entityType: "ApprovalTemplate",
        entityId: "tpl-1",
        snapshot: expect.objectContaining({
          id: "tpl-1",
          minAmountInr: 1000,
          maxAmountInr: null,
          steps: [
            { id: "step-1", templateId: "tpl-1", approverId: "approver-1", stepOrder: 1, approver: { id: "approver-1", name: "Ada" } },
            { id: "step-2", templateId: "tpl-1", approverId: "approver-2", stepOrder: 2, approver: { id: "approver-2", name: "Ann" } },
          ],
        }),
        changedById: "admin-1",
      },
    });
  });

  it("records a version when a template activation is toggled", async () => {
    vi.mocked(prisma.approvalTemplate.findUnique).mockResolvedValue({
      id: "tpl-1",
      name: "Standard",
      requestType: "MATERIAL",
      isActive: true,
    } as never);
    vi.mocked(prisma.approvalTemplate.update).mockResolvedValue({
      id: "tpl-1",
      name: "Standard",
      requestType: "MATERIAL",
      isActive: false,
      quorum: 1,
      minAmountInr: fakeDecimal("500.00"),
      maxAmountInr: null,
      createdAt: new Date("2026-12-21T10:00:00.000Z"),
      steps: [{ id: "step-1", templateId: "tpl-1", approverId: "approver-1", stepOrder: 1 }],
    } as never);

    const res = await request(app)
      .patch("/api/admin/templates/tpl-1")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ isActive: false });

    expect(res.status).toBe(200);
    expect(prisma.policyVersion.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        entityType: "ApprovalTemplate",
        entityId: "tpl-1",
        changedById: "admin-1",
        snapshot: expect.objectContaining({ isActive: false, minAmountInr: 500 }),
      }),
    });
  });

  it("records a version when a budget policy is created", async () => {
    vi.mocked(prisma.budgetPolicy.create).mockResolvedValue({
      id: "pol-1",
      department: "Engineering",
      category: "MATERIAL",
      monthlyLimitInr: fakeDecimal("25000.00"),
      isActive: true,
    } as never);

    const res = await request(app)
      .post("/api/admin/policies")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ department: "Engineering", category: "MATERIAL", monthlyLimitInr: 25000 });

    expect(res.status).toBe(201);
    expect(prisma.policyVersion.create).toHaveBeenCalledWith({
      data: {
        entityType: "BudgetPolicy",
        entityId: "pol-1",
        snapshot: {
          id: "pol-1",
          department: "Engineering",
          category: "MATERIAL",
          monthlyLimitInr: 25000,
          isActive: true,
        },
        changedById: "admin-1",
      },
    });
  });
});
