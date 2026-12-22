import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("../src/lib/prisma.js", () => ({
  prisma: {
    rate: {
      findMany: vi.fn(),
      upsert: vi.fn(),
    },
  },
}));

import { prisma } from "../src/lib/prisma.js";
import {
  invertToInrRates,
  syncFxRates,
  fxSyncEnabled,
  FX_SYNC_INTERVAL_MS,
} from "../src/services/fxSync.js";

function fetchReturning(payload: unknown, ok = true): typeof fetch {
  return (async () => ({
    ok,
    status: ok ? 200 : 500,
    json: async () => payload,
  })) as unknown as typeof fetch;
}

function upsertCallFor(currency: string) {
  return vi
    .mocked(prisma.rate.upsert)
    .mock.calls.map((call) => call[0] as { where: { currency: string }; update: Record<string, unknown>; create: Record<string, unknown> })
    .find((call) => call.where.currency === currency);
}

beforeEach(() => {
  vi.mocked(prisma.rate.findMany).mockReset();
  vi.mocked(prisma.rate.upsert).mockReset();
  vi.mocked(prisma.rate.upsert).mockResolvedValue({} as never);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("invertToInrRates", () => {
  it("inverts foreign-currency-per-INR rates to INR per unit", () => {
    const result = invertToInrRates(
      {
        INR: 1,
        USD: 0.012,
        EUR: 0.011,
        GBP: 0.0095,
        JPY: 0.0075,
        SGD: 0.0155,
        AED: 0.044,
        AUD: 0.0185,
        CAD: 0.017,
        XXX: 0.5,
      },
      "INR"
    );
    expect(result.INR).toBe(1);
    expect(result.USD).toBeCloseTo(1 / 0.012);
    expect(result.EUR).toBeCloseTo(1 / 0.011);
    expect(result.GBP).toBeCloseTo(1 / 0.0095);
    expect(result.JPY).toBeCloseTo(1 / 0.0075);
    expect(result.SGD).toBeCloseTo(1 / 0.0155);
    expect(result.AED).toBeCloseTo(1 / 0.044);
    expect(result.AUD).toBeCloseTo(1 / 0.0185);
    expect(result.CAD).toBeCloseTo(1 / 0.017);
    expect(result.XXX).toBeUndefined();
  });

  it("skips missing currencies", () => {
    const result = invertToInrRates({ USD: 0.012 }, "INR");
    expect(result).toEqual({ INR: 1, USD: 1 / 0.012 });
    expect(result.EUR).toBeUndefined();
    expect(result.JPY).toBeUndefined();
  });

  it("skips invalid rates and always sets INR to 1", () => {
    const result = invertToInrRates(
      { INR: 99, USD: 0, EUR: -1, GBP: Number.NaN, JPY: Number.POSITIVE_INFINITY, SGD: 0.0155 },
      "INR"
    );
    expect(result.INR).toBe(1);
    expect(result.USD).toBeUndefined();
    expect(result.EUR).toBeUndefined();
    expect(result.GBP).toBeUndefined();
    expect(result.JPY).toBeUndefined();
    expect(result.SGD).toBeCloseTo(1 / 0.0155);
  });
});

describe("syncFxRates", () => {
  it("upserts api rates and skips manual rows", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const before = Date.now();
    vi.mocked(prisma.rate.findMany).mockResolvedValue([
      { currency: "EUR", source: "manual" },
      { currency: "USD", source: "api" },
      { currency: "JPY", source: null },
    ] as never);
    const result = await syncFxRates(
      fetchReturning({
        result: "success",
        base_code: "INR",
        rates: { INR: 1, USD: 0.012, EUR: 0.011, GBP: 0.0095, JPY: 0.0075 },
      })
    );
    expect(result).toEqual({ updated: ["INR", "USD", "GBP", "JPY"], skipped: ["EUR"] });
    expect(prisma.rate.upsert).toHaveBeenCalledTimes(4);
    expect(upsertCallFor("EUR")).toBeUndefined();
    const usd = upsertCallFor("USD");
    expect(usd?.update).toMatchObject({ source: "api" });
    expect(usd?.create).toMatchObject({ currency: "USD", source: "api" });
    expect(Number(usd?.update.rateToInr)).toBeCloseTo(1 / 0.012);
    expect(Number(usd?.create.rateToInr)).toBeCloseTo(1 / 0.012);
    expect(usd?.update.lastSyncedAt).toBeInstanceOf(Date);
    expect(usd?.create.lastSyncedAt).toBeInstanceOf(Date);
    expect(Math.abs((usd?.update.lastSyncedAt as Date).getTime() - before)).toBeLessThan(5000);
  });

  it("upserts all inverted currencies when no rows exist", async () => {
    vi.mocked(prisma.rate.findMany).mockResolvedValue([] as never);
    const result = await syncFxRates(
      fetchReturning({ result: "success", rates: { USD: 0.012, EUR: 0.011 } })
    );
    expect(result).toEqual({ updated: ["INR", "USD", "EUR"], skipped: [] });
    expect(prisma.rate.upsert).toHaveBeenCalledTimes(3);
  });

  it("returns failed flag without throwing when fetch throws", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(prisma.rate.findMany).mockResolvedValue([] as never);
    const failing = (async () => {
      throw new Error("network down");
    }) as unknown as typeof fetch;
    await expect(syncFxRates(failing)).resolves.toEqual({
      updated: [],
      skipped: [],
      failed: true,
    });
    expect(prisma.rate.upsert).not.toHaveBeenCalled();
  });

  it("returns failed flag without throwing on non-ok response", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(
      syncFxRates(fetchReturning({ result: "error" }, false))
    ).resolves.toEqual({ updated: [], skipped: [], failed: true });
    expect(prisma.rate.upsert).not.toHaveBeenCalled();
  });

  it("returns failed flag without throwing on malformed payload", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(syncFxRates(fetchReturning({ result: "success" }))).resolves.toEqual({
      updated: [],
      skipped: [],
      failed: true,
    });
    await expect(
      syncFxRates(fetchReturning({ result: "error", "error-type": "unsupported_code" }))
    ).resolves.toEqual({ updated: [], skipped: [], failed: true });
    expect(prisma.rate.upsert).not.toHaveBeenCalled();
  });
});

describe("fxSyncEnabled", () => {
  it("respects the explicit flag and defaults on outside production", () => {
    expect(fxSyncEnabled({ FX_SYNC_ENABLED: "true", NODE_ENV: "production" })).toBe(true);
    expect(fxSyncEnabled({ FX_SYNC_ENABLED: "1", NODE_ENV: "production" })).toBe(true);
    expect(fxSyncEnabled({ FX_SYNC_ENABLED: "false", NODE_ENV: "development" })).toBe(false);
    expect(fxSyncEnabled({ FX_SYNC_ENABLED: "0", NODE_ENV: "development" })).toBe(false);
    expect(fxSyncEnabled({ NODE_ENV: "development" })).toBe(true);
    expect(fxSyncEnabled({ NODE_ENV: "production" })).toBe(false);
    expect(fxSyncEnabled({ FX_SYNC_ENABLED: "", NODE_ENV: "production" })).toBe(false);
  });

  it("runs every 15 minutes", () => {
    expect(FX_SYNC_INTERVAL_MS).toBe(15 * 60 * 1000);
  });
});
