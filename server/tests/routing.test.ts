import { describe, it, expect } from "vitest";
import { needsAdminRouting, pickTemplate } from "../src/services/approval.js";

describe("needsAdminRouting", () => {
  it("returns true when no template was selected", () => {
    expect(needsAdminRouting(null)).toBe(true);
  });

  it("returns true when the selected template has no steps", () => {
    expect(needsAdminRouting({ steps: [] })).toBe(true);
  });

  it("returns false when the template has at least one step", () => {
    expect(needsAdminRouting({ steps: [{ approverId: "approver-1", stepOrder: 1 }] })).toBe(false);
  });
});

describe("routing composition with pickTemplate", () => {
  const unbounded = {
    name: "general",
    minAmountUsd: null,
    maxAmountUsd: null,
    steps: [{ approverId: "approver-1", stepOrder: 1 }],
  };
  const bounded = {
    name: "low",
    minAmountUsd: null,
    maxAmountUsd: 1000,
    steps: [{ approverId: "approver-2", stepOrder: 1 }],
  };

  it("routes to admin when no template covers the amount", () => {
    const template = pickTemplate([bounded], 5000);
    expect(template).toBeNull();
    expect(needsAdminRouting(template)).toBe(true);
  });

  it("uses the template chain when a template covers the amount", () => {
    const template = pickTemplate([unbounded, bounded], 500);
    expect(template?.name).toBe("low");
    expect(needsAdminRouting(template)).toBe(false);
  });
});