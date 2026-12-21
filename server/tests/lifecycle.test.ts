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

import { fxRateFor, inrSnapshot, planReroute } from "../src/services/lifecycle.js";

const RATES = { USD: 83.33, INR: 1, EUR: 90.09 };

describe("fxRateFor", () => {
  it("returns the rate for a supported currency", () => {
    expect(fxRateFor(RATES, "INR")).toBe(1);
    expect(fxRateFor(RATES, "USD")).toBe(83.33);
  });

  it("is case-insensitive on currency", () => {
    expect(fxRateFor(RATES, "eur")).toBe(90.09);
  });

  it("falls back to 1 for an unknown currency", () => {
    expect(fxRateFor(RATES, "XYZ")).toBe(1);
  });
});

describe("inrSnapshot", () => {
  it("rounds to 2 decimals", () => {
    expect(inrSnapshot(100, 83.33)).toBe(8333);
    expect(inrSnapshot(33.333, 1)).toBe(33.33);
    expect(inrSnapshot(1234.5678, 90.09)).toBe(111222.21);
  });

  it("passes null through", () => {
    expect(inrSnapshot(null, 90.09)).toBeNull();
  });

  it("satisfies the snapshot invariant amountInr = round2(amount * fxRateToInr)", () => {
    const amount = 999.99;
    const rate = 83.33;
    expect(inrSnapshot(amount, rate)).toBe(Math.round(amount * rate * 100) / 100);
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