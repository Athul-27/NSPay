import { describe, it, expect } from "vitest";
import { Prisma } from "@prisma/client";
import { templateOverlapWarnings } from "../src/services/approval.js";

interface Candidate {
  id: string;
  name: string;
  type: string;
  minAmountInr: unknown;
  maxAmountInr: unknown;
  isActive: boolean;
}

const template = (
  id: string,
  name: string,
  type: string,
  minAmountInr: unknown = null,
  maxAmountInr: unknown = null,
  isActive = true
): Candidate => ({ id, name, type, minAmountInr, maxAmountInr, isActive });

describe("templateOverlapWarnings", () => {
  it("returns no warnings for disjoint bands of the same type", () => {
    const result = templateOverlapWarnings([
      template("t1", "Material - Low", "MATERIAL", null, 1000),
      template("t2", "Material - High", "MATERIAL", 2000, null),
    ]);
    expect(result).toEqual([]);
  });

  it("returns exactly one warning when an unbounded band overlaps a bounded one", () => {
    const result = templateOverlapWarnings([
      template("t1", "Material - All", "MATERIAL"),
      template("t2", "Material - High Value", "MATERIAL", 25000, null),
    ]);
    expect(result).toEqual([
      "Material - All and Material - High Value have overlapping amount bands - pickTemplate takes the first match.",
    ]);
  });

  it("returns one warning for two overlapping bounded bands", () => {
    const result = templateOverlapWarnings([
      template("t1", "Service - Standard", "SERVICE", 0, 5000),
      template("t2", "Service - Escalated", "SERVICE", 2500, 10000),
    ]);
    expect(result).toHaveLength(1);
    expect(result[0]).toBe(
      "Service - Standard and Service - Escalated have overlapping amount bands - pickTemplate takes the first match."
    );
  });

  it("returns no warnings when overlapping bands have different types", () => {
    const result = templateOverlapWarnings([
      template("t1", "Material - All", "MATERIAL"),
      template("t2", "Travel - All", "TRAVEL"),
    ]);
    expect(result).toEqual([]);
  });

  it("treats a shared boundary as an overlap", () => {
    const result = templateOverlapWarnings([
      template("t1", "Misc - Low", "MISC", null, 500),
      template("t2", "Misc - Mid", "MISC", 500, 2000),
    ]);
    expect(result).toEqual([
      "Misc - Low and Misc - Mid have overlapping amount bands - pickTemplate takes the first match.",
    ]);
  });

  it("ignores inactive templates", () => {
    const result = templateOverlapWarnings([
      template("t1", "Material - All", "MATERIAL"),
      template("t2", "Material - Hidden", "MATERIAL", null, 1000, false),
    ]);
    expect(result).toEqual([]);
  });

  it("normalizes string and Decimal amounts via Number()", () => {
    const result = templateOverlapWarnings([
      template("t1", "Travel - A", "TRAVEL", "0", "1000"),
      template("t2", "Travel - B", "TRAVEL", new Prisma.Decimal("500"), 2000),
    ]);
    expect(result).toEqual([
      "Travel - A and Travel - B have overlapping amount bands - pickTemplate takes the first match.",
    ]);
  });

  it("orders warnings deterministically by template ids regardless of input order", () => {
    const fixtures = [
      template("t2", "Second", "SERVICE"),
      template("t1", "First", "SERVICE"),
      template("t3", "Third", "SERVICE"),
    ];
    const forward = templateOverlapWarnings(fixtures);
    const backward = templateOverlapWarnings([...fixtures].reverse());
    expect(forward).toEqual(backward);
    expect(forward).toEqual([
      "First and Second have overlapping amount bands - pickTemplate takes the first match.",
      "First and Third have overlapping amount bands - pickTemplate takes the first match.",
      "Second and Third have overlapping amount bands - pickTemplate takes the first match.",
    ]);
  });
});