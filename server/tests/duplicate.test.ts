import { describe, it, expect } from "vitest";
import { isDuplicate, findDuplicates, isSimilarRequest, findDuplicateRequests } from "../src/services/duplicate.js";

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

const reqA = { createdById: "u1", amountUsd: 100, title: "Dell 27-inch Monitors (x4)" };

describe("isSimilarRequest", () => {
  it("requires the same creator", () => {
    expect(isSimilarRequest(reqA, { ...reqA, createdById: "u2" })).toBe(false);
  });

  it("requires amounts within 1%", () => {
    expect(isSimilarRequest(reqA, { ...reqA, amountUsd: 100.5 })).toBe(true);
    expect(isSimilarRequest(reqA, { ...reqA, amountUsd: 102 })).toBe(false);
  });

  it("treats two zero amounts as equal and rejects a zero mismatch", () => {
    expect(isSimilarRequest({ ...reqA, amountUsd: 0 }, { ...reqA, amountUsd: 0 })).toBe(true);
    expect(isSimilarRequest({ ...reqA, amountUsd: 0 }, { ...reqA, amountUsd: 1 })).toBe(false);
  });

  it("matches on normalized title equality", () => {
    expect(isSimilarRequest(reqA, { ...reqA, title: "  dell 27-inch   monitors (x4) " })).toBe(true);
  });

  it("matches when one title contains the other", () => {
    expect(isSimilarRequest(reqA, { ...reqA, title: "Dell 27-inch Monitors" })).toBe(true);
  });

  it("matches on high token overlap", () => {
    expect(isSimilarRequest(reqA, { ...reqA, title: "Dell 27-inch monitors x4" })).toBe(true);
  });

  it("rejects unrelated titles", () => {
    expect(isSimilarRequest(reqA, { ...reqA, title: "Standing Desks (x4)" })).toBe(false);
  });
});

describe("findDuplicateRequests", () => {
  it("returns only the similar rows", () => {
    const rows = [
      { ...reqA, id: 1 },
      { ...reqA, id: 2, title: "Totally different thing", amountUsd: 900 },
      { ...reqA, id: 3, title: "Dell 27-inch Monitors (x4)", amountUsd: 100 },
    ];
    const matches = findDuplicateRequests(reqA, rows);
    expect(matches.map((m) => m.id)).toEqual([1, 3]);
  });

  it("returns an empty list when nothing matches", () => {
    expect(
      findDuplicateRequests(reqA, [{ ...reqA, createdById: "other", id: 1 }])
    ).toHaveLength(0);
  });
});

const semanticReq = {
  createdById: "u1",
  amountUsd: 250,
  title: "Quarterly cloud hosting fees",
  description: "AWS EC2 instances and S3 storage for production workloads in us-east-1",
};

describe("isSimilarRequest semantic matching", () => {
  it("flags when descriptions match but titles are worded differently", () => {
    expect(
      isSimilarRequest(semanticReq, { ...semanticReq, title: "Invoice for cloud infrastructure" })
    ).toBe(true);
  });

  it("flags similar titles with the exact same amount", () => {
    expect(
      isSimilarRequest(
        { createdById: "u1", amountUsd: 80, title: "Laptop Docking Station" },
        { createdById: "u1", amountUsd: 80, title: "Docking Station for Laptop" }
      )
    ).toBe(true);
  });

  it("does not flag identical amounts with unrelated title and description", () => {
    expect(
      isSimilarRequest(
        {
          createdById: "u1",
          amountUsd: 300,
          title: "Standing Desks (x4)",
          description: "Ergonomic lumbar support cushions for home office chairs",
        },
        {
          createdById: "u1",
          amountUsd: 300,
          title: "Dell 27-inch Monitors (x4)",
          description: "Cloud hosting and database backup services for Q3",
        }
      )
    ).toBe(false);
  });

  it("does not flag amounts 1.5% apart even with identical titles", () => {
    expect(
      isSimilarRequest(
        { createdById: "u1", amountUsd: 100, title: "Conference tickets" },
        { createdById: "u1", amountUsd: 101.5, title: "Conference tickets" }
      )
    ).toBe(false);
  });

  it("falls back to title matching when a description is empty or too short", () => {
    const longDescription =
      "Repeated reimbursement for the same conference ticket bought twice by mistake";
    expect(
      isSimilarRequest(
        { createdById: "u1", amountUsd: 80, title: "Conference ticket", description: longDescription },
        { createdById: "u1", amountUsd: 80, title: "Conference ticket", description: "dup" }
      )
    ).toBe(true);
    expect(
      isSimilarRequest(
        { createdById: "u1", amountUsd: 80, title: "Conference ticket", description: longDescription },
        { createdById: "u1", amountUsd: 80, title: "Printer paper boxes", description: "   " }
      )
    ).toBe(false);
  });

  it("behaves like the original matcher when neither side has a description", () => {
    const legacy = { createdById: "u1", amountUsd: 50, title: "Team lunch" };
    expect(isSimilarRequest(legacy, { ...legacy, title: "team   LUNCH" })).toBe(true);
    expect(isSimilarRequest(legacy, { ...legacy, title: "Team lunch - July" })).toBe(true);
    expect(isSimilarRequest(legacy, { ...legacy, amountUsd: 50.4 })).toBe(true);
    expect(isSimilarRequest(legacy, { ...legacy, title: "Server rack cooling fans" })).toBe(false);
  });
});

describe("findDuplicateRequests with descriptions", () => {
  const incoming = {
    createdById: "u1",
    amountUsd: 250,
    title: "Vendor audit travel",
    description:
      "Flights and hotel for the annual vendor audit in Singapore including ground transport",
  };

  it("matches rows through matching descriptions", () => {
    const rows = [
      { ...incoming, id: 1, title: "Trip cost for vendor audit" },
      {
        id: 2,
        createdById: "u1",
        amountUsd: 250,
        title: "Catering invoice office party",
        description:
          "Completely unrelated catering invoice for the office party last friday evening",
      },
    ];
    const matches = findDuplicateRequests(incoming, rows);
    expect(matches.map((m) => m.id)).toEqual([1]);
  });

  it("still matches on title when rows lack descriptions", () => {
    const rows = [{ id: 1, createdById: "u1", amountUsd: 250, title: "Vendor audit travel" }];
    const matches = findDuplicateRequests(incoming, rows);
    expect(matches.map((m) => m.id)).toEqual([1]);
  });
});