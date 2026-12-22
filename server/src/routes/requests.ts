import { Router } from "express";
import { z } from "zod";
import path from "node:path";
import { unlink } from "node:fs/promises";
import { prisma } from "../lib/prisma.js";
import { AppError } from "../lib/errors.js";
import { SUPPORTED_CURRENCIES } from "../lib/rates.js";
import { receiptUpload } from "../lib/uploads.js";
import { UPLOADS_DIR } from "../lib/paths.js";
import { normalize } from "../lib/serialize.js";
import { maskRequestPassport, maskRequestsPassport, stripFilePaths } from "../lib/redact.js";
import { requireAuth } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { isDuplicate } from "../services/duplicate.js";
import { detectAnomalies } from "../services/anomalies.js";
import { enrichApprovalSteps } from "../services/approval.js";
import {
  cancelRequest,
  createAndSubmitRequest,
  createDraftRequest,
  decideRequest,
  transitionRequestStatus,
  updateRequest,
} from "../services/lifecycle.js";

const router = Router();
router.use(requireAuth);

const currencyEnum = z.enum(SUPPORTED_CURRENCIES as [string, ...string[]]);

const receiptEntrySchema = z.object({
  vendor: z.string().min(1).max(140),
  amount: z.number().positive(),
  currency: currencyEnum,
  date: z.string().min(4),
  category: z.enum(["FLIGHT", "HOTEL", "FOOD", "LOCAL_TRANSPORT", "OTHER"]).default("OTHER"),
});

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
    budgetOverride: z.boolean().optional(),
    overrideReason: z.string().max(1000).optional(),
    formResponses: z.record(z.string(), z.unknown()).nullish(),
  }),
});

const updateSchema = z.object({
  body: z.object({
    title: z.string().min(3).max(140).optional(),
    description: z.string().min(3).max(4000).optional(),
    amount: z.number().positive().max(100_000_000).optional(),
    currency: currencyEnum.optional(),
    quantity: z.number().int().positive().max(1_000_000).nullish(),
    deadline: z.coerce.date().nullish(),
    projectId: z.string().max(60).nullish(),
  }),
});

const statusSchema = z.object({
  status: z.enum(["DRAFT", "SUBMITTED", "PAID"]),
});

const listQuerySchema = z.object({
  query: z.object({
    type: z.enum(["MATERIAL", "SERVICE", "TRAVEL", "MISC"]).optional(),
    status: z.enum(["DRAFT", "PENDING", "APPROVED", "REJECTED", "PAID", "CANCELLED"]).optional(),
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
          include: {
            approver: { select: { id: true, name: true } },
            template: { select: { id: true, name: true } },
          },
        },
        travelRequest: true,
      },
      orderBy: { createdAt: "desc" },
    });
    res.json({
      requests: stripFilePaths(normalize(maskRequestsPassport(requests, req.user!))),
    });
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
    if (body.status === "DRAFT") {
      const request = await createDraftRequest(body, req.user!);
      res.status(201).json({
        request: stripFilePaths(normalize(maskRequestPassport(request, req.user!))),
        duplicateWarnings: [],
        anomalies: [],
      });
      return;
    }
    const { request, duplicateWarnings, anomalies } = await createAndSubmitRequest(body, req.user!);
    res.status(201).json({
      request: stripFilePaths(normalize(maskRequestPassport(request, req.user!))),
      duplicateWarnings,
      anomalies,
    });
  } catch (e) {
    next(e);
  }
});

router.get("/:id/audit", async (req, res, next) => {
  try {
    const id = String(req.params.id);
    const request = await prisma.purchaseRequest.findUnique({
      where: { id },
      include: {
        approvalSteps: { select: { approverId: true } },
        travelRequest: { select: { id: true, reimbursements: { select: { id: true } } } },
      },
    });
    if (!request) throw new AppError(404, "Request not found");
    const isOwner = request.createdById === req.user!.id;
    const isStepApprover = request.approvalSteps.some((s) => s.approverId === req.user!.id);
    if (!isOwner && !isStepApprover && req.user!.role !== "ADMIN") {
      throw new AppError(403, "Access denied");
    }
    const linked: Array<{ entityType: string; entityId: string }> = [
      { entityType: "PurchaseRequest", entityId: id },
    ];
    if (request.travelRequest) {
      linked.push({ entityType: "TravelRequest", entityId: request.travelRequest.id });
      for (const reimbursement of request.travelRequest.reimbursements) {
        linked.push({ entityType: "Reimbursement", entityId: reimbursement.id });
      }
    }
    const audit = await prisma.auditLog.findMany({
      where: {
        OR: linked.map((entry) => ({
          entityType: entry.entityType,
          entityId: entry.entityId,
        })),
      },
      orderBy: { createdAt: "desc" },
    });
    res.json({ audit: normalize(audit) });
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
          include: {
            approver: { select: { id: true, name: true } },
            template: { select: { id: true, name: true, quorum: true, formFields: true } },
            decisions: {
              orderBy: { decidedAt: "asc" },
              include: { approver: { select: { id: true, name: true } } },
            },
          },
        },
        travelRequest: { include: { reimbursements: { include: { receipts: true } } } },
        receipts: true,
      },
    });
    if (!request) throw new AppError(404, "Request not found");
    const isOwner = request.createdById === req.user!.id;
    const isStepApprover = request.approvalSteps.some((s) => s.approverId === req.user!.id);
    if (!isOwner && !isStepApprover && req.user!.role === "REQUESTER") {
      throw new AppError(403, "Access denied");
    }
    const approvalSteps = enrichApprovalSteps(
      request.approvalSteps as unknown as Array<Record<string, unknown>>
    );
    const anomalies = await detectAnomalies({
      amountInr: Number(request.amountInr ?? request.amount),
      department: request.department,
      type: request.type,
      requesterId: request.createdById,
      excludeRequestId: request.id,
      title: request.title,
    });
    res.json({
      request: stripFilePaths(
        normalize(maskRequestPassport({ ...request, approvalSteps }, req.user!))
      ),
      anomalies,
    });
  } catch (e) {
    next(e);
  }
});

router.patch("/:id", validate(updateSchema), async (req, res, next) => {
  try {
    const { body } = req.validated as { body: z.infer<typeof updateSchema>["body"] };
    const request = await updateRequest(String(req.params.id), req.user!, body);
    res.json({ request: stripFilePaths(normalize(maskRequestPassport(request, req.user!))) });
  } catch (e) {
    next(e);
  }
});

router.post("/:id/cancel", async (req, res, next) => {
  try {
    const request = await cancelRequest(String(req.params.id), req.user!);
    res.json({ request: stripFilePaths(normalize(maskRequestPassport(request, req.user!))) });
  } catch (e) {
    next(e);
  }
});

router.post("/:id/receipts", receiptUpload.array("files", 5), async (req, res, next) => {
  const files = (req.files as Express.Multer.File[]) ?? [];
  try {
    const request = await prisma.purchaseRequest.findUnique({
      where: { id: String(req.params.id) },
    });
    if (!request) throw new AppError(404, "Request not found");
    if (request.createdById !== req.user!.id) {
      throw new AppError(403, "You can only attach receipts to your own requests");
    }
    if (request.status === "DRAFT") {
      throw new AppError(409, "Receipts cannot be attached to a draft request");
    }

    const raw = req.body?.receipts;
    if (typeof raw !== "string") {
      throw new AppError(422, "receipts must be a JSON array");
    }
    let parsedInput: unknown;
    try {
      parsedInput = JSON.parse(raw);
    } catch {
      throw new AppError(422, "receipts must be a JSON array");
    }
    if (!Array.isArray(parsedInput)) {
      throw new AppError(422, "receipts must be a JSON array");
    }
    const parsed = z.array(receiptEntrySchema).safeParse(parsedInput);
    if (!parsed.success) {
      throw new AppError(422, "Validation failed", parsed.error.issues);
    }
    const entries = parsed.data;

    if (files.length !== entries.length) {
      throw new AppError(422, `Expected ${entries.length} receipt file(s), got ${files.length}`);
    }

    const existingReceipts = await prisma.receipt.findMany({
      where: {
        OR: [
          { request: { createdById: req.user!.id } },
          { reimbursement: { travelRequest: { request: { createdById: req.user!.id } } } },
        ],
      },
    });
    const duplicateWarnings: Array<{
      vendor: string;
      amount: number;
      date: Date;
      scope: "reimbursement" | "request";
      scopeId: string;
    }> = [];
    for (const entry of entries) {
      for (const existing of existingReceipts) {
        if (
          isDuplicate(entry, {
            vendor: existing.vendor,
            amount: Number(existing.amount),
            date: existing.date,
          })
        ) {
          duplicateWarnings.push({
            vendor: entry.vendor,
            amount: entry.amount,
            date: new Date(entry.date),
            scope: existing.reimbursementId !== null ? "reimbursement" : "request",
            scopeId: existing.reimbursementId ?? existing.requestId ?? "",
          });
          break;
        }
      }
    }

    const receipts = await prisma.$transaction(
      entries.map((entry, i) =>
        prisma.receipt.create({
          data: {
            filePath: files[i].filename,
            vendor: entry.vendor,
            amount: entry.amount,
            currency: entry.currency,
            date: new Date(entry.date),
            category: entry.category,
            requestId: request.id,
          },
        })
      )
    );

    res.status(201).json({ receipts: stripFilePaths(normalize(receipts)), duplicateWarnings });
  } catch (e) {
    await Promise.all(
      files.map((f) => unlink(path.join(UPLOADS_DIR, f.filename)).catch(() => undefined))
    );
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
    res.json({ request: stripFilePaths(normalize(maskRequestPassport(request, req.user!))) });
  } catch (e) {
    next(e);
  }
});

export default router;