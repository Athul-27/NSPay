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
  toUsdWithRates,
  toUsd,
  convert,
  fetchRates,
  toUsdAsync,
  invalidateRateCache,
  snapshotUsd,
  RATES_TO_USD,
  SUPPORTED_CURRENCIES,
} from "../src/lib/rates.js";
import { prisma } from "../src/lib/prisma.js";

describe("mergeRateMaps", () => {
  it("starts from defaults and overrides with DB rows", () => {
    const merged = mergeRateMaps({ USD: 1, EUR: 1.08 }, [
      { currency: "EUR", rateToUsd: "1.2" },
      { currency: "gbp", rateToUsd: 1.3 },
    ]);
    expect(merged.USD).toBe(1);
    expect(merged.EUR).toBe(1.2);
    expect(merged.GBP).toBe(1.3);
  });

  it("ignores non-finite DB rates", () => {
    const merged = mergeRateMaps({ USD: 1 }, [{ currency: "EUR", rateToUsd: "abc" }]);
    expect(merged.EUR).toBeUndefined();
  });
});

describe("toUsdWithRates", () => {
  it("converts and rounds to 2 decimals", () => {
    expect(toUsdWithRates(100, "INR", { INR: 0.012 })).toBe(1.2);
    expect(toUsdWithRates(33.333, "USD", RATES_TO_USD)).toBe(33.33);
  });

  it("is case-insensitive on currency", () => {
    expect(toUsdWithRates(10, "eur", { EUR: 1.08 })).toBe(10.8);
  });

  it("throws on unsupported currency", () => {
    expect(() => toUsdWithRates(10, "XYZ", RATES_TO_USD)).toThrow("Unsupported currency: XYZ");
  });
});

describe("toUsd and convert", () => {
  it("toUsd uses the static defaults", () => {
    expect(toUsd(1000, "INR")).toBe(12);
  });

  it("converts between currencies", () => {
    expect(convert(100, "USD", "EUR")).toBe(92.59);
  });
});

describe("snapshotUsd", () => {
  it("prefers the stored snapshot over live conversion", () => {
    expect(snapshotUsd("45.6", 100, "INR", { INR: 0.012 })).toBe(45.6);
    expect(snapshotUsd(77.77, 5000, "INR", { INR: 0.012 })).toBe(77.77);
    expect(snapshotUsd(new Prisma.Decimal("12.34"), 10, "EUR", { EUR: 2 })).toBe(12.34);
  });

  it("falls back to live conversion when the snapshot is null", () => {
    expect(snapshotUsd(null, 100, "INR", { INR: 0.012 })).toBe(1.2);
    expect(snapshotUsd(null, 10, "EUR", { EUR: 2 })).toBe(20);
  });

  it("throws on unsupported currency when the snapshot is null", () => {
    expect(() => snapshotUsd(null, 10, "XYZ", RATES_TO_USD)).toThrow("Unsupported currency: XYZ");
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
      { currency: "EUR", rateToUsd: "2", updatedAt: new Date() },
    ] as never);
    const first = await fetchRates();
    expect(first.EUR).toBe(2);
    expect(first.USD).toBe(1);
    const second = await fetchRates();
    expect(second.EUR).toBe(2);
    expect(prisma.rate.findMany).toHaveBeenCalledTimes(1);
  });

  it("toUsdAsync uses the fetched rates", async () => {
    vi.mocked(prisma.rate.findMany).mockResolvedValue([
      { currency: "EUR", rateToUsd: "2", updatedAt: new Date() },
    ] as never);
    expect(await toUsdAsync(50, "EUR")).toBe(100);
  });
});