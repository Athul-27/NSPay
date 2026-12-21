import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { AppError } from "../lib/errors.js";
import { SUPPORTED_CURRENCIES } from "../lib/rates.js";
import { normalize } from "../lib/serialize.js";
import { requireAuth } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { createAndSubmitRequest, createDraftRequest, decideRequest, transitionRequestStatus } from "../services/lifecycle.js";

const router = Router();
router.use(requireAuth);

const currencyEnum = z.enum(SUPPORTED_CURRENCIES as [string, ...string[]]);

const createSchema = z.object({
  body: z.object({
    type: z.enum(["MATERIAL", "SERVICE", "TRAVEL", "MISC"]),
    title: z.string().min(3).max(140),
    description: z.string().min(3).max(4000),
    amount: z.number().positive().max(100_000_000),
    currency: currencyEnum,
    quantity: z.number().int().positive().max(1_000_000).nullish(),
    deadline: z.coerce.date().nullish(),
    projectId: z.string().max(60).nullish(),
    department: z.string().min(2).max(80),
    status: z.literal("DRAFT").nullish(),
  }),
});

const statusSchema = z.object({
  status: z.enum(["DRAFT", "SUBMITTED", "PAID"]),
});

const listQuerySchema = z.object({
  query: z.object({
    type: z.enum(["MATERIAL", "SERVICE", "TRAVEL", "MISC"]).optional(),
    status: z.enum(["DRAFT", "PENDING", "APPROVED", "REJECTED", "PAID"]).optional(),
    department: z.string().optional(),
    currency: z.string().optional(),
    from: z.string().optional(),
    to: z.string().optional(),
    q: z.string().optional(),
  }),
});

const decisionSchema = z.object({
  body: z.object({ comment: z.string().max(1000).optional() }),
});

export function buildRequestWhere(user: { id: string; role: string }, query: Record<string, string | undefined>) {
  const where: Record<string, unknown> = {};
  if (user.role === "REQUESTER") where.createdById = user.id;
  if (query.type) where.type = query.type;
  if (query.status) where.status = query.status;
  if (query.department) where.department = { equals: query.department, mode: "insensitive" };
  if (query.currency) where.currency = query.currency.toUpperCase();
  if (query.from || query.to) {
    where.createdAt = {
      ...(query.from ? { gte: new Date(query.from) } : {}),
      ...(query.to ? { lte: new Date(query.to) } : {}),
    };
  }
  if (query.q) {
    where.OR = [
      { title: { contains: query.q, mode: "insensitive" } },
      { description: { contains: query.q, mode: "insensitive" } },
    ];
  }
  return where;
}

router.get("/", validate(listQuerySchema), async (req, res, next) => {
  try {
    const { query } = req.validated as { query: Record<string, string | undefined> };
    const requests = await prisma.purchaseRequest.findMany({
      where: buildRequestWhere(req.user!, query),
      include: {
        createdBy: { select: { id: true, name: true, email: true } },
        approvalSteps: {
          orderBy: { stepOrder: "asc" },
          include: { approver: { select: { id: true, name: true } } },
        },
        travelRequest: true,
      },
      orderBy: { createdAt: "desc" },
    });
    res.json({ requests: normalize(requests) });
  } catch (e) {
    next(e);
  }
});

router.post("/", validate(createSchema), async (req, res, next) => {
  try {
    const { body } = req.validated as { body: z.infer<typeof createSchema>["body"] };
    if (body.type === "TRAVEL") {
      throw new AppError(400, "Use POST /api/travel for travel requests");
    }
    const request =
      body.status === "DRAFT"
        ? await createDraftRequest(body, req.user!)
        : await createAndSubmitRequest(body, req.user!);
    res.status(201).json({ request: normalize(request) });
  } catch (e) {
    next(e);
  }
});

router.get("/:id", async (req, res, next) => {
  try {
    const request = await prisma.purchaseRequest.findUnique({
      where: { id: String(req.params.id) },
      include: {
        createdBy: { select: { id: true, name: true, email: true, department: true } },
        approvalSteps: {
          orderBy: { stepOrder: "asc" },
          include: { approver: { select: { id: true, name: true } } },
        },
        travelRequest: { include: { reimbursements: { include: { receipts: true } } } },
      },
    });
    if (!request) throw new AppError(404, "Request not found");
    const isOwner = request.createdById === req.user!.id;
    const isStepApprover = request.approvalSteps.some((s) => s.approverId === req.user!.id);
    if (!isOwner && !isStepApprover && req.user!.role === "REQUESTER") {
      throw new AppError(403, "Access denied");
    }
    res.json({ request: normalize(request) });
  } catch (e) {
    next(e);
  }
});

router.post("/:id/approve", validate(decisionSchema), async (req, res, next) => {
  try {
    const { body } = req.validated as { body: z.infer<typeof decisionSchema>["body"] };
    const result = await decideRequest(String(req.params.id), req.user!, "APPROVED", body.comment);
    res.json(result);
  } catch (e) {
    next(e);
  }
});

router.post("/:id/reject", validate(decisionSchema), async (req, res, next) => {
  try {
    const { body } = req.validated as { body: z.infer<typeof decisionSchema>["body"] };
    const result = await decideRequest(String(req.params.id), req.user!, "REJECTED", body.comment);
    res.json(result);
  } catch (e) {
    next(e);
  }
});

router.patch("/:id/status", async (req, res, next) => {
  try {
    const parsed = statusSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new AppError(400, "Validation failed", parsed.error.issues);
    }
    const request = await transitionRequestStatus(
      String(req.params.id),
      req.user!,
      parsed.data.status
    );
    res.json({ request: normalize(request) });
  } catch (e) {
    next(e);
  }
});

export default router;