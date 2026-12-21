import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { requireAuth } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { buildRollup } from "../services/rollup.js";

const router = Router();
router.use(requireAuth);

const rollupQuerySchema = z.object({
  query: z.object({
    department: z.string().optional(),
    projectId: z.string().optional(),
    status: z
      .enum(["DRAFT", "PENDING", "APPROVED", "REJECTED", "PAID"])
      .optional(),
    from: z.string().optional(),
    to: z.string().optional(),
  }),
});

router.get("/rollup", validate(rollupQuerySchema), async (req, res, next) => {
  try {
    const { query } = req.validated as {
      query: z.infer<typeof rollupQuerySchema>["query"];
    };
    const rows = await prisma.purchaseRequest.findMany({
      where: {
        projectId: { not: null },
        status: { in: ["PENDING", "APPROVED", "PAID"] },
        ...(req.user!.role === "REQUESTER" ? { createdById: req.user!.id } : {}),
        ...(query.department
          ? { department: { equals: query.department, mode: "insensitive" } }
          : {}),
        ...(query.projectId ? { projectId: { equals: query.projectId } } : {}),
        ...(query.status ? { status: { in: [query.status] } } : {}),
        ...(query.from || query.to
          ? {
              createdAt: {
                ...(query.from ? { gte: new Date(query.from) } : {}),
                ...(query.to ? { lte: new Date(query.to) } : {}),
              },
            }
          : {}),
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