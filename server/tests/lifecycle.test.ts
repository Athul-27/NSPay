import { describe, it, expect, vi } from "vitest";

vi.mock("../src/lib/prisma.js", () => ({
  prisma: {
    purchaseRequest: {},
    approvalStep: {},
    approvalTemplate: {},
    user: {},
    receipt: {},
    notification: {},
    rate: {},
    budgetPolicy: {},
    projectBudget: {},
  },
}));

import { fxRateFor, usdSnapshot, planReroute } from "../src/services/lifecycle.js";

const RATES = { USD: 1, INR: 0.012, EUR: 1.08 };

describe("fxRateFor", () => {
  it("returns the rate for a supported currency", () => {
    expect(fxRateFor(RATES, "INR")).toBe(0.012);
  });

  it("is case-insensitive on currency", () => {
    expect(fxRateFor(RATES, "eur")).toBe(1.08);
  });

  it("falls back to 1 for an unknown currency", () => {
    expect(fxRateFor(RATES, "XYZ")).toBe(1);
  });
});

describe("usdSnapshot", () => {
  it("rounds to 2 decimals", () => {
    expect(usdSnapshot(100, 0.012)).toBe(1.2);
    expect(usdSnapshot(33.333, 1)).toBe(33.33);
    expect(usdSnapshot(1234.5678, 1.08)).toBe(1333.33);
  });

  it("passes null through", () => {
    expect(usdSnapshot(null, 1.08)).toBeNull();
  });

  it("satisfies the snapshot invariant amountUsd = round2(amount * fxRateToUsd)", () => {
    const amount = 999.99;
    const rate = 0.78;
    expect(usdSnapshot(amount, rate)).toBe(Math.round(amount * rate * 100) / 100);
  });
});

describe("planReroute", () => {
  const templateA = { id: "tpl-a", steps: [{ approverId: "u1", stepOrder: 1 }] };
  const templateB = { id: "tpl-b", steps: [{ approverId: "u2", stepOrder: 1 }] };

  it("does not rebuild when amount and currency are unchanged", () => {
    expect(planReroute(false, true, templateB, "tpl-a")).toEqual({
      rebuild: false,
      needsAdmin: false,
    });
  });

  it("does not rebuild a DRAFT with no steps (routing deferred to submit)", () => {
    expect(planReroute(true, false, templateA, null)).toEqual({
      rebuild: false,
      needsAdmin: false,
    });
  });

  it("does not rebuild when the new template matches the current one", () => {
    expect(planReroute(true, true, templateA, "tpl-a")).toEqual({
      rebuild: false,
      needsAdmin: false,
    });
  });

  it("rebuilds when the new template differs from the current one", () => {
    expect(planReroute(true, true, templateB, "tpl-a")).toEqual({
      rebuild: true,
      needsAdmin: false,
    });
  });

  it("rebuilds to admin fallback when no template matches and steps came from a template", () => {
    expect(planReroute(true, true, null, "tpl-a")).toEqual({
      rebuild: true,
      needsAdmin: true,
    });
  });

  it("does not rebuild when already on admin fallback and no template matches", () => {
    expect(planReroute(true, true, null, null)).toEqual({
      rebuild: false,
      needsAdmin: false,
    });
  });

  it("rebuilds from a template when on admin fallback and a template now matches", () => {
    expect(planReroute(true, true, templateA, null)).toEqual({
      rebuild: true,
      needsAdmin: false,
    });
  });

  it("treats a template with no steps as admin routing", () => {
    const empty = { id: "tpl-empty", steps: [] };
    expect(planReroute(true, true, empty, "tpl-a")).toEqual({
      rebuild: true,
      needsAdmin: true,
    });
    expect(planReroute(true, true, empty, null)).toEqual({
      rebuild: false,
      needsAdmin: false,
    });
  });
});