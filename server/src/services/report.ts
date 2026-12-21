export interface ReportRequestRow {
  status: string;
  amountInr: number;
  createdAt: Date;
}

export interface ReportReimbursementRow {
  status: string;
  amountInr: number;
  submittedAt: Date;
  travelCreatedAt: Date | null;
}

export interface ReportTravelReimbursementRow {
  status: string;
  amountInr: number;
}

export interface ReportTravelRow {
  estimatedCostInr: number | null;
  reimbursements: ReportTravelReimbursementRow[];
}

export interface ReportInput {
  requests: ReportRequestRow[];
  reimbursements: ReportReimbursementRow[];
  travel: ReportTravelRow[];
}

export interface ReportResult {
  companyPaidInr: number;
  employeePaidInr: number;
  approvedAwaitingInr: number;
  pendingInr: number;
  travel: {
    estimatedInr: number;
    actualInr: number;
    variancePct: number | null;
  };
  months: Array<{ month: string; companyPaidInr: number; employeePaidInr: number }>;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function monthKey(date: Date): string {
  return date.toISOString().slice(0, 7);
}

export function buildReport(input: ReportInput, _now: Date): ReportResult {
  let companyPaid = 0;
  let pending = 0;
  let employeePaid = 0;
  let approvedAwaiting = 0;

  const months = new Map<string, { companyPaidInr: number; employeePaidInr: number }>();

  for (const row of input.requests) {
    if (row.status === "PAID") {
      companyPaid += row.amountInr;
      const key = monthKey(row.createdAt);
      const entry = months.get(key) ?? { companyPaidInr: 0, employeePaidInr: 0 };
      entry.companyPaidInr += row.amountInr;
      months.set(key, entry);
    } else if (row.status === "PENDING" || row.status === "APPROVED") {
      pending += row.amountInr;
    }
  }

  for (const row of input.reimbursements) {
    if (row.status === "PAID") {
      employeePaid += row.amountInr;
      const key = monthKey(row.travelCreatedAt ?? row.submittedAt);
      const entry = months.get(key) ?? { companyPaidInr: 0, employeePaidInr: 0 };
      entry.employeePaidInr += row.amountInr;
      months.set(key, entry);
    } else if (row.status === "APPROVED") {
      approvedAwaiting += row.amountInr;
    }
  }

  let estimatedInr = 0;
  let actualInr = 0;
  for (const row of input.travel) {
    const qualifying = row.reimbursements.filter(
      (r) => r.status === "APPROVED" || r.status === "PAID"
    );
    if (qualifying.length === 0) continue;
    if (row.estimatedCostInr !== null) estimatedInr += row.estimatedCostInr;
    for (const r of qualifying) actualInr += r.amountInr;
  }

  let variancePct: number | null = null;
  if (estimatedInr > 0) {
    variancePct = Math.round(((actualInr - estimatedInr) / estimatedInr) * 1000) / 10;
  }

  const monthsSorted = [...months.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, entry]) => ({
      month,
      companyPaidInr: round2(entry.companyPaidInr),
      employeePaidInr: round2(entry.employeePaidInr),
    }));

  return {
    companyPaidInr: round2(companyPaid),
    employeePaidInr: round2(employeePaid),
    approvedAwaitingInr: round2(approvedAwaiting),
    pendingInr: round2(pending),
    travel: {
      estimatedInr: round2(estimatedInr),
      actualInr: round2(actualInr),
      variancePct,
    },
    months: monthsSorted,
  };
}