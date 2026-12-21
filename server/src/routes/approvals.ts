import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { requireAuth, requireRole } from "../middleware/auth.js";
import { normalize } from "../lib/serialize.js";
import { isOverdue } from "../services/approval.js";
import { decideRequest } from "../services/lifecycle.js";
import { validate } from "../middleware/validate.js";

const router = Router();
router.use(requireAuth, requireRole("APPROVER", "ADMIN"));

const bulkDecideSchema = z.object({
  body: z.object({
    requestIds: z.array(z.string().min(1)).min(1),
    decision: z.enum(["APPROVE", "REJECT"]),
    comment: z.string().max(1000).optional(),
  }),
});

router.post("/bulk-decide", validate(bulkDecideSchema), async (req, res, next) => {
  try {
    const { body } = req.validated as {
      body: z.infer<typeof bulkDecideSchema>["body"];
    };
    const status = body.decision === "APPROVE" ? "APPROVED" : "REJECTED";
    const results: Array<
      { requestId: string; ok: true } | { requestId: string; ok: false; error: string }
    > = [];
    for (const requestId of body.requestIds) {
      try {
        await decideRequest(requestId, req.user!, status, body.comment);
        results.push({ requestId, ok: true });
      } catch (e) {
        results.push({
          requestId,
          ok: false,
          error: e instanceof Error ? e.message : "Internal server error",
        });
      }
    }
    res.json({ results });
  } catch (e) {
    next(e);
  }
});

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
    const now = new Date();
    res.json({
      requests: normalize(
        requests.map((r) => {
          const myStep = r.approvalSteps.find(
            (s) => s.approverId === req.user!.id && s.status === "PENDING"
          );
          return {
            ...r,
            myStepOrder: myStep?.stepOrder ?? null,
            dueAt: myStep?.dueAt ?? null,
            overdue: myStep ? isOverdue(myStep.dueAt, myStep.status, now) : false,
            approvalSteps: r.approvalSteps.map((s) => ({
              ...s,
              overdue: isOverdue(s.dueAt, s.status, now),
            })),
          };
        })
      ),
    });
  } catch (e) {
    next(e);
  }
});

export default router;
