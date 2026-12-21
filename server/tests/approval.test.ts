import { describe, it, expect } from "vitest";
import { currentStep, chainComplete, chainApproved, pickTemplate } from "../src/services/approval.js";

const steps = [
  { stepOrder: 1, status: "APPROVED" },
  { stepOrder: 2, status: "PENDING" },
  { stepOrder: 3, status: "PENDING" },
];

describe("currentStep", () => {
  it("returns the lowest-order pending step", () => {
    expect(currentStep(steps)?.stepOrder).toBe(2);
  });

  it("returns null when nothing is pending", () => {
    expect(currentStep([{ stepOrder: 1, status: "APPROVED" }])).toBeNull();
  });

  it("finds pending step even when listed out of order", () => {
    const shuffled = [
      { stepOrder: 3, status: "PENDING" },
      { stepOrder: 1, status: "APPROVED" },
      { stepOrder: 2, status: "PENDING" },
    ];
    expect(currentStep(shuffled)?.stepOrder).toBe(2);
  });
});

describe("chainComplete / chainApproved", () => {
  it("is incomplete while a step is pending", () => {
    expect(chainComplete(steps)).toBe(false);
    expect(chainApproved(steps)).toBe(false);
  });

  it("is complete and approved when all approved", () => {
    const done = steps.map((s) => ({ ...s, status: "APPROVED" }));
    expect(chainComplete(done)).toBe(true);
    expect(chainApproved(done)).toBe(true);
  });

  it("is complete but not approved when one is rejected", () => {
    const mixed = [
      { stepOrder: 1, status: "APPROVED" },
      { stepOrder: 2, status: "REJECTED" },
      { stepOrder: 3, status: "SKIPPED" },
    ];
    expect(chainComplete(mixed)).toBe(true);
    expect(chainApproved(mixed)).toBe(false);
  });

  it("empty chain is not complete", () => {
    expect(chainComplete([])).toBe(false);
  });
});

describe("pickTemplate", () => {
  const unbounded = { name: "general", minAmountUsd: null, maxAmountUsd: null };
  const lowValue = { name: "low", minAmountUsd: null, maxAmountUsd: 1000 };
  const highValue = { name: "high", minAmountUsd: 25000, maxAmountUsd: null };
  const narrow = { name: "narrow", minAmountUsd: 500, maxAmountUsd: 900 };

  it("returns null for an empty candidate list", () => {
    expect(pickTemplate([], 100)).toBeNull();
  });

  it("returns null when no template covers the amount", () => {
    expect(pickTemplate([lowValue, highValue], 5000)).toBeNull();
  });

  it("picks the unbounded template when nothing is more specific", () => {
    expect(pickTemplate([unbounded, lowValue, highValue], 5000)?.name).toBe("general");
  });

  it("prefers the bounded template that covers the amount", () => {
    expect(pickTemplate([unbounded, lowValue, highValue], 500)?.name).toBe("low");
    expect(pickTemplate([unbounded, lowValue, highValue], 30000)?.name).toBe("high");
  });

  it("prefers more bounds when several match", () => {
    expect(pickTemplate([unbounded, narrow, lowValue], 700)?.name).toBe("narrow");
  });

  it("prefers the narrower range at equal bound counts", () => {
    const wide = { name: "wide", minAmountUsd: 500, maxAmountUsd: 5000 };
    expect(pickTemplate([wide, narrow], 700)?.name).toBe("narrow");
  });

  it("treats range bounds as inclusive", () => {
    expect(pickTemplate([lowValue], 1000)?.name).toBe("low");
    expect(pickTemplate([highValue], 25000)?.name).toBe("high");
  });
});