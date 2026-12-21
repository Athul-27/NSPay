import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { AppError } from "../lib/errors.js";
import { invalidateRateCache } from "../lib/rates.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { templateOverlapWarnings } from "../services/approval.js";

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
    const user = await prisma.user.update({
      where: { id: String(req.params.id) },
      data: { role: body.role },
      select: { id: true, name: true, email: true, role: true },
    });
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
      minAmountUsd: z.number().positive().optional(),
      maxAmountUsd: z.number().positive().optional(),
    }),
  })
  .refine(
    (s) =>
      s.body.minAmountUsd === undefined ||
      s.body.maxAmountUsd === undefined ||
      s.body.minAmountUsd <= s.body.maxAmountUsd,
    { message: "minAmountUsd must be less than or equal to maxAmountUsd", path: ["body"] }
  );

router.post("/templates", validate(templateSchema), async (req, res, next) => {
  try {
    const { body } = req.validated as {
      body: {
        name: string;
        requestType: string;
        approverIds: string[];
        minAmountUsd?: number;
        maxAmountUsd?: number;
      };
    };
    const template = await prisma.approvalTemplate.create({
      data: {
        name: body.name,
        requestType: body.requestType as "MATERIAL",
        minAmountUsd: body.minAmountUsd ?? null,
        maxAmountUsd: body.maxAmountUsd ?? null,
        steps: {
          create: body.approverIds.map((approverId, i) => ({ approverId, stepOrder: i + 1 })),
        },
      },
      include: { steps: { include: { approver: { select: { id: true, name: true } } } } },
    });
    const siblings = await prisma.approvalTemplate.findMany({
      where: { requestType: template.requestType, isActive: true },
    });
    const warnings = templateOverlapWarnings(
      siblings.map((t) => ({
        id: t.id,
        name: t.name,
        type: t.requestType,
        minAmountUsd: t.minAmountUsd,
        maxAmountUsd: t.maxAmountUsd,
        isActive: t.isActive,
      }))
    );
    res.status(201).json({ template, warnings });
  } catch (e) {
    next(e);
  }
});

router.patch("/templates/:id", async (req, res, next) => {
  try {
    const { isActive } = req.body as { isActive?: boolean };
    if (typeof isActive !== "boolean") throw new AppError(422, "isActive (boolean) required");
    const template = await prisma.approvalTemplate.update({
      where: { id: req.params.id },
      data: { isActive },
    });
    const siblings = await prisma.approvalTemplate.findMany({
      where: { requestType: template.requestType, isActive: true },
    });
    const warnings = templateOverlapWarnings(
      siblings.map((t) => ({
        id: t.id,
        name: t.name,
        type: t.requestType,
        minAmountUsd: t.minAmountUsd,
        maxAmountUsd: t.maxAmountUsd,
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
    res.json({ policies: policies.map((p) => ({ ...p, monthlyLimitUsd: Number(p.monthlyLimitUsd) })) });
  } catch (e) {
    next(e);
  }
});

const policySchema = z.object({
  body: z.object({
    department: z.string().min(2).max(80),
    category: z.enum(["MATERIAL", "SERVICE", "TRAVEL", "MISC"]).nullish(),
    monthlyLimitUsd: z.number().positive(),
  }),
});

router.post("/policies", validate(policySchema), async (req, res, next) => {
  try {
    const { body } = req.validated as { body: { department: string; category?: string | null; monthlyLimitUsd: number } };
    const policy = await prisma.budgetPolicy.create({
      data: {
        department: body.department,
        category: body.category ?? null,
        monthlyLimitUsd: body.monthlyLimitUsd,
      },
    });
    res.status(201).json({ policy: { ...policy, monthlyLimitUsd: Number(policy.monthlyLimitUsd) } });
  } catch (e) {
    next(e);
  }
});

router.delete("/policies/:id", async (req, res, next) => {
  try {
    await prisma.budgetPolicy.delete({ where: { id: req.params.id } });
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});

router.get("/projects", async (_req, res, next) => {
  try {
    const projects = await prisma.projectBudget.findMany({ orderBy: { name: "asc" } });
    res.json({
      projects: projects.map((p) => ({ ...p, monthlyLimitUsd: Number(p.monthlyLimitUsd) })),
    });
  } catch (e) {
    next(e);
  }
});

const projectSchema = z.object({
  body: z.object({
    projectId: z.string().min(2).max(60),
    name: z.string().min(2).max(120),
    monthlyLimitUsd: z.number().positive(),
  }),
});

router.post("/projects", validate(projectSchema), async (req, res, next) => {
  try {
    const { body } = req.validated as {
      body: { projectId: string; name: string; monthlyLimitUsd: number };
    };
    const existing = await prisma.projectBudget.findUnique({
      where: { projectId: body.projectId },
    });
    if (existing) throw new AppError(409, "Project budget already exists");
    const project = await prisma.projectBudget.create({ data: body });
    res
      .status(201)
      .json({ project: { ...project, monthlyLimitUsd: Number(project.monthlyLimitUsd) } });
  } catch (e) {
    next(e);
  }
});

const projectUpdateSchema = z.object({
  body: z.object({
    name: z.string().min(2).max(120).optional(),
    monthlyLimitUsd: z.number().positive().optional(),
    isActive: z.boolean().optional(),
  }),
});

router.put("/projects/:projectId", validate(projectUpdateSchema), async (req, res, next) => {
  try {
    const { body } = req.validated as {
      body: { name?: string; monthlyLimitUsd?: number; isActive?: boolean };
    };
    const projectId = String(req.params.projectId);
    const existing = await prisma.projectBudget.findUnique({ where: { projectId } });
    if (!existing) throw new AppError(404, "Project budget not found");
    const project = await prisma.projectBudget.update({ where: { projectId }, data: body });
    res.json({ project: { ...project, monthlyLimitUsd: Number(project.monthlyLimitUsd) } });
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
        rateToUsd: Number(r.rateToUsd),
        updatedAt: r.updatedAt,
      })),
    });
  } catch (e) {
    next(e);
  }
});

const rateSchema = z.object({
  body: z.object({ rateToUsd: z.number().positive() }),
});

router.put("/rates/:currency", validate(rateSchema), async (req, res, next) => {
  try {
    const { body } = req.validated as { body: { rateToUsd: number } };
    const currency = String(req.params.currency).toUpperCase();
    const rate = await prisma.rate.upsert({
      where: { currency },
      update: { rateToUsd: body.rateToUsd },
      create: { currency, rateToUsd: body.rateToUsd },
    });
    invalidateRateCache();
    res.json({
      rate: {
        currency: rate.currency,
        rateToUsd: Number(rate.rateToUsd),
        updatedAt: rate.updatedAt,
      },
    });
  } catch (e) {
    next(e);
  }
});

export default router;