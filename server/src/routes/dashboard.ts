import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { fetchRates, snapshotUsd } from "../lib/rates.js";
import { requireAuth } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { buildRollup } from "../services/rollup.js";
import { buildReport } from "../services/report.js";

const router = Router();
router.use(requireAuth);

const rollupQuerySchema = z.object({
  query: z.object({
    department: z.string().optional(),
    projectId: z.string().optional(),
    status: z
      .enum(["DRAFT", "PENDING", "APPROVED", "REJECTED", "PAID", "CANCELLED"])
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
    const [rows, rates] = await Promise.all([
      prisma.purchaseRequest.findMany({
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
          amountUsd: true,
          status: true,
          createdAt: true,
        },
      }),
      fetchRates(),
    ]);
    res.json(
      buildRollup(
        rows.map((row) => ({
          projectId: row.projectId,
          amount: Number(row.amount),
          currency: row.currency,
          amountUsd: row.amountUsd === null ? null : Number(row.amountUsd),
          status: row.status,
          createdAt: row.createdAt,
        })),
        new Date(),
        rates
      )
    );
  } catch (e) {
    next(e);
  }
});

const reportQuerySchema = z.object({
  query: z.object({
    department: z.string().optional(),
    projectId: z.string().optional(),
    from: z.string().optional(),
    to: z.string().optional(),
  }),
});

router.get("/report", validate(reportQuerySchema), async (req, res, next) => {
  try {
    const { query } = req.validated as {
      query: z.infer<typeof reportQuerySchema>["query"];
    };
    const isRequester = req.user!.role === "REQUESTER";

    const dateFilter: Record<string, Date> = {};
    if (query.from) dateFilter.gte = new Date(query.from);
    if (query.to) dateFilter.lte = new Date(query.to);
    const hasDateFilter = Object.keys(dateFilter).length > 0;

    const travelRequestIs: Record<string, unknown> = {};
    if (isRequester) travelRequestIs.createdById = req.user!.id;
    if (query.department) {
      travelRequestIs.department = { equals: query.department, mode: "insensitive" };
    }
    if (query.projectId) travelRequestIs.projectId = { equals: query.projectId };
    if (hasDateFilter) travelRequestIs.createdAt = dateFilter;

    const reimbRequestIs: Record<string, unknown> = {};
    if (query.department) {
      reimbRequestIs.department = { equals: query.department, mode: "insensitive" };
    }
    if (query.projectId) reimbRequestIs.projectId = { equals: query.projectId };

    const [requests, reimbursements, travel, rates] = await Promise.all([
      prisma.purchaseRequest.findMany({
        where: {
          ...(isRequester ? { createdById: req.user!.id } : {}),
          ...(query.department
            ? { department: { equals: query.department, mode: "insensitive" } }
            : {}),
          ...(query.projectId ? { projectId: { equals: query.projectId } } : {}),
          ...(hasDateFilter ? { createdAt: dateFilter } : {}),
        },
        select: { status: true, amount: true, currency: true, amountUsd: true, createdAt: true },
      }),
      prisma.reimbursement.findMany({
        where: {
          ...(isRequester ? { requesterId: req.user!.id } : {}),
          ...(hasDateFilter ? { submittedAt: dateFilter } : {}),
          ...(Object.keys(reimbRequestIs).length > 0
            ? { travelRequest: { request: { is: reimbRequestIs } } }
            : {}),
        },
        select: {
          status: true,
          amount: true,
          currency: true,
          amountUsd: true,
          submittedAt: true,
          travelRequest: { select: { request: { select: { createdAt: true } } } },
        },
      }),
      prisma.travelRequest.findMany({
        where: {
          reimbursements: { some: {} },
          ...(Object.keys(travelRequestIs).length > 0 ? { request: { is: travelRequestIs } } : {}),
        },
        select: {
          estimatedCost: true,
          currency: true,
          estimatedCostUsd: true,
          reimbursements: {
            select: { status: true, amount: true, currency: true, amountUsd: true },
          },
        },
      }),
      fetchRates(),
    ]);

    const report = buildReport(
      {
        requests: requests.map((r) => ({
          status: r.status,
          amountUsd: snapshotUsd(r.amountUsd, Number(r.amount), r.currency, rates),
          createdAt: r.createdAt,
        })),
        reimbursements: reimbursements.map((r) => ({
          status: r.status,
          amountUsd: snapshotUsd(r.amountUsd, Number(r.amount), r.currency, rates),
          submittedAt: r.submittedAt,
          travelCreatedAt: r.travelRequest.request.createdAt,
        })),
        travel: travel.map((t) => ({
          estimatedCostUsd:
            t.estimatedCost === null
              ? null
              : snapshotUsd(t.estimatedCostUsd, Number(t.estimatedCost), t.currency, rates),
          reimbursements: t.reimbursements.map((r) => ({
            status: r.status,
            amountUsd: snapshotUsd(r.amountUsd, Number(r.amount), r.currency, rates),
          })),
        })),
      },
      new Date()
    );
    res.json(report);
  } catch (e) {
    next(e);
  }
});

export default router;