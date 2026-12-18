import { Router } from "express";
import multer from "multer";
import path from "node:path";
import crypto from "node:crypto";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { AppError } from "../lib/errors.js";
import { SUPPORTED_CURRENCIES } from "../lib/rates.js";
import { UPLOADS_DIR } from "../lib/paths.js";
import { normalize } from "../lib/serialize.js";
import { requireAuth, requireRole, type AuthUser } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { isDuplicate } from "../services/duplicate.js";
import { notify } from "../services/notifications.js";

const router = Router();
router.use(requireAuth);

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase().slice(0, 10);
    cb(null, `${crypto.randomUUID()}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024, files: 5 },
  fileFilter: (_req, file, cb) => {
    const ok = /^(image\/(jpeg|png|webp)|application\/pdf)$/.test(file.mimetype);
    if (!ok) {
      cb(new AppError(400, "Only JPEG, PNG, WEBP images and PDF files are allowed"));
      return;
    }
    cb(null, true);
  },
});

const receiptEntrySchema = z.object({
  vendor: z.string().min(1).max(140),
  amount: z.number().positive(),
  currency: z.enum(SUPPORTED_CURRENCIES as [string, ...string[]]),
  date: z.string().min(4),
});

const createSchema = z.object({
  body: z.object({
    travelRequestId: z.string().min(1),
    amount: z.number().positive(),
    currency: z.enum(SUPPORTED_CURRENCIES as [string, ...string[]]),
    receipts: z.string().transform((s) => {
      try {
        const parsed = JSON.parse(s);
        return z.array(receiptEntrySchema).parse(parsed);
      } catch {
        return z.array(receiptEntrySchema).parse([]);
      }
    }),
  }),
});

const decisionSchema = z.object({
  body: z.object({ comment: z.string().max(1000).optional() }),
});

router.post("/", upload.array("files", 5), validate(createSchema), async (req, res, next) => {
  try {
    const { body } = req.validated as {
      body: { travelRequestId: string; amount: number; currency: string; receipts: z.infer<typeof receiptEntrySchema>[] };
    };
    const files = (req.files as Express.Multer.File[]) ?? [];
    if (files.length !== body.receipts.length) {
      throw new AppError(422, `Expected ${body.receipts.length} receipt file(s), got ${files.length}`);
    }

    const travel = await prisma.travelRequest.findUnique({
      where: { id: body.travelRequestId },
      include: { request: true },
    });
    if (!travel) throw new AppError(404, "Travel request not found");
    if (travel.request.createdById !== req.user!.id && req.user!.role === "REQUESTER") {
      throw new AppError(403, "You can only claim reimbursement for your own travel");
    }

    const existingReceipts = await prisma.receipt.findMany({
      where: {
        vendor: { in: body.receipts.map((r) => r.vendor), mode: "insensitive" },
      },
      include: { reimbursement: { select: { id: true } } },
    });

    const warnings: Array<{ receipt: string; duplicateOf: { vendor: string; amount: number; date: Date } }> = [];
    for (const r of body.receipts) {
      for (const existing of existingReceipts) {
        if (isDuplicate(r, { vendor: existing.vendor, amount: Number(existing.amount), date: existing.date })) {
          warnings.push({
            receipt: r.vendor,
            duplicateOf: { vendor: existing.vendor, amount: Number(existing.amount), date: existing.date },
          });
          break;
        }
      }
    }

    const reimbursement = await prisma.reimbursement.create({
      data: {
        travelRequestId: body.travelRequestId,
        requesterId: req.user!.id,
        amount: body.amount,
        currency: body.currency,
        receipts: {
          create: files.map((f, i) => ({
            filePath: f.filename,
            vendor: body.receipts[i].vendor,
            amount: body.receipts[i].amount,
            currency: body.receipts[i].currency,
            date: new Date(body.receipts[i].date),
          })),
        },
      },
      include: { receipts: true },
    });

    const approvers = await prisma.user.findMany({ where: { role: { in: ["APPROVER", "ADMIN"] } }, select: { id: true } });
    await Promise.all(
      approvers.map((a) =>
        notify(a.id, "REIMBURSEMENT_SUBMITTED", "Reimbursement submitted",
          `${req.user!.name} submitted a reimbursement of ${body.amount} ${body.currency} for "${travel.request.title}".`)
      )
    );

    res.status(201).json({ reimbursement: normalize(reimbursement), duplicateWarnings: warnings });
  } catch (e) {
    next(e);
  }
});

router.get("/", async (req, res, next) => {
  try {
    const where =
      req.user!.role === "REQUESTER"
        ? { requesterId: req.user!.id }
        : {};
    const reimbursements = await prisma.reimbursement.findMany({
      where,
      include: {
        receipts: true,
        requester: { select: { id: true, name: true } },
        travelRequest: { include: { request: { select: { id: true, title: true, status: true } } } },
      },
      orderBy: { submittedAt: "desc" },
    });
    res.json({
      reimbursements: reimbursements.map((r) => ({
        ...r,
        amount: Number(r.amount),
        receipts: r.receipts.map((rc) => ({ ...rc, amount: Number(rc.amount) })),
      })),
    });
  } catch (e) {
    next(e);
  }
});

router.get("/duplicates", async (req, res, next) => {
  try {
    const receipts = await prisma.receipt.findMany({
      include: { reimbursement: { select: { id: true, requesterId: true } } },
      orderBy: { date: "asc" },
    });
    const scoped =
      req.user!.role === "REQUESTER"
        ? receipts.filter((r) => r.reimbursement.requesterId === req.user!.id)
        : receipts;

    const pairs: Array<{ a: unknown; b: unknown }> = [];
    for (let i = 0; i < scoped.length; i++) {
      for (let j = i + 1; j < scoped.length; j++) {
        const a = scoped[i];
        const b = scoped[j];
        if (a.reimbursement.id === b.reimbursement.id) continue;
        if (isDuplicate(
          { vendor: a.vendor, amount: Number(a.amount), date: a.date },
          { vendor: b.vendor, amount: Number(b.amount), date: b.date }
        )) {
          pairs.push({ a: { ...a, amount: Number(a.amount) }, b: { ...b, amount: Number(b.amount) } });
        }
      }
    }
    res.json({ duplicates: pairs });
  } catch (e) {
    next(e);
  }
});

async function decideReimbursement(
  id: string,
  decider: AuthUser,
  decision: "APPROVED" | "REJECTED",
  comment?: string
) {
  const reimbursement = await prisma.reimbursement.findUnique({
    where: { id },
    include: {
      receipts: true,
      requester: { select: { id: true, name: true } },
      travelRequest: { include: { request: { select: { id: true, title: true, status: true } } } },
    },
  });
  if (!reimbursement) throw new AppError(404, "Reimbursement not found");
  if (reimbursement.status !== "SUBMITTED") {
    throw new AppError(409, `Reimbursement is already ${reimbursement.status}`);
  }

  const updated = await prisma.reimbursement.update({
    where: { id },
    data: { status: decision },
    include: {
      receipts: true,
      requester: { select: { id: true, name: true } },
      travelRequest: { include: { request: { select: { id: true, title: true, status: true } } } },
    },
  });

  const approved = decision === "APPROVED";
  await notify(
    reimbursement.requesterId,
    approved ? "REIMBURSEMENT_APPROVED" : "REIMBURSEMENT_REJECTED",
    approved ? "Reimbursement approved" : "Reimbursement rejected",
    `${decider.name} ${approved ? "approved" : "rejected"} your reimbursement of ${Number(
      reimbursement.amount
    )} ${reimbursement.currency} for "${reimbursement.travelRequest.request.title}"${
      comment ? `: ${comment}` : ""
    }.`
  );

  return normalize(updated);
}

router.post(
  "/:id/approve",
  requireRole("APPROVER", "ADMIN"),
  validate(decisionSchema),
  async (req, res, next) => {
    try {
      const { body } = req.validated as { body: z.infer<typeof decisionSchema>["body"] };
      const reimbursement = await decideReimbursement(
        String(req.params.id),
        req.user!,
        "APPROVED",
        body.comment
      );
      res.json({ reimbursement });
    } catch (e) {
      next(e);
    }
  }
);

router.post(
  "/:id/reject",
  requireRole("APPROVER", "ADMIN"),
  validate(decisionSchema),
  async (req, res, next) => {
    try {
      const { body } = req.validated as { body: z.infer<typeof decisionSchema>["body"] };
      const reimbursement = await decideReimbursement(
        String(req.params.id),
        req.user!,
        "REJECTED",
        body.comment
      );
      res.json({ reimbursement });
    } catch (e) {
      next(e);
    }
  }
);

export default router;