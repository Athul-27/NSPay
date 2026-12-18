import { describe, it, expect } from "vitest";
import { currentStep, chainComplete, chainApproved } from "../src/services/approval.js";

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