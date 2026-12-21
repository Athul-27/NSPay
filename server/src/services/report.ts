export interface ReportRequestRow {
  status: string;
  amountUsd: number;
  createdAt: Date;
}

export interface ReportReimbursementRow {
  status: string;
  amountUsd: number;
  submittedAt: Date;
  travelCreatedAt: Date | null;
}

export interface ReportTravelReimbursementRow {
  status: string;
  amountUsd: number;
}

export interface ReportTravelRow {
  estimatedCostUsd: number | null;
  reimbursements: ReportTravelReimbursementRow[];
}

export interface ReportInput {
  requests: ReportRequestRow[];
  reimbursements: ReportReimbursementRow[];
  travel: ReportTravelRow[];
}

export interface ReportResult {
  companyPaidUsd: number;
  employeePaidUsd: number;
  approvedAwaitingUsd: number;
  pendingUsd: number;
  travel: {
    estimatedUsd: number;
    actualUsd: number;
    variancePct: number | null;
  };
  months: Array<{ month: string; companyPaidUsd: number; employeePaidUsd: number }>;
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

  const months = new Map<string, { companyPaidUsd: number; employeePaidUsd: number }>();

  for (const row of input.requests) {
    if (row.status === "PAID") {
      companyPaid += row.amountUsd;
      const key = monthKey(row.createdAt);
      const entry = months.get(key) ?? { companyPaidUsd: 0, employeePaidUsd: 0 };
      entry.companyPaidUsd += row.amountUsd;
      months.set(key, entry);
    } else if (row.status === "PENDING" || row.status === "APPROVED") {
      pending += row.amountUsd;
    }
  }

  for (const row of input.reimbursements) {
    if (row.status === "PAID") {
      employeePaid += row.amountUsd;
      const key = monthKey(row.travelCreatedAt ?? row.submittedAt);
      const entry = months.get(key) ?? { companyPaidUsd: 0, employeePaidUsd: 0 };
      entry.employeePaidUsd += row.amountUsd;
      months.set(key, entry);
    } else if (row.status === "APPROVED") {
      approvedAwaiting += row.amountUsd;
    }
  }

  let estimatedUsd = 0;
  let actualUsd = 0;
  for (const row of input.travel) {
    const qualifying = row.reimbursements.filter(
      (r) => r.status === "APPROVED" || r.status === "PAID"
    );
    if (qualifying.length === 0) continue;
    if (row.estimatedCostUsd !== null) estimatedUsd += row.estimatedCostUsd;
    for (const r of qualifying) actualUsd += r.amountUsd;
  }

  let variancePct: number | null = null;
  if (estimatedUsd > 0) {
    variancePct = Math.round(((actualUsd - estimatedUsd) / estimatedUsd) * 1000) / 10;
  }

  const monthsSorted = [...months.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, entry]) => ({
      month,
      companyPaidUsd: round2(entry.companyPaidUsd),
      employeePaidUsd: round2(entry.employeePaidUsd),
    }));

  return {
    companyPaidUsd: round2(companyPaid),
    employeePaidUsd: round2(employeePaid),
    approvedAwaitingUsd: round2(approvedAwaiting),
    pendingUsd: round2(pending),
    travel: {
      estimatedUsd: round2(estimatedUsd),
      actualUsd: round2(actualUsd),
      variancePct,
    },
    months: monthsSorted,
  };
}