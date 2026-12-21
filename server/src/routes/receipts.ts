import { Router } from "express";
import path from "node:path";
import { existsSync } from "node:fs";
import { prisma } from "../lib/prisma.js";
import { AppError } from "../lib/errors.js";
import { UPLOADS_DIR } from "../lib/paths.js";
import { requireAuth } from "../middleware/auth.js";

const router = Router();
router.use(requireAuth);

router.get("/:id/file", async (req, res, next) => {
  try {
    const receipt = await prisma.receipt.findUnique({
      where: { id: String(req.params.id) },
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

    const user = req.user!;
    const allowed =
      user.role === "ADMIN" ||
      receipt.request?.createdById === user.id ||
      (receipt.request?.approvalSteps.some((step) => step.approverId === user.id) ?? false) ||
      receipt.reimbursement?.requesterId === user.id;
    if (!allowed) throw new AppError(403, "Access denied");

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

export default router;