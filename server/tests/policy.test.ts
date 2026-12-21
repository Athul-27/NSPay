import { describe, it, expect } from "vitest";
import { evaluateBudget, combineWarnings } from "../src/services/policy.js";

describe("evaluateBudget", () => {
  it("allows when no policy exists", () => {
    const v = evaluateBudget(5000, 1000, null);
    expect(v.allowed).toBe(true);
    expect(v.warning).toBeNull();
  });

  it("allows when projected spend is under the limit", () => {
    const v = evaluateBudget(1000, 500, 10000);
    expect(v.allowed).toBe(true);
    expect(v.warning).toBeNull();
  });

  it("blocks when projected spend exceeds the limit", () => {
    const v = evaluateBudget(9000, 2000, 10000);
    expect(v.allowed).toBe(false);
  });

  it("allows exactly at the limit", () => {
    const v = evaluateBudget(8000, 2000, 10000);
    expect(v.allowed).toBe(true);
  });

  it("warns when above 80% of the limit", () => {
    const v = evaluateBudget(7500, 1000, 10000);
    expect(v.allowed).toBe(true);
    expect(v.warning).toMatch(/85%/);
  });

  it("does not warn below 80%", () => {
    const v = evaluateBudget(1000, 1000, 10000);
    expect(v.warning).toBeNull();
  });
});

describe("combineWarnings", () => {
  it("returns null when there are no parts", () => {
    expect(combineWarnings()).toBeNull();
    expect(combineWarnings(null, null)).toBeNull();
  });

  it("skips null and empty parts", () => {
    expect(combineWarnings(null, "", "only")).toBe("only");
  });

  it("joins present parts with a space", () => {
    expect(combineWarnings("first", null, "second")).toBe("first second");
  });
});