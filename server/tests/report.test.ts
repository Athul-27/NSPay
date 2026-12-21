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
          {
            status: "PAID",
            amountUsd: 10,
            submittedAt: new Date("2026-12-06T00:00:00.000Z"),
            travelCreatedAt: null,
          },
          {
            status: "APPROVED",
            amountUsd: 40,
            submittedAt: new Date("2026-11-20T00:00:00.000Z"),
            travelCreatedAt: null,
          },
          {
            status: "SUBMITTED",
            amountUsd: 999,
            submittedAt: new Date("2026-12-07T00:00:00.000Z"),
            travelCreatedAt: null,
          },
          {
            status: "REJECTED",
            amountUsd: 888,
            submittedAt: new Date("2026-12-08T00:00:00.000Z"),
            travelCreatedAt: null,
          },
        ],
        travel: [],
      },
      now
    );
    expect(report.companyPaidUsd).toBe(100);
    expect(report.pendingUsd).toBe(75);
    expect(report.employeePaidUsd).toBe(10);
    expect(report.approvedAwaitingUsd).toBe(40);
  });

  it("counts only PAID reimbursements toward employeePaidUsd and the monthly employee bucket", () => {
    const report = buildReport(
      {
        requests: [],
        reimbursements: [
          {
            status: "PAID",
            amountUsd: 10,
            submittedAt: new Date("2026-12-06T00:00:00.000Z"),
            travelCreatedAt: null,
          },
          {
            status: "APPROVED",
            amountUsd: 40,
            submittedAt: new Date("2026-12-09T00:00:00.000Z"),
            travelCreatedAt: null,
          },
          {
            status: "SUBMITTED",
            amountUsd: 999,
            submittedAt: new Date("2026-12-10T00:00:00.000Z"),
            travelCreatedAt: null,
          },
          {
            status: "REJECTED",
            amountUsd: 888,
            submittedAt: new Date("2026-12-11T00:00:00.000Z"),
            travelCreatedAt: null,
          },
        ],
        travel: [],
      },
      now
    );
    expect(report.employeePaidUsd).toBe(10);
    expect(report.months).toEqual([{ month: "2026-12", companyPaidUsd: 0, employeePaidUsd: 10 }]);
  });

  it("sums APPROVED reimbursements into approvedAwaitingUsd", () => {
    const report = buildReport(
      {
        requests: [],
        reimbursements: [
          {
            status: "APPROVED",
            amountUsd: 40,
            submittedAt: new Date("2026-11-20T00:00:00.000Z"),
            travelCreatedAt: null,
          },
          {
            status: "APPROVED",
            amountUsd: 12.5,
            submittedAt: new Date("2026-12-06T00:00:00.000Z"),
            travelCreatedAt: null,
          },
          {
            status: "PAID",
            amountUsd: 10,
            submittedAt: new Date("2026-12-07T00:00:00.000Z"),
            travelCreatedAt: null,
          },
          {
            status: "SUBMITTED",
            amountUsd: 999,
            submittedAt: new Date("2026-12-08T00:00:00.000Z"),
            travelCreatedAt: null,
          },
          {
            status: "REJECTED",
            amountUsd: 888,
            submittedAt: new Date("2026-12-09T00:00:00.000Z"),
            travelCreatedAt: null,
          },
        ],
        travel: [],
      },
      now
    );
    expect(report.approvedAwaitingUsd).toBe(52.5);
    expect(report.employeePaidUsd).toBe(10);
  });

  it("buckets months ascending and only includes months with data", () => {
    const report = buildReport(
      {
        requests: [
          { status: "PAID", amountUsd: 100, createdAt: new Date("2026-12-01T00:00:00.000Z") },
          { status: "PAID", amountUsd: 60, createdAt: new Date("2026-10-15T00:00:00.000Z") },
        ],
        reimbursements: [
          {
            status: "PAID",
            amountUsd: 30,
            submittedAt: new Date("2026-11-20T00:00:00.000Z"),
            travelCreatedAt: null,
          },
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

  it("buckets reimbursements by travel request createdAt with submittedAt fallback", () => {
    const report = buildReport(
      {
        requests: [],
        reimbursements: [
          {
            status: "PAID",
            amountUsd: 30,
            submittedAt: new Date("2026-12-05T00:00:00.000Z"),
            travelCreatedAt: new Date("2026-11-10T00:00:00.000Z"),
          },
          {
            status: "PAID",
            amountUsd: 20,
            submittedAt: new Date("2026-10-15T00:00:00.000Z"),
            travelCreatedAt: null,
          },
        ],
        travel: [],
      },
      now
    );
    expect(report.employeePaidUsd).toBe(50);
    expect(report.months).toEqual([
      { month: "2026-10", companyPaidUsd: 0, employeePaidUsd: 20 },
      { month: "2026-11", companyPaidUsd: 0, employeePaidUsd: 30 },
    ]);
  });

  it("computes travel variance across rows with qualifying reimbursements", () => {
    const report = buildReport(
      {
        requests: [],
        reimbursements: [],
        travel: [
          {
            estimatedCostUsd: 1000,
            reimbursements: [
              { status: "APPROVED", amountUsd: 600 },
              { status: "PAID", amountUsd: 500 },
            ],
          },
          {
            estimatedCostUsd: null,
            reimbursements: [{ status: "APPROVED", amountUsd: 200 }],
          },
          { estimatedCostUsd: 500, reimbursements: [] },
        ],
      },
      now
    );
    expect(report.travel.estimatedUsd).toBe(1000);
    expect(report.travel.actualUsd).toBe(1300);
    expect(report.travel.variancePct).toBe(30);
  });

  it("excludes SUBMITTED and REJECTED reimbursements from travel variance", () => {
    const report = buildReport(
      {
        requests: [],
        reimbursements: [],
        travel: [
          {
            estimatedCostUsd: 1000,
            reimbursements: [
              { status: "APPROVED", amountUsd: 400 },
              { status: "SUBMITTED", amountUsd: 999 },
              { status: "REJECTED", amountUsd: 888 },
            ],
          },
          {
            estimatedCostUsd: 700,
            reimbursements: [{ status: "SUBMITTED", amountUsd: 300 }],
          },
        ],
      },
      now
    );
    expect(report.travel.estimatedUsd).toBe(1000);
    expect(report.travel.actualUsd).toBe(400);
    expect(report.travel.variancePct).toBe(-60);
  });

  it("returns null variance when the estimate is zero", () => {
    const report = buildReport(
      {
        requests: [],
        reimbursements: [],
        travel: [
          {
            estimatedCostUsd: 0,
            reimbursements: [{ status: "PAID", amountUsd: 100 }],
          },
          { estimatedCostUsd: null, reimbursements: [] },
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