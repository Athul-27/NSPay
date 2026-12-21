import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { requireAuth } from "../middleware/auth.js";

const router = Router();
router.use(requireAuth);

router.get("/", async (_req, res, next) => {
  try {
    const projects = await prisma.projectBudget.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
    });
    res.json({
      projects: projects.map((p) => ({
        projectId: p.projectId,
        name: p.name,
        monthlyLimitInr: Number(p.monthlyLimitInr),
      })),
    });
  } catch (e) {
    next(e);
  }
});

export default router;