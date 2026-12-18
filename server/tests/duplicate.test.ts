import { describe, it, expect } from "vitest";
import { isDuplicate, findDuplicates } from "../src/services/duplicate.js";

const base = { vendor: "Uber", amount: 42.5, date: new Date("2026-06-10T10:00:00Z") };

describe("isDuplicate", () => {
  it("detects same vendor + amount within 2 days", () => {
    expect(isDuplicate(base, { ...base, date: new Date("2026-06-11T10:00:00Z") })).toBe(true);
  });

  it("is case- and whitespace-insensitive on vendor", () => {
    expect(isDuplicate(base, { vendor: "  UBER ", amount: 42.5, date: base.date })).toBe(true);
  });

  it("rejects different amounts", () => {
    expect(isDuplicate(base, { ...base, amount: 43 })).toBe(false);
  });

  it("rejects dates more than 2 days apart", () => {
    expect(isDuplicate(base, { ...base, date: new Date("2026-06-13T10:00:00Z") })).toBe(false);
  });

  it("accepts exactly 2 days apart", () => {
    expect(isDuplicate(base, { ...base, date: new Date("2026-06-12T10:00:00Z") })).toBe(true);
  });

  it("rejects different vendors", () => {
    expect(isDuplicate(base, { ...base, vendor: "Ola" })).toBe(false);
  });

  it("rejects empty vendor", () => {
    expect(isDuplicate({ ...base, vendor: "" }, { ...base, vendor: "   " })).toBe(false);
  });
});

describe("findDuplicates", () => {
  it("finds all duplicate pairs across a list", () => {
    const items = [
      { ...base, id: 1 },
      { ...base, id: 2, date: new Date("2026-06-11T10:00:00Z") },
      { vendor: "Ola", amount: 10, date: new Date("2026-06-10T10:00:00Z"), id: 3 },
    ];
    const pairs = findDuplicates(items, (a, b) => a.id === b.id);
    expect(pairs).toHaveLength(1);
    expect(pairs[0][0].id).toBe(1);
    expect(pairs[0][1].id).toBe(2);
  });

  it("returns no pairs for unique receipts", () => {
    const items = [
      { ...base, id: 1 },
      { vendor: "Ola", amount: 10, date: base.date, id: 2 },
    ];
    expect(findDuplicates(items)).toHaveLength(0);
  });
});