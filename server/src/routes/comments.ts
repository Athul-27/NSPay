import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { AppError } from "../lib/errors.js";
import { requireAuth } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { recordAudit } from "../services/audit.js";

const router = Router();
router.use(requireAuth);

const createSchema = z.object({
  body: z.object({
    body: z.string().min(1).max(2000),
  }),
});

async function assertCanViewRequest(id: string, userId: string, role: string) {
  const request = await prisma.purchaseRequest.findUnique({
    where: { id },
    include: {
      approvalSteps: { select: { approverId: true } },
    },
  });
  if (!request) throw new AppError(404, "Request not found");
  const isOwner = request.createdById === userId;
  const isStepApprover = request.approvalSteps.some((s) => s.approverId === userId);
  if (!isOwner && !isStepApprover && role !== "ADMIN") {
    throw new AppError(403, "Access denied");
  }
  return request;
}

function serializeComment(comment: {
  id: string;
  body: string;
  createdAt: Date;
  author: { id: string; name: string; email: string } | null;
}) {
  return {
    id: comment.id,
    body: comment.body,
    createdAt: comment.createdAt,
    author: comment.author,
  };
}

router.get("/:id/comments", async (req, res, next) => {
  try {
    const id = String(req.params.id);
    await assertCanViewRequest(id, req.user!.id, req.user!.role);
    const comments = await prisma.comment.findMany({
      where: { requestId: id },
      include: { author: { select: { id: true, name: true, email: true } } },
      orderBy: { createdAt: "asc" },
    });
    res.json({ comments: comments.map(serializeComment) });
  } catch (e) {
    next(e);
  }
});

router.post("/:id/comments", validate(createSchema), async (req, res, next) => {
  try {
    const id = String(req.params.id);
    await assertCanViewRequest(id, req.user!.id, req.user!.role);
    const { body } = req.validated as { body: z.infer<typeof createSchema>["body"] };
    const comment = await prisma.comment.create({
      data: {
        requestId: id,
        authorId: req.user!.id,
        body: body.body,
      },
      include: { author: { select: { id: true, name: true, email: true } } },
    });
    await recordAudit(req.user!, "request.commented", "PurchaseRequest", id, {
      commentId: comment.id,
    });
    res.status(201).json({ comment: serializeComment(comment) });
  } catch (e) {
    next(e);
  }
});

export default router;
