import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { normalize } from "../lib/serialize.js";

const router = Router();
router.use(requireAuth, requireRole("APPROVER", "ADMIN"));

router.get("/pending", async (req, res, next) => {
  try {
    const requests = await prisma.purchaseRequest.findMany({
      where: {
        status: "PENDING",
        approvalSteps: {
          some: { approverId: req.user!.id, status: "PENDING" },
        },
      },
      include: {
        createdBy: { select: { id: true, name: true, email: true, department: true } },
        approvalSteps: {
          orderBy: { stepOrder: "asc" },
          include: {
            approver: { select: { id: true, name: true } },
            template: { select: { id: true, name: true } },
          },
        },
      },
      orderBy: { updatedAt: "desc" },
    });
    res.json({
      requests: normalize(
        requests.map((r) => {
          const myStep = r.approvalSteps.find(
            (s) => s.approverId === req.user!.id && s.status === "PENDING"
          );
          return { ...r, myStepOrder: myStep?.stepOrder ?? null };
        })
      ),
    });
  } catch (e) {
    next(e);
  }
});

export default router;