import { Router } from "express";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { AppError } from "../lib/errors.js";
import { formFieldsSchema } from "../lib/dynamicForms.js";
import { invalidateRateCache } from "../lib/rates.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { templateOverlapWarnings } from "../services/approval.js";
import { recordAudit } from "../services/audit.js";
import { recordPolicyVersion, snapshotBudgetPolicy, snapshotTemplate } from "../services/policyVersions.js";
import { syncFxRates } from "../services/fxSync.js";

const router = Router();
router.use(requireAuth, requireRole("ADMIN"));

router.get("/users", async (_req, res, next) => {
  try {
    const users = await prisma.user.findMany({
      select: { id: true, name: true, email: true, role: true, department: true, createdAt: true },
      orderBy: { createdAt: "asc" },
    });
    res.json({ users });
  } catch (e) {
    next(e);
  }
});

const roleSchema = z.object({
  body: z.object({ role: z.enum(["REQUESTER", "APPROVER", "ADMIN"]) }),
});

router.patch("/users/:id/role", validate(roleSchema), async (req, res, next) => {
  try {
    const { body } = req.validated as { body: { role: "REQUESTER" | "APPROVER" | "ADMIN" } };
    const existing = await prisma.user.findUnique({
      where: { id: String(req.params.id) },
      select: { id: true, role: true },
    });
    const user = await prisma.user.update({
      where: { id: String(req.params.id) },
      data: { role: body.role },
      select: { id: true, name: true, email: true, role: true },
    });
    if (existing) {
      await recordAudit(req.user!, "admin.user.role_changed", "User", user.id, {
        email: user.email,
        before: { role: existing.role },
        after: { role: user.role },
      });
    }
    res.json({ user });
  } catch (e) {
    next(e);
  }
});

router.get("/templates", async (_req, res, next) => {
  try {
    const templates = await prisma.approvalTemplate.findMany({
      include: {
        steps: {
          orderBy: { stepOrder: "asc" },
          include: { approver: { select: { id: true, name: true, email: true } } },
        },
      },
      orderBy: { createdAt: "asc" },
    });
    res.json({ templates });
  } catch (e) {
    next(e);
  }
});

const templateSchema = z
  .object({
    body: z.object({
      name: z.string().min(2).max(120),
      requestType: z.enum(["MATERIAL", "SERVICE", "TRAVEL", "MISC"]),
      approverIds: z.array(z.string().min(1)).min(1).max(10),
      minAmountInr: z.number().positive().optional(),
      maxAmountInr: z.number().positive().optional(),
      quorum: z.union([z.literal(1), z.literal(2)]).optional(),
      formFields: formFieldsSchema.optional(),
    }),
  })
  .refine(
    (s) =>
      s.body.minAmountInr === undefined ||
      s.body.maxAmountInr === undefined ||
      s.body.minAmountInr <= s.body.maxAmountInr,
    { message: "minAmountInr must be less than or equal to maxAmountInr", path: ["body"] }
  );

router.post("/templates", validate(templateSchema), async (req, res, next) => {
  try {
    const { body } = req.validated as {
      body: {
        name: string;
        requestType: string;
        approverIds: string[];
        minAmountInr?: number;
        maxAmountInr?: number;
        quorum?: 1 | 2;
        formFields?: z.infer<typeof formFieldsSchema>;
      };
    };
    const template = await prisma.approvalTemplate.create({
      data: {
        name: body.name,
        requestType: body.requestType as "MATERIAL",
        minAmountInr: body.minAmountInr ?? null,
        maxAmountInr: body.maxAmountInr ?? null,
        quorum: body.quorum ?? 1,
        ...(body.formFields !== undefined
          ? { formFields: body.formFields as Prisma.InputJsonValue }
          : {}),
        steps: {
          create: body.approverIds.map((approverId, i) => ({ approverId, stepOrder: i + 1 })),
        },
      },
      include: {
        steps: { orderBy: { stepOrder: "asc" }, include: { approver: { select: { id: true, name: true } } } },
      },
    });
    await recordPolicyVersion(
      "ApprovalTemplate",
      template.id,
      snapshotTemplate(template),
      req.user?.id ?? null
    );
    const siblings = await prisma.approvalTemplate.findMany({
      where: { requestType: template.requestType, isActive: true },
    });
    const warnings = templateOverlapWarnings(
      siblings.map((t) => ({
        id: t.id,
        name: t.name,
        type: t.requestType,
        minAmountInr: t.minAmountInr,
        maxAmountInr: t.maxAmountInr,
        isActive: t.isActive,
      }))
    );
    await recordAudit(req.user!, "admin.template.created", "ApprovalTemplate", template.id, {
      name: template.name,
      requestType: template.requestType,
      isActive: template.isActive,
      quorum: template.quorum,
      minAmountInr: template.minAmountInr === null ? null : Number(template.minAmountInr),
      maxAmountInr: template.maxAmountInr === null ? null : Number(template.maxAmountInr),
      approverIds: body.approverIds,
      formFieldCount: body.formFields?.length ?? 0,
    });
    res.status(201).json({ template, warnings });
  } catch (e) {
    next(e);
  }
});

router.patch("/templates/:id", async (req, res, next) => {
  try {
    const { isActive, quorum, formFields } = req.body as {
      isActive?: unknown;
      quorum?: unknown;
      formFields?: unknown;
    };
    if (isActive === undefined && quorum === undefined && formFields === undefined) {
      throw new AppError(422, "isActive (boolean) required");
    }
    if (isActive !== undefined && typeof isActive !== "boolean") {
      throw new AppError(422, "isActive (boolean) required");
    }
    if (quorum !== undefined && quorum !== 1 && quorum !== 2) {
      throw new AppError(422, "quorum must be 1 or 2");
    }
    let parsedFormFields: z.infer<typeof formFieldsSchema> | undefined;
    if (formFields !== undefined) {
      const parsed = z.object({ formFields: formFieldsSchema }).safeParse({ formFields });
      if (!parsed.success) {
        throw new AppError(422, "Validation failed", parsed.error.issues);
      }
      parsedFormFields = parsed.data.formFields;
    }
    const existing = await prisma.approvalTemplate.findUnique({
      where: { id: req.params.id },
      select: { id: true, name: true, requestType: true, isActive: true, quorum: true, formFields: true },
    });
    const template = await prisma.approvalTemplate.update({
      where: { id: req.params.id },
      data: {
        ...(isActive !== undefined ? { isActive } : {}),
        ...(quorum !== undefined ? { quorum } : {}),
        ...(parsedFormFields !== undefined
          ? { formFields: parsedFormFields as Prisma.InputJsonValue }
          : {}),
      },
      include: {
        steps: {
          orderBy: { stepOrder: "asc" },
          include: { approver: { select: { id: true, name: true, email: true } } },
        },
      },
    });
    await recordPolicyVersion(
      "ApprovalTemplate",
      template.id,
      snapshotTemplate(template),
      req.user?.id ?? null
    );
    if (existing) {
      await recordAudit(req.user!, "admin.template.updated", "ApprovalTemplate", template.id, {
        name: template.name,
        requestType: template.requestType,
        before: {
          isActive: existing.isActive,
          ...(quorum !== undefined ? { quorum: existing.quorum } : {}),
          ...(parsedFormFields !== undefined
            ? { formFields: (existing.formFields ?? null) as Prisma.InputJsonValue }
            : {}),
        },
        after: {
          isActive: template.isActive,
          ...(quorum !== undefined ? { quorum: template.quorum } : {}),
          ...(parsedFormFields !== undefined
            ? { formFields: parsedFormFields as Prisma.InputJsonValue }
            : {}),
        },
      });
    }
    const siblings = await prisma.approvalTemplate.findMany({
      where: { requestType: template.requestType, isActive: true },
    });
    const warnings = templateOverlapWarnings(
      siblings.map((t) => ({
        id: t.id,
        name: t.name,
        type: t.requestType,
        minAmountInr: t.minAmountInr,
        maxAmountInr: t.maxAmountInr,
        isActive: t.isActive,
      }))
    );
    res.json({ template, warnings });
  } catch (e) {
    next(e);
  }
});

router.get("/policies", async (_req, res, next) => {
  try {
    const policies = await prisma.budgetPolicy.findMany({ orderBy: { department: "asc" } });
    res.json({ policies: policies.map((p) => ({ ...p, monthlyLimitInr: Number(p.monthlyLimitInr) })) });
  } catch (e) {
    next(e);
  }
});

const policySchema = z.object({
  body: z.object({
    department: z.string().min(2).max(80),
    category: z.enum(["MATERIAL", "SERVICE", "TRAVEL", "MISC"]).nullish(),
    monthlyLimitInr: z.number().positive(),
  }),
});

router.post("/policies", validate(policySchema), async (req, res, next) => {
  try {
    const { body } = req.validated as { body: { department: string; category?: string | null; monthlyLimitInr: number } };
    const policy = await prisma.budgetPolicy.create({
      data: {
        department: body.department,
        category: body.category ?? null,
        monthlyLimitInr: body.monthlyLimitInr,
      },
    });
    await recordPolicyVersion(
      "BudgetPolicy",
      policy.id,
      snapshotBudgetPolicy(policy),
      req.user?.id ?? null
    );
    await recordAudit(req.user!, "admin.budget_policy.created", "BudgetPolicy", policy.id, {
      department: policy.department,
      category: policy.category,
      monthlyLimitInr: Number(policy.monthlyLimitInr),
      isActive: policy.isActive,
    });
    res.status(201).json({ policy: { ...policy, monthlyLimitInr: Number(policy.monthlyLimitInr) } });
  } catch (e) {
    next(e);
  }
});

router.delete("/policies/:id", async (req, res, next) => {
  try {
    const existing = await prisma.budgetPolicy.findUnique({ where: { id: req.params.id } });
    await prisma.budgetPolicy.delete({ where: { id: req.params.id } });
    if (existing) {
      await recordAudit(req.user!, "admin.budget_policy.deleted", "BudgetPolicy", existing.id, {
        department: existing.department,
        category: existing.category,
        monthlyLimitInr: Number(existing.monthlyLimitInr),
        isActive: existing.isActive,
      });
    }
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});

router.get("/policy-versions", async (req, res, next) => {
  try {
    const entityType = req.query.entityType;
    const entityId = req.query.entityId;
    if (
      (entityType !== "ApprovalTemplate" && entityType !== "BudgetPolicy") ||
      typeof entityId !== "string" ||
      entityId.trim() === ""
    ) {
      throw new AppError(
        400,
        "entityType (ApprovalTemplate|BudgetPolicy) and entityId are required"
      );
    }
    const versions = await prisma.policyVersion.findMany({
      where: { entityType: entityType as "ApprovalTemplate" | "BudgetPolicy", entityId },
      include: { changedBy: { select: { id: true, name: true, email: true } } },
      orderBy: { changedAt: "desc" },
    });
    res.json({
      versions: versions.map((v) => ({
        id: v.id,
        entityType: v.entityType,
        entityId: v.entityId,
        snapshot: v.snapshot,
        changedAt: v.changedAt,
        changedBy: v.changedBy ?? null,
      })),
    });
  } catch (e) {
    next(e);
  }
});

router.get("/projects", async (_req, res, next) => {
  try {
    const projects = await prisma.projectBudget.findMany({ orderBy: { name: "asc" } });
    res.json({
      projects: projects.map((p) => ({ ...p, monthlyLimitInr: Number(p.monthlyLimitInr) })),
    });
  } catch (e) {
    next(e);
  }
});

const projectSchema = z.object({
  body: z.object({
    projectId: z.string().min(2).max(60),
    name: z.string().min(2).max(120),
    monthlyLimitInr: z.number().positive(),
  }),
});

router.post("/projects", validate(projectSchema), async (req, res, next) => {
  try {
    const { body } = req.validated as {
      body: { projectId: string; name: string; monthlyLimitInr: number };
    };
    const existing = await prisma.projectBudget.findUnique({
      where: { projectId: body.projectId },
    });
    if (existing) throw new AppError(409, "Project budget already exists");
    const project = await prisma.projectBudget.create({ data: body });
    res
      .status(201)
      .json({ project: { ...project, monthlyLimitInr: Number(project.monthlyLimitInr) } });
  } catch (e) {
    next(e);
  }
});

const projectUpdateSchema = z.object({
  body: z.object({
    name: z.string().min(2).max(120).optional(),
    monthlyLimitInr: z.number().positive().optional(),
    isActive: z.boolean().optional(),
  }),
});

router.put("/projects/:projectId", validate(projectUpdateSchema), async (req, res, next) => {
  try {
    const { body } = req.validated as {
      body: { name?: string; monthlyLimitInr?: number; isActive?: boolean };
    };
    const projectId = String(req.params.projectId);
    const existing = await prisma.projectBudget.findUnique({ where: { projectId } });
    if (!existing) throw new AppError(404, "Project budget not found");
    const project = await prisma.projectBudget.update({ where: { projectId }, data: body });
    res.json({ project: { ...project, monthlyLimitInr: Number(project.monthlyLimitInr) } });
  } catch (e) {
    next(e);
  }
});

router.delete("/projects/:projectId", async (req, res, next) => {
  try {
    const projectId = String(req.params.projectId);
    const existing = await prisma.projectBudget.findUnique({ where: { projectId } });
    if (!existing) throw new AppError(404, "Project budget not found");
    await prisma.projectBudget.delete({ where: { projectId } });
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});

router.get("/rates", async (_req, res, next) => {
  try {
    const rates = await prisma.rate.findMany({ orderBy: { currency: "asc" } });
    res.json({
      rates: rates.map((r) => ({
        currency: r.currency,
        rateToInr: Number(r.rateToInr),
        updatedAt: r.updatedAt,
        lastSyncedAt: r.lastSyncedAt,
        source: r.source,
      })),
    });
  } catch (e) {
    next(e);
  }
});

router.post("/rates/sync", async (_req, res, next) => {
  try {
    const result = await syncFxRates();
    res.json(result);
  } catch (e) {
    next(e);
  }
});

const rateSchema = z.object({
  body: z.object({ rateToInr: z.number().positive() }),
});

router.put("/rates/:currency", validate(rateSchema), async (req, res, next) => {
  try {
    const { body } = req.validated as { body: { rateToInr: number } };
    const currency = String(req.params.currency).toUpperCase();
    const rate = await prisma.rate.upsert({
      where: { currency },
      update: { rateToInr: body.rateToInr, source: "manual", lastSyncedAt: null },
      create: { currency, rateToInr: body.rateToInr, source: "manual", lastSyncedAt: null },
    });
    invalidateRateCache();
    res.json({
      rate: {
        currency: rate.currency,
        rateToInr: Number(rate.rateToInr),
        updatedAt: rate.updatedAt,
        lastSyncedAt: rate.lastSyncedAt,
        source: rate.source,
      },
    });
  } catch (e) {
    next(e);
  }
});

export default router;