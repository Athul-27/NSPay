import { Router } from "express";
import path from "node:path";
import { existsSync } from "node:fs";
import { prisma } from "../lib/prisma.js";
import { AppError } from "../lib/errors.js";
import { UPLOADS_DIR } from "../lib/paths.js";
import { requireAuth, type AuthUser } from "../middleware/auth.js";
import { runOcrOnReceipt, type OcrParsed } from "../services/ocr.js";

const router = Router();
router.use(requireAuth);

const OCR_TIMEOUT_MS = 120_000;

async function loadVisibleReceipt(id: string, user: AuthUser) {
  const receipt = await prisma.receipt.findUnique({
    where: { id },
    include: {
      request: {
        select: {
          id: true,
          createdById: true,
          approvalSteps: { select: { approverId: true } },
        },
      },
      reimbursement: { select: { id: true, requesterId: true } },
    },
  });
  if (!receipt) throw new AppError(404, "Receipt not found");

  const allowed =
    user.role === "ADMIN" ||
    receipt.request?.createdById === user.id ||
    (receipt.request?.approvalSteps.some((step) => step.approverId === user.id) ?? false) ||
    receipt.reimbursement?.requesterId === user.id;
  if (!allowed) throw new AppError(403, "Access denied");

  return receipt;
}

router.get("/:id/file", async (req, res, next) => {
  try {
    const receipt = await loadVisibleReceipt(String(req.params.id), req.user!);

    const root = path.resolve(UPLOADS_DIR);
    const absolutePath = path.resolve(root, receipt.filePath);
    if (!absolutePath.startsWith(root + path.sep) || !existsSync(absolutePath)) {
      throw new AppError(404, "Receipt file not found");
    }

    const ext = path.extname(receipt.filePath);
    res.setHeader("Content-Disposition", `attachment; filename="receipt-${receipt.id}${ext}"`);
    res.sendFile(absolutePath, (err) => {
      if (err) next(err);
    });
  } catch (e) {
    next(e);
  }
});

router.post("/:id/ocr", async (req, res, next) => {
  try {
    const receipt = await loadVisibleReceipt(String(req.params.id), req.user!);

    let timer: NodeJS.Timeout | undefined;
    const timedOut = await Promise.race([
      runOcrOnReceipt(receipt.id).then(() => false),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(true), OCR_TIMEOUT_MS);
      }),
    ]);
    clearTimeout(timer);

    if (timedOut) {
      res.status(202).json({ status: "processing" });
      return;
    }

    const fresh = await prisma.receipt.findUnique({ where: { id: receipt.id } });
    res.status(200).json({ ocrStatus: fresh?.ocrStatus ?? null, ocr: fresh?.ocrData ?? null });
  } catch (e) {
    next(e);
  }
});

router.get("/:id/ocr", async (req, res, next) => {
  try {
    const receipt = await loadVisibleReceipt(String(req.params.id), req.user!);
    res.json({ ocrStatus: receipt.ocrStatus ?? null, ocr: receipt.ocrData ?? null });
  } catch (e) {
    next(e);
  }
});

router.post("/:id/ocr/apply", async (req, res, next) => {
  try {
    const receipt = await loadVisibleReceipt(String(req.params.id), req.user!);

    const ocrData = receipt.ocrData as { parsed?: OcrParsed } | null;
    const parsed = ocrData?.parsed;
    if (
      !parsed ||
      (parsed.amount == null && !parsed.currency && !parsed.date && !parsed.vendor)
    ) {
      throw new AppError(400, "No parsed OCR data to apply");
    }

    const data: {
      amount?: number;
      currency?: string;
      date?: Date;
      vendor?: string;
    } = {};
    if (parsed.amount != null) data.amount = parsed.amount;
    if (parsed.currency) data.currency = parsed.currency;
    if (parsed.date) data.date = new Date(parsed.date);
    if (parsed.vendor) data.vendor = parsed.vendor;

    const updated = await prisma.receipt.update({ where: { id: receipt.id }, data });
    res.json({ receipt: updated });
  } catch (e) {
    next(e);
  }
});

export default router;