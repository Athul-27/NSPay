import { RATES_TO_INR, toInrWithRates } from "../lib/rates.js";

export interface RollupInput {
  projectId: string | null;
  amount: number;
  currency: string;
  amountInr?: number | null;
  status: string;
  createdAt: Date;
}

export type RollupResult = {
  projects: Array<{
    projectId: string;
    totalInr: number;
    count: number;
    currentMonthInr: number;
    months: Array<{ month: string; inr: number }>;
  }>;
  totalInr: number;
  currentMonthInr: number;
};

const EXCLUDED_STATUSES = new Set(["REJECTED", "DRAFT", "CANCELLED"]);

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function buildRollup(
  requests: RollupInput[],
  now: Date,
  rates: Record<string, number> = RATES_TO_INR
): RollupResult {
  const currentMonth = now.toISOString().slice(0, 7);
  const byProject = new Map<
    string,
    { inr: number; count: number; months: Map<string, number> }
  >();

  for (const item of requests) {
    if (item.projectId === null) continue;
    if (EXCLUDED_STATUSES.has(item.status)) continue;
    const inr = item.amountInr ?? toInrWithRates(item.amount, item.currency, rates);
    const month = item.createdAt.toISOString().slice(0, 7);
    let entry = byProject.get(item.projectId);
    if (!entry) {
      entry = { inr: 0, count: 0, months: new Map() };
      byProject.set(item.projectId, entry);
    }
    entry.inr += inr;
    entry.count += 1;
    entry.months.set(month, (entry.months.get(month) ?? 0) + inr);
  }

  const projects = [...byProject.entries()].map(([projectId, entry]) => {
    const months = [...entry.months.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, inr]) => ({ month, inr: round2(inr) }));
    return {
      projectId,
      totalInr: round2(entry.inr),
      count: entry.count,
      currentMonthInr: round2(entry.months.get(currentMonth) ?? 0),
      months,
    };
  });

  projects.sort((a, b) => b.totalInr - a.totalInr);

  return {
    projects,
    totalInr: round2(projects.reduce((sum, p) => sum + p.totalInr, 0)),
    currentMonthInr: round2(
      projects.reduce((sum, p) => sum + p.currentMonthInr, 0)
    ),
  };
}