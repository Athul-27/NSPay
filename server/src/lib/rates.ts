import type { Prisma } from "@prisma/client";

export const RATES_TO_INR: Record<string, number> = {
  INR: 1,
  USD: 83.33,
  EUR: 90.09,
  GBP: 105.83,
  JPY: 0.08,
  SGD: 64.94,
  AED: 22.68,
  AUD: 65.15,
  CAD: 68.49,
};

export const SUPPORTED_CURRENCIES = Object.keys(RATES_TO_INR);

const RATE_CACHE_TTL_MS = 60_000;

let rateCache: { rates: Record<string, number>; fetchedAt: number } | null = null;

export function mergeRateMaps(
  defaults: Record<string, number>,
  dbRows: Array<{ currency: string; rateToInr: Prisma.Decimal | number | string }>
): Record<string, number> {
  const merged: Record<string, number> = { ...defaults };
  for (const row of dbRows) {
    const rate = Number(row.rateToInr.toString());
    if (Number.isFinite(rate)) {
      merged[row.currency.toUpperCase()] = rate;
    }
  }
  return merged;
}

export function toInrWithRates(
  amount: number,
  currency: string,
  rates: Record<string, number>
): number {
  const rate = rates[currency.toUpperCase()];
  if (rate === undefined) {
    throw new Error(`Unsupported currency: ${currency}`);
  }
  return Math.round(amount * rate * 100) / 100;
}

export function snapshotInr(
  storedInr: Prisma.Decimal | number | string | null,
  amount: number,
  currency: string,
  rates: Record<string, number>
): number {
  return storedInr !== null ? Number(storedInr) : toInrWithRates(amount, currency, rates);
}

export function toInr(amount: number, currency: string): number {
  return toInrWithRates(amount, currency, RATES_TO_INR);
}

export function convert(amount: number, from: string, to: string): number {
  return Math.round((toInr(amount, from) / (RATES_TO_INR[to.toUpperCase()] as number)) * 100) / 100;
}

export function invalidateRateCache(): void {
  rateCache = null;
}

export async function fetchRates(): Promise<Record<string, number>> {
  if (rateCache !== null && Date.now() - rateCache.fetchedAt < RATE_CACHE_TTL_MS) {
    return rateCache.rates;
  }
  const { prisma } = await import("./prisma.js");
  const rows = await prisma.rate.findMany();
  const rates = mergeRateMaps(RATES_TO_INR, rows);
  rateCache = { rates, fetchedAt: Date.now() };
  return rates;
}

export async function toInrAsync(amount: number, currency: string): Promise<number> {
  const rates = await fetchRates();
  return toInrWithRates(amount, currency, rates);
}
