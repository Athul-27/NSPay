import { describe, it, expect } from "vitest";
import { buildRollup } from "../src/services/rollup.js";
import { toUsd } from "../src/lib/rates.js";

const now = new Date("2026-12-15T00:00:00.000Z");

describe("buildRollup", () => {
  it("groups by project and sums USD-normalized amounts", () => {
    const result = buildRollup(
      [
        {
          projectId: "p1",
          amount: 100,
          currency: "USD",
          status: "PENDING",
          createdAt: new Date("2026-12-01T00:00:00.000Z"),
        },
        {
          projectId: "p1",
          amount: 5000,
          currency: "INR",
          status: "APPROVED",
          createdAt: new Date("2026-11-10T00:00:00.000Z"),
        },
        {
          projectId: "p2",
          amount: 200,
          currency: "USD",
          status: "PAID",
          createdAt: new Date("2026-12-05T00:00:00.000Z"),
        },
      ],
      now
    );
    expect(result.projects).toHaveLength(2);
    const p1 = result.projects.find((p) => p.projectId === "p1");
    expect(p1?.totalUsd).toBe(100 + toUsd(5000, "INR"));
    expect(p1?.totalUsd).toBe(160);
    expect(p1?.count).toBe(2);
    expect(result.totalUsd).toBe(360);
  });

  it("buckets months ascending and computes currentMonthUsd", () => {
    const result = buildRollup(
      [
        {
          projectId: "p1",
          amount: 100,
          currency: "USD",
          status: "PENDING",
          createdAt: new Date("2026-12-01T00:00:00.000Z"),
        },
        {
          projectId: "p1",
          amount: 50,
          currency: "USD",
          status: "APPROVED",
          createdAt: new Date("2026-11-15T00:00:00.000Z"),
        },
        {
          projectId: "p1",
          amount: 25,
          currency: "USD",
          status: "PENDING",
          createdAt: new Date("2026-12-20T00:00:00.000Z"),
        },
      ],
      now
    );
    const p1 = result.projects[0];
    expect(p1.months).toEqual([
      { month: "2026-11", usd: 50 },
      { month: "2026-12", usd: 125 },
    ]);
    expect(p1.currentMonthUsd).toBe(125);
    expect(result.currentMonthUsd).toBe(125);
  });

  it("skips REJECTED, DRAFT and null projectId rows", () => {
    const result = buildRollup(
      [
        {
          projectId: "p1",
          amount: 100,
          currency: "USD",
          status: "PENDING",
          createdAt: new Date("2026-12-01T00:00:00.000Z"),
        },
        {
          projectId: "p1",
          amount: 999,
          currency: "USD",
          status: "REJECTED",
          createdAt: new Date("2026-12-02T00:00:00.000Z"),
        },
        {
          projectId: "p1",
          amount: 888,
          currency: "USD",
          status: "DRAFT",
          createdAt: new Date("2026-12-03T00:00:00.000Z"),
        },
        {
          projectId: null,
          amount: 777,
          currency: "USD",
          status: "PENDING",
          createdAt: new Date("2026-12-04T00:00:00.000Z"),
        },
      ],
      now
    );
    expect(result.projects).toHaveLength(1);
    expect(result.projects[0].count).toBe(1);
    expect(result.totalUsd).toBe(100);
  });

  it("rounds USD values to 2 decimals", () => {
    const result = buildRollup(
      [
        {
          projectId: "p1",
          amount: 0.1,
          currency: "USD",
          status: "PENDING",
          createdAt: new Date("2026-12-01T00:00:00.000Z"),
        },
        {
          projectId: "p1",
          amount: 0.2,
          currency: "USD",
          status: "PENDING",
          createdAt: new Date("2026-12-02T00:00:00.000Z"),
        },
        {
          projectId: "p1",
          amount: 8333.33,
          currency: "INR",
          status: "PENDING",
          createdAt: new Date("2026-12-03T00:00:00.000Z"),
        },
      ],
      now
    );
    expect(result.projects[0].totalUsd).toBe(100.3);
    expect(result.totalUsd).toBe(100.3);
  });

  it("sorts projects by totalUsd descending", () => {
    const result = buildRollup(
      [
        {
          projectId: "low",
          amount: 50,
          currency: "USD",
          status: "PENDING",
          createdAt: new Date("2026-12-01T00:00:00.000Z"),
        },
        {
          projectId: "high",
          amount: 500,
          currency: "USD",
          status: "PENDING",
          createdAt: new Date("2026-12-02T00:00:00.000Z"),
        },
        {
          projectId: "mid",
          amount: 200,
          currency: "USD",
          status: "PENDING",
          createdAt: new Date("2026-12-03T00:00:00.000Z"),
        },
      ],
      now
    );
    expect(result.projects.map((p) => p.projectId)).toEqual(["high", "mid", "low"]);
  });

  it("skips CANCELLED rows", () => {
    const result = buildRollup(
      [
        {
          projectId: "p1",
          amount: 100,
          currency: "USD",
          status: "PENDING",
          createdAt: new Date("2026-12-01T00:00:00.000Z"),
        },
        {
          projectId: "p1",
          amount: 500,
          currency: "USD",
          status: "CANCELLED",
          createdAt: new Date("2026-12-02T00:00:00.000Z"),
        },
      ],
      now
    );
    expect(result.projects).toHaveLength(1);
    expect(result.projects[0].count).toBe(1);
    expect(result.totalUsd).toBe(100);
  });

  it("uses injected rates instead of the static defaults", () => {
    const result = buildRollup(
      [
        {
          projectId: "p1",
          amount: 100,
          currency: "EUR",
          status: "PENDING",
          createdAt: new Date("2026-12-01T00:00:00.000Z"),
        },
      ],
      now,
      { EUR: 2 }
    );
    expect(result.totalUsd).toBe(200);
  });

  it("prefers the stored USD snapshot over live conversion", () => {
    const result = buildRollup(
      [
        {
          projectId: "p1",
          amount: 5000,
          currency: "INR",
          amountUsd: 77.77,
          status: "PENDING",
          createdAt: new Date("2026-12-01T00:00:00.000Z"),
        },
      ],
      now,
      { INR: 0.012 }
    );
    expect(result.projects[0].totalUsd).toBe(77.77);
    expect(result.projects[0].months).toEqual([{ month: "2026-12", usd: 77.77 }]);
    expect(result.totalUsd).toBe(77.77);
  });

  it("falls back to live conversion when amountUsd is null or absent", () => {
    const result = buildRollup(
      [
        {
          projectId: "p1",
          amount: 5000,
          currency: "INR",
          amountUsd: null,
          status: "PENDING",
          createdAt: new Date("2026-12-01T00:00:00.000Z"),
        },
        {
          projectId: "p2",
          amount: 100,
          currency: "EUR",
          status: "APPROVED",
          createdAt: new Date("2026-12-02T00:00:00.000Z"),
        },
      ],
      now,
      { INR: 0.012, EUR: 1.08 }
    );
    expect(result.projects.find((p) => p.projectId === "p1")?.totalUsd).toBe(60);
    expect(result.projects.find((p) => p.projectId === "p2")?.totalUsd).toBe(108);
  });
});