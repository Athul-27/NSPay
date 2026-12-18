import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { requireAuth } from "../middleware/auth.js";
import { buildRollup } from "../services/rollup.js";

const router = Router();
router.use(requireAuth);

router.get("/rollup", async (req, res, next) => {
  try {
    const rows = await prisma.purchaseRequest.findMany({
      where: {
        projectId: { not: null },
        status: { in: ["PENDING", "APPROVED", "PAID"] },
        ...(req.user!.role === "REQUESTER" ? { createdById: req.user!.id } : {}),
      },
      select: {
        projectId: true,
        amount: true,
        currency: true,
        status: true,
        createdAt: true,
      },
    });
    res.json(
      buildRollup(
        rows.map((row) => ({
          projectId: row.projectId,
          amount: Number(row.amount),
          currency: row.currency,
          status: row.status,
          createdAt: row.createdAt,
        })),
        new Date()
      )
    );
  } catch (e) {
    next(e);
  }
});

export default router;