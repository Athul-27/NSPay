import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { AppError } from "../lib/errors.js";
import { SUPPORTED_CURRENCIES } from "../lib/rates.js";
import { normalize } from "../lib/serialize.js";
import { maskRequestPassport, maskRequestsPassport, stripFilePaths } from "../lib/redact.js";
import { requireAuth } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { createAndSubmitRequest } from "../services/lifecycle.js";
import { buildRequestWhere } from "./requests.js";

const router = Router();
router.use(requireAuth);

const currencyEnum = z.enum(SUPPORTED_CURRENCIES as [string, ...string[]]);

const travelSchema = z.object({
  body: z
    .object({
      title: z.string().min(3).max(140),
      description: z.string().min(3).max(4000),
      amount: z.number().positive().max(100_000_000),
      currency: currencyEnum,
      projectId: z.string().max(60).nullish(),
      department: z.string().min(2).max(80),
      origin: z.string().min(2).max(120),
      destination: z.string().min(2).max(120),
      domestic: z.boolean(),
      departDate: z.string().min(4),
      returnDate: z.string().min(4),
      travelers: z.number().int().min(1).max(100),
      estimatedCost: z.number().positive().optional(),
      passportNumber: z.string().min(2).max(40).optional(),
      visaRequired: z.boolean().optional(),
      budgetOverride: z.boolean().optional(),
      overrideReason: z.string().max(1000).optional(),
    })
    .refine((b) => new Date(b.returnDate) > new Date(b.departDate), {
      message: "returnDate must be after departDate",
      path: ["returnDate"],
    })
    .refine((b) => b.domestic !== false || Boolean(b.passportNumber), {
      message: "passportNumber is required for international travel",
      path: ["passportNumber"],
    }),
});

router.post("/", validate(travelSchema), async (req, res, next) => {
  try {
    const { body } = req.validated as { body: z.infer<typeof travelSchema>["body"] };
    const { request, duplicateWarnings } = await createAndSubmitRequest(
      {
        type: "TRAVEL",
        title: body.title,
        description: body.description,
        amount: body.amount,
        currency: body.currency,
        projectId: body.projectId ?? null,
        department: body.department,
        travel: {
          origin: body.origin,
          destination: body.destination,
          domestic: body.domestic,
          departDate: body.departDate,
          returnDate: body.returnDate,
          travelers: body.travelers,
          estimatedCost: body.estimatedCost,
          currency: body.currency,
          passportNumber: body.passportNumber ?? null,
          visaRequired: body.visaRequired ?? false,
        },
        budgetOverride: body.budgetOverride,
        overrideReason: body.overrideReason,
      },
      req.user!
    );
    res.status(201).json({
      request: stripFilePaths(normalize(maskRequestPassport(request, req.user!))),
      duplicateWarnings,
    });
  } catch (e) {
    next(e);
  }
});

router.get("/", async (req, res, next) => {
  try {
    const query = req.query as Record<string, string | undefined>;
    const where = buildRequestWhere(req.user!, { ...query, type: "TRAVEL" });
    const requests = await prisma.purchaseRequest.findMany({
      where,
      include: {
        createdBy: { select: { id: true, name: true, email: true } },
        travelRequest: {
          include: {
            reimbursements: { include: { receipts: true } },
          },
        },
        approvalSteps: {
          orderBy: { stepOrder: "asc" },
          include: {
            approver: { select: { id: true, name: true } },
            template: { select: { id: true, name: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });
    res.json({ requests: stripFilePaths(normalize(maskRequestsPassport(requests, req.user!))) });
  } catch (e) {
    next(e);
  }
});

export default router;