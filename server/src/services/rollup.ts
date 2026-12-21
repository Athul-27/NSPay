import { RATES_TO_USD, toUsdWithRates } from "../lib/rates.js";

export interface RollupInput {
  projectId: string | null;
  amount: number;
  currency: string;
  amountUsd?: number | null;
  status: string;
  createdAt: Date;
}

export type RollupResult = {
  projects: Array<{
    projectId: string;
    totalUsd: number;
    count: number;
    currentMonthUsd: number;
    months: Array<{ month: string; usd: number }>;
  }>;
  totalUsd: number;
  currentMonthUsd: number;
};

const EXCLUDED_STATUSES = new Set(["REJECTED", "DRAFT", "CANCELLED"]);

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function buildRollup(
  requests: RollupInput[],
  now: Date,
  rates: Record<string, number> = RATES_TO_USD
): RollupResult {
  const currentMonth = now.toISOString().slice(0, 7);
  const byProject = new Map<
    string,
    { usd: number; count: number; months: Map<string, number> }
  >();

  for (const item of requests) {
    if (item.projectId === null) continue;
    if (EXCLUDED_STATUSES.has(item.status)) continue;
    const usd = item.amountUsd ?? toUsdWithRates(item.amount, item.currency, rates);
    const month = item.createdAt.toISOString().slice(0, 7);
    let entry = byProject.get(item.projectId);
    if (!entry) {
      entry = { usd: 0, count: 0, months: new Map() };
      byProject.set(item.projectId, entry);
    }
    entry.usd += usd;
    entry.count += 1;
    entry.months.set(month, (entry.months.get(month) ?? 0) + usd);
  }

  const projects = [...byProject.entries()].map(([projectId, entry]) => {
    const months = [...entry.months.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, usd]) => ({ month, usd: round2(usd) }));
    return {
      projectId,
      totalUsd: round2(entry.usd),
      count: entry.count,
      currentMonthUsd: round2(entry.months.get(currentMonth) ?? 0),
      months,
    };
  });

  projects.sort((a, b) => b.totalUsd - a.totalUsd);

  return {
    projects,
    totalUsd: round2(projects.reduce((sum, p) => sum + p.totalUsd, 0)),
    currentMonthUsd: round2(
      projects.reduce((sum, p) => sum + p.currentMonthUsd, 0)
    ),
  };
}