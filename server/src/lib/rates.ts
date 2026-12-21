import type { Prisma } from "@prisma/client";

export const RATES_TO_USD: Record<string, number> = {
  USD: 1,
  INR: 0.012,
  EUR: 1.08,
  GBP: 1.27,
  JPY: 0.0067,
  SGD: 0.78,
  AED: 0.27,
  AUD: 0.66,
  CAD: 0.73,
};

export const SUPPORTED_CURRENCIES = Object.keys(RATES_TO_USD);

const RATE_CACHE_TTL_MS = 60_000;

let rateCache: { rates: Record<string, number>; fetchedAt: number } | null = null;

export function mergeRateMaps(
  defaults: Record<string, number>,
  dbRows: Array<{ currency: string; rateToUsd: Prisma.Decimal | number | string }>
): Record<string, number> {
  const merged: Record<string, number> = { ...defaults };
  for (const row of dbRows) {
    const rate = Number(row.rateToUsd.toString());
    if (Number.isFinite(rate)) {
      merged[row.currency.toUpperCase()] = rate;
    }
  }
  return merged;
}

export function toUsdWithRates(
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

export function snapshotUsd(
  storedUsd: Prisma.Decimal | number | string | null,
  amount: number,
  currency: string,
  rates: Record<string, number>
): number {
  return storedUsd !== null ? Number(storedUsd) : toUsdWithRates(amount, currency, rates);
}

export function toUsd(amount: number, currency: string): number {
  return toUsdWithRates(amount, currency, RATES_TO_USD);
}

export function convert(amount: number, from: string, to: string): number {
  return Math.round((toUsd(amount, from) / (RATES_TO_USD[to.toUpperCase()] as number)) * 100) / 100;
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
  const rates = mergeRateMaps(RATES_TO_USD, rows);
  rateCache = { rates, fetchedAt: Date.now() };
  return rates;
}

export async function toUsdAsync(amount: number, currency: string): Promise<number> {
  const rates = await fetchRates();
  return toUsdWithRates(amount, currency, rates);
}