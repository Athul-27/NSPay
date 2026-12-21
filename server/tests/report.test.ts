import { describe, it, expect } from "vitest";
import { buildReport } from "../src/services/report.js";

const now = new Date("2026-12-15T00:00:00.000Z");

describe("buildReport", () => {
  it("sums company-paid, pending and employee-paid buckets", () => {
    const report = buildReport(
      {
        requests: [
          { status: "PAID", amountUsd: 100, createdAt: new Date("2026-12-01T00:00:00.000Z") },
          { status: "PENDING", amountUsd: 50, createdAt: new Date("2026-12-02T00:00:00.000Z") },
          { status: "APPROVED", amountUsd: 25, createdAt: new Date("2026-11-10T00:00:00.000Z") },
          { status: "REJECTED", amountUsd: 999, createdAt: new Date("2026-12-03T00:00:00.000Z") },
          { status: "DRAFT", amountUsd: 888, createdAt: new Date("2026-12-04T00:00:00.000Z") },
          { status: "CANCELLED", amountUsd: 777, createdAt: new Date("2026-12-05T00:00:00.000Z") },
        ],
        reimbursements: [
          { status: "APPROVED", amountUsd: 40, submittedAt: new Date("2026-11-20T00:00:00.000Z") },
          { status: "PAID", amountUsd: 10, submittedAt: new Date("2026-12-06T00:00:00.000Z") },
          { status: "SUBMITTED", amountUsd: 999, submittedAt: new Date("2026-12-07T00:00:00.000Z") },
          { status: "REJECTED", amountUsd: 888, submittedAt: new Date("2026-12-08T00:00:00.000Z") },
        ],
        travel: [],
      },
      now
    );
    expect(report.companyPaidUsd).toBe(100);
    expect(report.pendingUsd).toBe(75);
    expect(report.employeePaidUsd).toBe(50);
  });

  it("buckets months ascending and only includes months with data", () => {
    const report = buildReport(
      {
        requests: [
          { status: "PAID", amountUsd: 100, createdAt: new Date("2026-12-01T00:00:00.000Z") },
          { status: "PAID", amountUsd: 60, createdAt: new Date("2026-10-15T00:00:00.000Z") },
        ],
        reimbursements: [
          { status: "APPROVED", amountUsd: 30, submittedAt: new Date("2026-11-20T00:00:00.000Z") },
        ],
        travel: [],
      },
      now
    );
    expect(report.months).toEqual([
      { month: "2026-10", companyPaidUsd: 60, employeePaidUsd: 0 },
      { month: "2026-11", companyPaidUsd: 0, employeePaidUsd: 30 },
      { month: "2026-12", companyPaidUsd: 100, employeePaidUsd: 0 },
    ]);
  });

  it("computes travel variance across rows with reimbursements", () => {
    const report = buildReport(
      {
        requests: [],
        reimbursements: [],
        travel: [
          { estimatedCostUsd: 1000, reimbursementAmountsUsd: [600, 500] },
          { estimatedCostUsd: null, reimbursementAmountsUsd: [200] },
          { estimatedCostUsd: 500, reimbursementAmountsUsd: [] },
        ],
      },
      now
    );
    expect(report.travel.estimatedUsd).toBe(1000);
    expect(report.travel.actualUsd).toBe(1300);
    expect(report.travel.variancePct).toBe(30);
  });

  it("returns null variance when the estimate is zero", () => {
    const report = buildReport(
      {
        requests: [],
        reimbursements: [],
        travel: [
          { estimatedCostUsd: 0, reimbursementAmountsUsd: [100] },
          { estimatedCostUsd: null, reimbursementAmountsUsd: [] },
        ],
      },
      now
    );
    expect(report.travel.estimatedUsd).toBe(0);
    expect(report.travel.actualUsd).toBe(100);
    expect(report.travel.variancePct).toBeNull();
  });

  it("rounds totals to 2 decimals", () => {
    const report = buildReport(
      {
        requests: [
          { status: "PAID", amountUsd: 0.1, createdAt: new Date("2026-12-01T00:00:00.000Z") },
          { status: "PAID", amountUsd: 0.2, createdAt: new Date("2026-12-02T00:00:00.000Z") },
        ],
        reimbursements: [],
        travel: [],
      },
      now
    );
    expect(report.companyPaidUsd).toBe(0.3);
    expect(report.months[0].companyPaidUsd).toBe(0.3);
  });
});