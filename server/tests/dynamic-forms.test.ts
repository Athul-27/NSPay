import { describe, it, expect, beforeEach, vi } from "vitest";
import express from "express";
import request from "supertest";
import ExcelJS from "exceljs";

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
    approvalTemplate: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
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
    budgetPolicy: { findMany: vi.fn() },
    projectBudget: { findUnique: vi.fn() },
    rate: { findMany: vi.fn() },
    notification: { create: vi.fn(), findMany: vi.fn() },
    auditLog: { create: vi.fn() },
    policyVersion: { create: vi.fn() },
    $transaction: vi.fn(),
  },
}));

import adminRoutes from "../src/routes/admin.js";
import approvalRoutes from "../src/routes/approvals.js";
import requestRoutes from "../src/routes/requests.js";
import { prisma } from "../src/lib/prisma.js";
import { signToken, type AuthUser } from "../src/middleware/auth.js";
import { errorHandler } from "../src/middleware/error.js";
import { transitionRequestStatus } from "../src/services/lifecycle.js";
import { buildXlsx, buildPdf } from "../src/services/export.js";
import {
  parseFormFields,
  formFieldColumns,
  validateFormResponses,
} from "../src/lib/dynamicForms.js";

const app = express();
app.use(express.json());
app.use("/api/admin", adminRoutes);
app.use("/api/approvals", approvalRoutes);
app.use("/api/requests", requestRoutes);
app.use(errorHandler);

const adminToken = signToken({ id: "admin-1", role: "ADMIN", name: "Ada", email: "ada@x.dev" });
const requesterToken = signToken({ id: "user-1", role: "REQUESTER", name: "Rex", email: "rex@x.dev" });
const approverToken = signToken({ id: "appr-1", role: "APPROVER", name: "Ann", email: "ann@x.dev" });

const requesterUser: AuthUser = { id: "user-1", role: "REQUESTER", name: "Rex", email: "rex@x.dev" };

const FORM_FIELDS = [
  { key: "asset_tag", label: "Asset tag", type: "text", required: true },
  { key: "quantity", label: "Quantity", type: "number", required: true },
  {
    key: "delivery",
    label: "Delivery mode",
    type: "select",
    required: true,
    options: ["Courier", "Pickup"],
  },
  { key: "needed_by", label: "Needed by", type: "date", required: false },
];

const VALID_RESPONSES = {
  asset_tag: "LP-001",
  quantity: 3,
  delivery: "Courier",
  needed_by: "2026-12-31",
};

const TEMPLATE_ROW = {
  id: "tpl-1",
  minAmountInr: null,
  maxAmountInr: null,
  formFields: FORM_FIELDS,
  steps: [{ approverId: "appr-1", stepOrder: 1 }],
};

const baseBody = {
  type: "MATERIAL",
  title: "Laptops",
  description: "Need laptops for the team",
  amount: 5000,
  currency: "INR",
  department: "Engineering",
};

const FAR_FUTURE = new Date("2027-06-01T00:00:00.000Z");

function createdRequestData(): Record<string, unknown> {
  const call = vi.mocked(prisma.purchaseRequest.create).mock.calls[0];
  return ((call?.[0] as { data?: Record<string, unknown> })?.data) ?? {};
}

function createdTemplateData(): Record<string, unknown> {
  const call = vi.mocked(prisma.approvalTemplate.create).mock.calls[0];
  return ((call?.[0] as { data?: Record<string, unknown> })?.data) ?? {};
}

function echoCreate(): void {
  const createMock = vi.mocked(prisma.purchaseRequest.create) as unknown as {
    mockImplementation: (fn: (args: unknown) => Promise<unknown>) => void;
  };
  createMock.mockImplementation(async (args) => {
    const data = ((args as { data?: Record<string, unknown> })?.data) ?? {};
    return {
      id: "req-9",
      title: "Laptops",
      type: "MATERIAL",
      amount: 5000,
      currency: "INR",
      department: "Engineering",
      status: data.status ?? "PENDING",
      createdById: "user-1",
      travelRequest: null,
      formResponses: data.formResponses ?? null,
    };
  });
}

function draftRow(formResponses: unknown) {
  return {
    id: "req-1",
    title: "Laptops",
    description: "Need laptops for the team",
    type: "MATERIAL",
    amount: 5000,
    currency: "INR",
    department: "Engineering",
    status: "DRAFT",
    createdById: "user-1",
    projectId: null,
    formResponses,
    approvalSteps: [],
    travelRequest: null,
  };
}

function pendingStepRow() {
  return {
    id: "req-1",
    title: "Laptops",
    status: "PENDING",
    createdById: "user-1",
    createdBy: { id: "user-1", name: "Rex", email: "rex@x.dev", department: "Engineering" },
    updatedAt: new Date("2026-12-21T09:00:00.000Z"),
    formResponses: VALID_RESPONSES,
    approvalSteps: [
      {
        id: "step-1",
        requestId: "req-1",
        templateId: "tpl-1",
        approverId: "appr-1",
        stepOrder: 1,
        status: "PENDING",
        comment: null,
        dueAt: FAR_FUTURE,
        decidedAt: null,
        approver: { id: "appr-1", name: "Ann" },
        template: { id: "tpl-1", name: "Standard", quorum: 1, formFields: FORM_FIELDS },
        decisions: [],
      },
    ],
  };
}

beforeEach(() => {
  vi.mocked(prisma.purchaseRequest.findMany).mockReset();
  vi.mocked(prisma.purchaseRequest.findUnique).mockReset();
  vi.mocked(prisma.purchaseRequest.create).mockReset();
  vi.mocked(prisma.purchaseRequest.update).mockReset();
  vi.mocked(prisma.purchaseRequest.updateMany).mockReset();
  vi.mocked(prisma.approvalStep.findMany).mockReset();
  vi.mocked(prisma.approvalStep.createMany).mockReset();
  vi.mocked(prisma.approvalStep.updateMany).mockReset();
  vi.mocked(prisma.approvalStep.update).mockReset();
  vi.mocked(prisma.approvalStep.deleteMany).mockReset();
  vi.mocked(prisma.approvalTemplate.findMany).mockReset();
  vi.mocked(prisma.approvalTemplate.findUnique).mockReset();
  vi.mocked(prisma.approvalTemplate.create).mockReset();
  vi.mocked(prisma.approvalTemplate.update).mockReset();
  vi.mocked(prisma.stepDecision.findFirst).mockReset();
  vi.mocked(prisma.stepDecision.create).mockReset();
  vi.mocked(prisma.stepDecision.findMany).mockReset();
  vi.mocked(prisma.user.findMany).mockReset();
  vi.mocked(prisma.user.findFirst).mockReset();
  vi.mocked(prisma.budgetPolicy.findMany).mockReset();
  vi.mocked(prisma.projectBudget.findUnique).mockReset();
  vi.mocked(prisma.rate.findMany).mockReset();
  vi.mocked(prisma.notification.create).mockReset();
  vi.mocked(prisma.notification.findMany).mockReset();
  vi.mocked(prisma.auditLog.create).mockReset();
  vi.mocked(prisma.policyVersion.create).mockReset();
  vi.mocked(prisma.$transaction).mockReset();

  vi.mocked(prisma.budgetPolicy.findMany).mockResolvedValue([
    { department: "Engineering", category: null, monthlyLimitInr: 1000000 },
  ] as never);
  vi.mocked(prisma.purchaseRequest.findMany).mockResolvedValue([] as never);
  vi.mocked(prisma.projectBudget.findUnique).mockResolvedValue(null as never);
  vi.mocked(prisma.approvalTemplate.findMany).mockResolvedValue([TEMPLATE_ROW] as never);
  vi.mocked(prisma.approvalTemplate.findUnique).mockResolvedValue(null as never);
  vi.mocked(prisma.rate.findMany).mockResolvedValue([] as never);
  vi.mocked(prisma.user.findFirst).mockResolvedValue({ id: "admin-1" } as never);
  echoCreate();
  vi.mocked(prisma.purchaseRequest.update).mockResolvedValue({ id: "req-1", status: "PENDING" } as never);
  vi.mocked(prisma.approvalTemplate.create).mockResolvedValue({
    id: "tpl-1",
    name: "Form chain",
    requestType: "MATERIAL",
    isActive: true,
    quorum: 1,
    minAmountInr: null,
    maxAmountInr: null,
    formFields: FORM_FIELDS,
    createdAt: new Date("2026-12-21T10:00:00.000Z"),
    steps: [],
  } as never);
  vi.mocked(prisma.approvalTemplate.update).mockResolvedValue({
    id: "tpl-1",
    name: "Form chain",
    requestType: "MATERIAL",
    isActive: true,
    quorum: 1,
    minAmountInr: null,
    maxAmountInr: null,
    formFields: FORM_FIELDS,
    createdAt: new Date("2026-12-21T10:00:00.000Z"),
    steps: [],
  } as never);
  vi.mocked(prisma.notification.create).mockResolvedValue({} as never);
  vi.mocked(prisma.auditLog.create).mockResolvedValue({} as never);
  vi.mocked(prisma.policyVersion.create).mockResolvedValue({} as never);
});

describe("admin template formFields", () => {
  it("rejects an invalid field key on create", async () => {
    const res = await request(app)
      .post("/api/admin/templates")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        name: "Form chain",
        requestType: "MATERIAL",
        approverIds: ["appr-1"],
        formFields: [{ key: "Bad Key", label: "Bad", type: "text", required: true }],
      });

    expect(res.status).toBe(422);
    expect(res.body.error).toBe("Validation failed");
    expect(res.body.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: ["body", "formFields", 0, "key"] })])
    );
    expect(prisma.approvalTemplate.create).not.toHaveBeenCalled();
  });

  it("rejects duplicate field keys on create", async () => {
    const res = await request(app)
      .post("/api/admin/templates")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        name: "Form chain",
        requestType: "MATERIAL",
        approverIds: ["appr-1"],
        formFields: [
          { key: "dup_key", label: "First", type: "text", required: false },
          { key: "dup_key", label: "Second", type: "number", required: false },
        ],
      });

    expect(res.status).toBe(422);
    expect(res.body.details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: ["body", "formFields", 1, "key"],
          message: expect.stringContaining("duplicate"),
        }),
      ])
    );
    expect(prisma.approvalTemplate.create).not.toHaveBeenCalled();
  });

  it("rejects a select field without options", async () => {
    const res = await request(app)
      .post("/api/admin/templates")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        name: "Form chain",
        requestType: "MATERIAL",
        approverIds: ["appr-1"],
        formFields: [{ key: "delivery", label: "Delivery", type: "select", required: true }],
      });

    expect(res.status).toBe(422);
    expect(res.body.details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: ["body", "formFields", 0, "options"],
          message: "select fields require a non-empty options array",
        }),
      ])
    );
  });

  it("rejects options on a non-select field", async () => {
    const res = await request(app)
      .post("/api/admin/templates")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        name: "Form chain",
        requestType: "MATERIAL",
        approverIds: ["appr-1"],
        formFields: [{ key: "note", label: "Note", type: "text", required: false, options: ["a"] }],
      });

    expect(res.status).toBe(422);
    expect(res.body.details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: ["body", "formFields", 0, "options"],
          message: "options are only allowed on select fields",
        }),
      ])
    );
  });

  it("rejects more than 12 fields", async () => {
    const res = await request(app)
      .post("/api/admin/templates")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        name: "Form chain",
        requestType: "MATERIAL",
        approverIds: ["appr-1"],
        formFields: Array.from({ length: 13 }, (_, i) => ({
          key: `field_${i}`,
          label: `Field ${i}`,
          type: "text",
          required: false,
        })),
      });

    expect(res.status).toBe(422);
    expect(res.body.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: ["body", "formFields"] })])
    );
    expect(prisma.approvalTemplate.create).not.toHaveBeenCalled();
  });

  it("persists valid formFields on create", async () => {
    const res = await request(app)
      .post("/api/admin/templates")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({
        name: "Form chain",
        requestType: "MATERIAL",
        approverIds: ["appr-1"],
        formFields: FORM_FIELDS,
      });

    expect(res.status).toBe(201);
    expect(createdTemplateData().formFields).toEqual(FORM_FIELDS);
    expect(res.body.template.formFields).toEqual(FORM_FIELDS);
  });

  it("omits formFields from create data when not provided", async () => {
    const res = await request(app)
      .post("/api/admin/templates")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ name: "Plain chain", requestType: "MATERIAL", approverIds: ["appr-1"] });

    expect(res.status).toBe(201);
    expect(Object.keys(createdTemplateData())).not.toContain("formFields");
  });

  it("patches formFields", async () => {
    vi.mocked(prisma.approvalTemplate.findUnique).mockResolvedValue({
      id: "tpl-1",
      name: "Standard",
      requestType: "MATERIAL",
      isActive: true,
      quorum: 1,
      formFields: null,
    } as never);

    const res = await request(app)
      .patch("/api/admin/templates/tpl-1")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ formFields: FORM_FIELDS });

    expect(res.status).toBe(200);
    expect(prisma.approvalTemplate.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ formFields: FORM_FIELDS }),
      })
    );
    expect(res.body.template.formFields).toEqual(FORM_FIELDS);
  });

  it("rejects invalid formFields on patch", async () => {
    const res = await request(app)
      .patch("/api/admin/templates/tpl-1")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ formFields: [{ key: "A", label: "x", type: "text", required: true }] });

    expect(res.status).toBe(422);
    expect(res.body.error).toBe("Validation failed");
    expect(res.body.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: ["formFields", 0, "key"] })])
    );
    expect(prisma.approvalTemplate.update).not.toHaveBeenCalled();
  });

  it("still rejects an empty patch", async () => {
    const res = await request(app)
      .patch("/api/admin/templates/tpl-1")
      .set("Authorization", `Bearer ${adminToken}`)
      .send({});

    expect(res.status).toBe(422);
    expect(res.body.error).toBe("isActive (boolean) required");
  });

  it("exposes formFields in GET /templates", async () => {
    vi.mocked(prisma.approvalTemplate.findMany).mockResolvedValue([
      {
        id: "tpl-1",
        name: "Standard",
        requestType: "MATERIAL",
        isActive: true,
        quorum: 1,
        minAmountInr: null,
        maxAmountInr: null,
        createdAt: new Date("2026-12-21T10:00:00.000Z"),
        formFields: FORM_FIELDS,
        steps: [],
      },
    ] as never);

    const res = await request(app)
      .get("/api/admin/templates")
      .set("Authorization", `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.templates[0].formFields).toEqual(FORM_FIELDS);
  });
});

describe("request formResponses validation", () => {
  it("rejects missing required responses", async () => {
    const res = await request(app)
      .post("/api/requests")
      .set("Authorization", `Bearer ${requesterToken}`)
      .send({ ...baseBody, formResponses: { quantity: 3, delivery: "Courier" } });

    expect(res.status).toBe(422);
    expect(res.body.error).toBe("Validation failed");
    expect(res.body.details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: ["formResponses", "asset_tag"],
          message: "Asset tag is required",
        }),
      ])
    );
    expect(prisma.purchaseRequest.create).not.toHaveBeenCalled();
  });

  it("rejects a wrong-typed number", async () => {
    const res = await request(app)
      .post("/api/requests")
      .set("Authorization", `Bearer ${requesterToken}`)
      .send({ ...baseBody, formResponses: { ...VALID_RESPONSES, quantity: "three" } });

    expect(res.status).toBe(422);
    expect(res.body.details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: ["formResponses", "quantity"],
          message: "must be a finite number",
        }),
      ])
    );
  });

  it("rejects a select value outside the options", async () => {
    const res = await request(app)
      .post("/api/requests")
      .set("Authorization", `Bearer ${requesterToken}`)
      .send({ ...baseBody, formResponses: { ...VALID_RESPONSES, delivery: "Drone" } });

    expect(res.status).toBe(422);
    expect(res.body.details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: ["formResponses", "delivery"],
          message: expect.stringContaining("Courier, Pickup"),
        }),
      ])
    );
  });

  it("rejects unknown response keys", async () => {
    const res = await request(app)
      .post("/api/requests")
      .set("Authorization", `Bearer ${requesterToken}`)
      .send({ ...baseBody, formResponses: { ...VALID_RESPONSES, mystery: "x" } });

    expect(res.status).toBe(422);
    expect(res.body.details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: ["formResponses", "mystery"],
          message: "unknown form field",
        }),
      ])
    );
  });

  it("rejects malformed dates", async () => {
    const first = await request(app)
      .post("/api/requests")
      .set("Authorization", `Bearer ${requesterToken}`)
      .send({ ...baseBody, formResponses: { ...VALID_RESPONSES, needed_by: "31-12-2026" } });

    expect(first.status).toBe(422);
    expect(first.body.details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: ["formResponses", "needed_by"],
          message: "must be a date in YYYY-MM-DD format",
        }),
      ])
    );

    const second = await request(app)
      .post("/api/requests")
      .set("Authorization", `Bearer ${requesterToken}`)
      .send({ ...baseBody, formResponses: { ...VALID_RESPONSES, needed_by: "2026-02-30" } });

    expect(second.status).toBe(422);
  });

  it("persists valid responses", async () => {
    const res = await request(app)
      .post("/api/requests")
      .set("Authorization", `Bearer ${requesterToken}`)
      .send({ ...baseBody, formResponses: VALID_RESPONSES });

    expect(res.status).toBe(201);
    expect(createdRequestData().formResponses).toEqual(VALID_RESPONSES);
    expect(res.body.request.formResponses).toEqual(VALID_RESPONSES);
  });

  it("stores responses as-is when no template matches", async () => {
    vi.mocked(prisma.approvalTemplate.findMany).mockResolvedValue([] as never);

    const res = await request(app)
      .post("/api/requests")
      .set("Authorization", `Bearer ${requesterToken}`)
      .send({ ...baseBody, formResponses: { anything: [1, 2] } });

    expect(res.status).toBe(201);
    expect(createdRequestData().formResponses).toEqual({ anything: [1, 2] });
  });

  it("stores responses as-is for drafts", async () => {
    const res = await request(app)
      .post("/api/requests")
      .set("Authorization", `Bearer ${requesterToken}`)
      .send({ ...baseBody, status: "DRAFT", formResponses: { partial: true } });

    expect(res.status).toBe(201);
    expect(createdRequestData().status).toBe("DRAFT");
    expect(createdRequestData().formResponses).toEqual({ partial: true });
  });

  it("rejects draft submission when stored responses violate the template", async () => {
    vi.mocked(prisma.purchaseRequest.findUnique).mockResolvedValue(
      draftRow({ asset_tag: "LP-001" }) as never
    );

    await expect(
      transitionRequestStatus("req-1", requesterUser, "SUBMITTED")
    ).rejects.toMatchObject({ status: 422 });
    expect(prisma.purchaseRequest.update).not.toHaveBeenCalled();
  });

  it("submits a draft when stored responses satisfy the template", async () => {
    vi.mocked(prisma.purchaseRequest.findUnique).mockResolvedValue(
      draftRow(VALID_RESPONSES) as never
    );

    await expect(
      transitionRequestStatus("req-1", requesterUser, "SUBMITTED")
    ).resolves.toMatchObject({ status: "PENDING" });
    expect(prisma.purchaseRequest.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "PENDING" }),
      })
    );
  });
});

describe("form field exposure", () => {
  it("exposes formResponses and template formFields on request detail", async () => {
    vi.mocked(prisma.purchaseRequest.findUnique).mockResolvedValue({
      ...pendingStepRow(),
      formResponses: VALID_RESPONSES,
      travelRequest: null,
      receipts: [],
    } as never);

    const res = await request(app)
      .get("/api/requests/req-1")
      .set("Authorization", `Bearer ${requesterToken}`);

    expect(res.status).toBe(200);
    expect(res.body.request.formResponses).toEqual(VALID_RESPONSES);
    expect(res.body.request.approvalSteps[0].template.formFields).toEqual(FORM_FIELDS);
  });

  it("exposes formResponses and template formFields on the pending queue", async () => {
    vi.mocked(prisma.purchaseRequest.findMany).mockResolvedValue([pendingStepRow()] as never);

    const res = await request(app)
      .get("/api/approvals/pending")
      .set("Authorization", `Bearer ${approverToken}`);

    expect(res.status).toBe(200);
    const row = res.body.requests[0];
    expect(row.formResponses).toEqual(VALID_RESPONSES);
    expect(row.approvalSteps[0].template.formFields).toEqual(FORM_FIELDS);
  });
});

describe("export custom columns", () => {
  const exportRow = {
    id: "req-1",
    title: "Laptops",
    type: "MATERIAL",
    department: "Engineering",
    amount: 5000,
    currency: "INR",
    amountInr: 5000,
    status: "PENDING",
    projectId: null,
    createdAt: new Date("2026-12-21T10:00:00.000Z"),
    createdBy: "Rex",
    formFields: [
      { key: "asset_tag", label: "Asset tag" },
      { key: "quantity", label: "Quantity" },
      { key: "missing_field", label: "Missing field" },
    ],
    formResponses: { asset_tag: "LP-001", quantity: 2 },
  };

  it("appends custom columns to the xlsx export", async () => {
    const buf = await buildXlsx([
      exportRow,
      { ...exportRow, id: "req-2", formResponses: { asset_tag: "LP-002" } },
    ]);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(
      buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer
    );
    const ws = wb.getWorksheet("Purchase Requests");

    expect(ws?.columnCount).toBe(14);
    expect(ws?.getRow(1).getCell(12).value).toBe("Asset tag");
    expect(ws?.getRow(1).getCell(14).value).toBe("Missing field");
    expect(ws?.getRow(2).getCell(12).value).toBe("LP-001");
    expect(ws?.getRow(2).getCell(14).value).toBe("-");
    expect(ws?.getRow(3).getCell(12).value).toBe("LP-002");
  });

  it("appends custom columns to the pdf export", async () => {
    const buf = await buildPdf([exportRow, { ...exportRow, id: "req-2", formResponses: null }]);
    expect(buf.subarray(0, 5).toString()).toBe("%PDF-");
  });
});

describe("dynamic forms helpers", () => {
  it("parseFormFields tolerates malformed stored data", () => {
    expect(parseFormFields(null)).toEqual([]);
    expect(parseFormFields("nope")).toEqual([]);
    expect(
      parseFormFields([
        null,
        "x",
        { key: "", label: "K", type: "text", required: true },
        { key: "good", label: "Good", type: "weird", required: "yes" },
        { key: "sel", label: "Sel", type: "select", required: false, options: ["a", 5, "b"] },
      ])
    ).toEqual([
      { key: "good", label: "Good", type: "text", required: false },
      { key: "sel", label: "Sel", type: "select", required: false, options: ["a", "b"] },
    ]);
  });

  it("formFieldColumns projects to key and label", () => {
    expect(formFieldColumns(FORM_FIELDS)).toEqual([
      { key: "asset_tag", label: "Asset tag" },
      { key: "quantity", label: "Quantity" },
      { key: "delivery", label: "Delivery mode" },
      { key: "needed_by", label: "Needed by" },
    ]);
  });

  it("validateFormResponses treats blank strings as missing", () => {
    expect(() =>
      validateFormResponses(
        { asset_tag: "   ", quantity: 1, delivery: "Courier" },
        parseFormFields(FORM_FIELDS)
      )
    ).toThrow(expect.objectContaining({ status: 422 }));
  });

  it("validateFormResponses accepts omitted optionals", () => {
    expect(() =>
      validateFormResponses(
        { asset_tag: "LP-1", quantity: 1, delivery: "Pickup" },
        parseFormFields(FORM_FIELDS)
      )
    ).not.toThrow();
  });
});