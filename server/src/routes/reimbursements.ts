import { Router } from "express";
import path from "node:path";
import { unlink } from "node:fs/promises";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { AppError } from "../lib/errors.js";
import { SUPPORTED_CURRENCIES, fetchRates } from "../lib/rates.js";
import { receiptUpload } from "../lib/uploads.js";
import { UPLOADS_DIR } from "../lib/paths.js";
import { normalize } from "../lib/serialize.js";
import { maskPassport, stripFilePaths } from "../lib/redact.js";
import { requireAuth, requireRole, type AuthUser } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { isDuplicate } from "../services/duplicate.js";
import { notify } from "../services/notifications.js";
import { recordAudit } from "../services/audit.js";

const router = Router();
router.use(requireAuth);

const receiptEntrySchema = z.object({
  vendor: z.string().min(1).max(140),
  amount: z.coerce.number().positive(),
  currency: z.enum(SUPPORTED_CURRENCIES as [string, ...string[]]),
  date: z.string().min(4),
  category: z.enum(["FLIGHT", "HOTEL", "FOOD", "LOCAL_TRANSPORT", "OTHER"]).default("OTHER"),
});

const createSchema = z.object({
  body: z.object({
    travelRequestId: z.string().min(1),
    amount: z.coerce.number().positive(),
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

router.post("/", receiptUpload.array("files", 5), async (req, res, next) => {
  const files = (req.files as Express.Multer.File[]) ?? [];
  try {
    const parsed = createSchema.safeParse({ body: req.body });
    if (!parsed.success) {
      throw new AppError(422, "Validation failed", parsed.error.issues);
    }
    const { body } = parsed.data;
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

    const rates = await fetchRates();
    const fxRateToInr = rates[body.currency] ?? 1;
    const amountInr = Math.round(body.amount * fxRateToInr * 100) / 100;

    const reimbursement = await prisma.reimbursement.create({
      data: {
        travelRequestId: body.travelRequestId,
        requesterId: req.user!.id,
        amount: body.amount,
        currency: body.currency,
        amountInr,
        fxRateToInr,
          receipts: {
            create: files.map((f, i) => ({
              filePath: f.filename,
              vendor: body.receipts[i].vendor,
              amount: body.receipts[i].amount,
              currency: body.receipts[i].currency,
              date: new Date(body.receipts[i].date),
              category: body.receipts[i].category,
            })),
          },
      },
      include: { receipts: true },
    });

    await recordAudit(req.user!, "reimbursement.submitted", "Reimbursement", reimbursement.id, {
      travelRequestId: reimbursement.travelRequestId,
      requestId: travel.request.id,
      amount: Number(reimbursement.amount),
      currency: reimbursement.currency,
      status: reimbursement.status,
    });

    const approvers = await prisma.user.findMany({ where: { role: { in: ["APPROVER", "ADMIN"] } }, select: { id: true } });
    await Promise.all(
      approvers.map((a) =>
        notify(a.id, "REIMBURSEMENT_SUBMITTED", "Reimbursement submitted",
          `${req.user!.name} submitted a reimbursement of ${body.amount} ${body.currency} for "${travel.request.title}".`)
      )
    );

    res.status(201).json({
      reimbursement: stripFilePaths(normalize(reimbursement)),
      duplicateWarnings: warnings,
    });
  } catch (e) {
    await Promise.all(
      files.map((f) => unlink(path.join(UPLOADS_DIR, f.filename)).catch(() => undefined))
    );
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
        travelRequest: {
          include: { request: { select: { id: true, title: true, status: true, createdById: true } } },
        },
      },
      orderBy: { submittedAt: "desc" },
    });
    const viewer = req.user!;
    res.json({
      reimbursements: stripFilePaths(
        reimbursements.map((r) => {
          const canSeePassport =
            viewer.role === "ADMIN" || r.travelRequest.request.createdById === viewer.id;
          return {
            ...r,
            amount: Number(r.amount),
            travelRequest: {
              ...r.travelRequest,
              passportNumber: canSeePassport
                ? r.travelRequest.passportNumber
                : maskPassport(r.travelRequest.passportNumber),
            },
            receipts: r.receipts.map((rc) => ({ ...rc, amount: Number(rc.amount) })),
          };
        })
      ),
    });
  } catch (e) {
    next(e);
  }
});

router.get("/duplicates", async (req, res, next) => {
  try {
    const receipts = await prisma.receipt.findMany({
      include: {
        reimbursement: { select: { id: true, requesterId: true } },
        request: { select: { id: true, createdById: true } },
      },
      orderBy: { date: "asc" },
    });
    const scoped =
      req.user!.role === "REQUESTER"
        ? receipts.filter(
            (r) =>
              r.reimbursement?.requesterId === req.user!.id ||
              r.request?.createdById === req.user!.id
          )
        : receipts;

    const pairs: Array<{ a: unknown; b: unknown }> = [];
    for (let i = 0; i < scoped.length; i++) {
      for (let j = i + 1; j < scoped.length; j++) {
        const a = scoped[i];
        const b = scoped[j];
        if (a.reimbursementId !== null && a.reimbursementId === b.reimbursementId) continue;
        if (isDuplicate(
          { vendor: a.vendor, amount: Number(a.amount), date: a.date },
          { vendor: b.vendor, amount: Number(b.amount), date: b.date }
        )) {
          pairs.push({ a: { ...a, amount: Number(a.amount) }, b: { ...b, amount: Number(b.amount) } });
        }
      }
    }
    res.json({ duplicates: stripFilePaths(pairs) });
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
      travelRequest: {
        include: { request: { select: { id: true, title: true, status: true, createdById: true } } },
      },
    },
  });
  if (!reimbursement) throw new AppError(404, "Reimbursement not found");

  const updated = await prisma.$transaction(async (tx) => {
    const { count } = await tx.reimbursement.updateMany({
      where: { id, status: "SUBMITTED" },
      data: { status: decision },
    });
    if (count === 0) {
      throw new AppError(409, "Reimbursement decision already recorded - refresh and try again");
    }
    return tx.reimbursement.findUniqueOrThrow({
      where: { id },
      include: {
        receipts: true,
        requester: { select: { id: true, name: true } },
        travelRequest: {
          include: { request: { select: { id: true, title: true, status: true, createdById: true } } },
        },
      },
    });
  });

  const approved = decision === "APPROVED";
  await recordAudit(
    decider,
    approved ? "reimbursement.approved" : "reimbursement.rejected",
    "Reimbursement",
    id,
    {
      travelRequestId: reimbursement.travelRequestId,
      requestId: reimbursement.travelRequest.request.id,
      amount: Number(reimbursement.amount),
      currency: reimbursement.currency,
      before: { status: "SUBMITTED" },
      after: { status: decision },
      comment: comment ?? null,
    }
  );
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

  const canSeePassport =
    decider.role === "ADMIN" || updated.travelRequest.request.createdById === decider.id;
  const masked = {
    ...updated,
    travelRequest: {
      ...updated.travelRequest,
      passportNumber: canSeePassport
        ? updated.travelRequest.passportNumber
        : maskPassport(updated.travelRequest.passportNumber),
    },
  };

  return stripFilePaths(normalize(masked));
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

router.post("/:id/pay", requireRole("ADMIN"), async (req, res, next) => {
  try {
    const id = String(req.params.id);
    const reimbursement = await prisma.reimbursement.findUnique({
      where: { id },
      include: {
        receipts: true,
        requester: { select: { id: true, name: true } },
        travelRequest: {
          include: { request: { select: { id: true, title: true, status: true, createdById: true } } },
        },
      },
    });
    if (!reimbursement) throw new AppError(404, "Reimbursement not found");

    const updated = await prisma.$transaction(async (tx) => {
      const { count } = await tx.reimbursement.updateMany({
        where: { id, status: "APPROVED" },
        data: { status: "PAID" },
      });
      if (count === 0) {
        throw new AppError(409, "Reimbursement is not approved for payment");
      }
      return tx.reimbursement.findUniqueOrThrow({
        where: { id },
        include: {
          receipts: true,
          requester: { select: { id: true, name: true } },
          travelRequest: {
            include: { request: { select: { id: true, title: true, status: true, createdById: true } } },
          },
        },
      });
    });

    await recordAudit(req.user!, "reimbursement.paid", "Reimbursement", id, {
      travelRequestId: reimbursement.travelRequestId,
      requestId: reimbursement.travelRequest.request.id,
      amount: Number(reimbursement.amount),
      currency: reimbursement.currency,
      before: { status: "APPROVED" },
      after: { status: "PAID" },
    });

    await notify(
      reimbursement.requesterId,
      "PAID",
      "Reimbursement paid",
      `Your reimbursement of ${Number(reimbursement.amount)} ${reimbursement.currency} for "${reimbursement.travelRequest.request.title}" has been marked as paid.`
    );

    const canSeePassport =
      req.user!.role === "ADMIN" || updated.travelRequest.request.createdById === req.user!.id;
    const masked = {
      ...updated,
      travelRequest: {
        ...updated.travelRequest,
        passportNumber: canSeePassport
          ? updated.travelRequest.passportNumber
          : maskPassport(updated.travelRequest.passportNumber),
      },
    };

    res.json({ reimbursement: stripFilePaths(normalize(masked)) });
  } catch (e) {
    next(e);
  }
});

export default router;