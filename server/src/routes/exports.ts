import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { requireAuth } from "../middleware/auth.js";
import { buildRequestWhere } from "./requests.js";
import { fetchRates, toInrWithRates } from "../lib/rates.js";
import { formFieldColumns } from "../lib/dynamicForms.js";
import { buildXlsx, buildPdf, type ExportRow } from "../services/export.js";

const router = Router();
router.use(requireAuth);

async function getRows(query: Record<string, string | undefined>): Promise<ExportRow[]> {
  const [requests, rates] = await Promise.all([
    prisma.purchaseRequest.findMany({
      where: buildRequestWhere(
        { id: String((query as Record<string, unknown>).__userId ?? ""), role: String((query as Record<string, unknown>).__role ?? "REQUESTER") },
        query
      ),
      include: {
        createdBy: { select: { name: true } },
        approvalSteps: {
          orderBy: { stepOrder: "asc" },
          select: { template: { select: { formFields: true } } },
        },
      },
      orderBy: { createdAt: "desc" },
    }),
    fetchRates(),
  ]);
  return requests.map((r) => ({
    id: r.id,
    title: r.title,
    type: r.type,
    department: r.department,
    amount: Number(r.amount),
    currency: r.currency,
    amountInr: toInrWithRates(Number(r.amount), r.currency, rates),
    status: r.status,
    projectId: r.projectId,
    createdAt: r.createdAt,
    createdBy: r.createdBy.name,
    formFields: formFieldColumns(r.approvalSteps[0]?.template?.formFields),
    formResponses: (r.formResponses ?? null) as Record<string, unknown> | null,
  }));
}

router.get("/requests.xlsx", async (req, res, next) => {
  try {
    const query = req.query as Record<string, string | undefined>;
    const rows = await getRows({ ...query, __userId: req.user!.id, __role: req.user!.role });
    const buf = await buildXlsx(rows);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="purchase-requests-${Date.now()}.xlsx"`);
    res.send(buf);
  } catch (e) {
    next(e);
  }
});

router.get("/requests.pdf", async (req, res, next) => {
  try {
    const query = req.query as Record<string, string | undefined>;
    const rows = await getRows({ ...query, __userId: req.user!.id, __role: req.user!.role });
    const buf = await buildPdf(rows);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="purchase-requests-${Date.now()}.pdf"`);
    res.send(buf);
  } catch (e) {
    next(e);
  }
});

export default router;