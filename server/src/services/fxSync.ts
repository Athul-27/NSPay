import { prisma } from "../lib/prisma.js";
import { SUPPORTED_CURRENCIES, invalidateRateCache } from "../lib/rates.js";

export const FX_SYNC_INTERVAL_MS = 15 * 60 * 1000;
export const FX_RATES_URL = "https://open.er-api.com/v6/latest/INR";

export interface FxSyncResult {
  updated: string[];
  skipped: string[];
  failed?: boolean;
}

export function fxSyncEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = env.FX_SYNC_ENABLED;
  if (raw !== undefined && raw !== "") {
    return raw === "true" || raw === "1";
  }
  return env.NODE_ENV !== "production";
}

export function invertToInrRates(
  apiRates: Record<string, number>,
  base: "INR"
): Record<string, number> {
  if (base !== "INR") {
    throw new Error(`Unsupported base currency: ${base}`);
  }
  const result: Record<string, number> = { INR: 1 };
  for (const currency of SUPPORTED_CURRENCIES) {
    if (currency === "INR") continue;
    const raw = apiRates[currency];
    if (raw === undefined || raw === null) continue;
    const value = Number(raw);
    if (!Number.isFinite(value) || value <= 0) continue;
    result[currency] = 1 / value;
  }
  return result;
}

export async function syncFxRates(
  fetchFn: typeof fetch = globalThis.fetch
): Promise<FxSyncResult> {
  try {
    const response = await fetchFn(FX_RATES_URL);
    if (!response.ok) {
      throw new Error(`FX rates request failed with status ${response.status ?? "unknown"}`);
    }
    const payload = (await response.json()) as unknown;
    if (typeof payload !== "object" || payload === null) {
      throw new Error("FX rates response is not an object");
    }
    const record = payload as Record<string, unknown>;
    if (record.result !== undefined && record.result !== "success") {
      throw new Error(`FX rates provider returned result: ${String(record.result)}`);
    }
    if (record.base_code !== undefined && record.base_code !== "INR") {
      throw new Error(`FX rates provider returned base_code: ${String(record.base_code)}`);
    }
    const apiRates = record.rates;
    if (typeof apiRates !== "object" || apiRates === null || Array.isArray(apiRates)) {
      throw new Error("FX rates response is missing rates");
    }
    const ratesInput = apiRates as Record<string, unknown>;
    if (Object.keys(ratesInput).length === 0) {
      throw new Error("FX rates response has no rates");
    }
    const inverted = invertToInrRates(
      Object.fromEntries(
        Object.entries(ratesInput).map(([key, value]) => [key.toUpperCase(), value as number])
      ) as Record<string, number>,
      "INR"
    );
    const existing = await prisma.rate.findMany({
      select: { currency: true, source: true },
    });
    const manual = new Set(
      existing.filter((row) => row.source === "manual").map((row) => row.currency.toUpperCase())
    );
    const updated: string[] = [];
    const skipped: string[] = [];
    const now = new Date();
    for (const currency of SUPPORTED_CURRENCIES) {
      const rateToInr = inverted[currency];
      if (rateToInr === undefined) continue;
      if (manual.has(currency)) {
        skipped.push(currency);
        continue;
      }
      await prisma.rate.upsert({
        where: { currency },
        update: { rateToInr, source: "api", lastSyncedAt: now },
        create: { currency, rateToInr, source: "api", lastSyncedAt: now },
      });
      updated.push(currency);
    }
    if (updated.length > 0) {
      invalidateRateCache();
    }
    return { updated, skipped };
  } catch (err) {
    console.error("FX sync failed", err);
    return { updated: [], skipped: [], failed: true };
  }
}
