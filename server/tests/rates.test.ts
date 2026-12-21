import { describe, it, expect, vi, beforeEach } from "vitest";
import { Prisma } from "@prisma/client";

vi.mock("../src/lib/prisma.js", () => ({
  prisma: {
    rate: {
      findMany: vi.fn(),
    },
  },
}));

import {
  mergeRateMaps,
  toInrWithRates,
  toInr,
  convert,
  fetchRates,
  toInrAsync,
  invalidateRateCache,
  snapshotInr,
  RATES_TO_INR,
  SUPPORTED_CURRENCIES,
} from "../src/lib/rates.js";
import { prisma } from "../src/lib/prisma.js";

describe("mergeRateMaps", () => {
  it("starts from defaults and overrides with DB rows", () => {
    const merged = mergeRateMaps({ INR: 1, USD: 83.33, EUR: 90.09 }, [
      { currency: "EUR", rateToInr: "1.2" },
      { currency: "gbp", rateToInr: 1.3 },
    ]);
    expect(merged.INR).toBe(1);
    expect(merged.USD).toBe(83.33);
    expect(merged.EUR).toBe(1.2);
    expect(merged.GBP).toBe(1.3);
  });

  it("ignores non-finite DB rates", () => {
    const merged = mergeRateMaps({ USD: 83.33 }, [{ currency: "EUR", rateToInr: "abc" }]);
    expect(merged.USD).toBe(83.33);
    expect(merged.EUR).toBeUndefined();
  });
});

describe("toInrWithRates", () => {
  it("converts and rounds to 2 decimals", () => {
    expect(toInrWithRates(100, "USD", { USD: 83.33 })).toBe(8333);
    expect(toInrWithRates(100, "EUR", { EUR: 90.09 })).toBe(9009);
    expect(toInrWithRates(33.333, "INR", RATES_TO_INR)).toBe(33.33);
  });

  it("is case-insensitive on currency", () => {
    expect(toInrWithRates(10, "eur", { EUR: 90.09 })).toBe(900.9);
  });

  it("throws on unsupported currency", () => {
    expect(() => toInrWithRates(10, "XYZ", RATES_TO_INR)).toThrow("Unsupported currency: XYZ");
  });
});

describe("toInr and convert", () => {
  it("toInr uses the static defaults", () => {
    expect(toInr(1000, "INR")).toBe(1000);
    expect(toInr(100, "USD")).toBe(8333);
    expect(toInr(100, "EUR")).toBe(9009);
  });

  it("converts between currencies", () => {
    expect(convert(100, "USD", "EUR")).toBe(92.5);
    expect(convert(100, "INR", "USD")).toBe(1.2);
  });
});

describe("snapshotInr", () => {
  it("prefers the stored snapshot over live conversion", () => {
    expect(snapshotInr("45.6", 100, "USD", { USD: 83.33 })).toBe(45.6);
    expect(snapshotInr(77.77, 5000, "INR", { INR: 1 })).toBe(77.77);
    expect(snapshotInr(new Prisma.Decimal("12.34"), 10, "EUR", { EUR: 2 })).toBe(12.34);
  });

  it("falls back to live conversion when the snapshot is null", () => {
    expect(snapshotInr(null, 100, "USD", { USD: 83.33 })).toBe(8333);
    expect(snapshotInr(null, 10, "EUR", { EUR: 2 })).toBe(20);
  });

  it("throws on unsupported currency when the snapshot is null", () => {
    expect(() => snapshotInr(null, 10, "XYZ", RATES_TO_INR)).toThrow("Unsupported currency: XYZ");
  });
});

describe("SUPPORTED_CURRENCIES", () => {
  it("includes the static rate keys", () => {
    expect(SUPPORTED_CURRENCIES).toContain("USD");
    expect(SUPPORTED_CURRENCIES).toContain("INR");
  });
});

describe("fetchRates", () => {
  beforeEach(() => {
    invalidateRateCache();
    vi.mocked(prisma.rate.findMany).mockReset();
  });

  it("merges DB rows over defaults and caches the result", async () => {
    vi.mocked(prisma.rate.findMany).mockResolvedValue([
      { currency: "EUR", rateToInr: "2", updatedAt: new Date() },
    ] as never);
    const first = await fetchRates();
    expect(first.INR).toBe(1);
    expect(first.USD).toBe(83.33);
    expect(first.EUR).toBe(2);
    const second = await fetchRates();
    expect(second.EUR).toBe(2);
    expect(prisma.rate.findMany).toHaveBeenCalledTimes(1);
  });

  it("toInrAsync uses the fetched rates", async () => {
    vi.mocked(prisma.rate.findMany).mockResolvedValue([
      { currency: "EUR", rateToInr: "2", updatedAt: new Date() },
    ] as never);
    expect(await toInrAsync(50, "EUR")).toBe(100);
  });
});
