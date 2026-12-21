import { describe, it, expect } from "vitest";
import { buildReport } from "../src/services/report.js";

const now = new Date("2026-12-15T00:00:00.000Z");

describe("buildReport", () => {
  it("sums company-paid, pending and employee-paid buckets", () => {
    const report = buildReport(
      {
        requests: [
          { status: "PAID", amountInr: 100, createdAt: new Date("2026-12-01T00:00:00.000Z") },
          { status: "PENDING", amountInr: 50, createdAt: new Date("2026-12-02T00:00:00.000Z") },
          { status: "APPROVED", amountInr: 25, createdAt: new Date("2026-11-10T00:00:00.000Z") },
          { status: "REJECTED", amountInr: 999, createdAt: new Date("2026-12-03T00:00:00.000Z") },
          { status: "DRAFT", amountInr: 888, createdAt: new Date("2026-12-04T00:00:00.000Z") },
          { status: "CANCELLED", amountInr: 777, createdAt: new Date("2026-12-05T00:00:00.000Z") },
        ],
        reimbursements: [
          {
            status: "PAID",
            amountInr: 10,
            submittedAt: new Date("2026-12-06T00:00:00.000Z"),
            travelCreatedAt: null,
          },
          {
            status: "APPROVED",
            amountInr: 40,
            submittedAt: new Date("2026-11-20T00:00:00.000Z"),
            travelCreatedAt: null,
          },
          {
            status: "SUBMITTED",
            amountInr: 999,
            submittedAt: new Date("2026-12-07T00:00:00.000Z"),
            travelCreatedAt: null,
          },
          {
            status: "REJECTED",
            amountInr: 888,
            submittedAt: new Date("2026-12-08T00:00:00.000Z"),
            travelCreatedAt: null,
          },
        ],
        travel: [],
      },
      now
    );
    expect(report.companyPaidInr).toBe(100);
    expect(report.pendingInr).toBe(75);
    expect(report.employeePaidInr).toBe(10);
    expect(report.approvedAwaitingInr).toBe(40);
  });

  it("counts only PAID reimbursements toward employeePaidInr and the monthly employee bucket", () => {
    const report = buildReport(
      {
        requests: [],
        reimbursements: [
          {
            status: "PAID",
            amountInr: 10,
            submittedAt: new Date("2026-12-06T00:00:00.000Z"),
            travelCreatedAt: null,
          },
          {
            status: "APPROVED",
            amountInr: 40,
            submittedAt: new Date("2026-12-09T00:00:00.000Z"),
            travelCreatedAt: null,
          },
          {
            status: "SUBMITTED",
            amountInr: 999,
            submittedAt: new Date("2026-12-10T00:00:00.000Z"),
            travelCreatedAt: null,
          },
          {
            status: "REJECTED",
            amountInr: 888,
            submittedAt: new Date("2026-12-11T00:00:00.000Z"),
            travelCreatedAt: null,
          },
        ],
        travel: [],
      },
      now
    );
    expect(report.employeePaidInr).toBe(10);
    expect(report.months).toEqual([{ month: "2026-12", companyPaidInr: 0, employeePaidInr: 10 }]);
  });

  it("sums APPROVED reimbursements into approvedAwaitingInr", () => {
    const report = buildReport(
      {
        requests: [],
        reimbursements: [
          {
            status: "APPROVED",
            amountInr: 40,
            submittedAt: new Date("2026-11-20T00:00:00.000Z"),
            travelCreatedAt: null,
          },
          {
            status: "APPROVED",
            amountInr: 12.5,
            submittedAt: new Date("2026-12-06T00:00:00.000Z"),
            travelCreatedAt: null,
          },
          {
            status: "PAID",
            amountInr: 10,
            submittedAt: new Date("2026-12-07T00:00:00.000Z"),
            travelCreatedAt: null,
          },
          {
            status: "SUBMITTED",
            amountInr: 999,
            submittedAt: new Date("2026-12-08T00:00:00.000Z"),
            travelCreatedAt: null,
          },
          {
            status: "REJECTED",
            amountInr: 888,
            submittedAt: new Date("2026-12-09T00:00:00.000Z"),
            travelCreatedAt: null,
          },
        ],
        travel: [],
      },
      now
    );
    expect(report.approvedAwaitingInr).toBe(52.5);
    expect(report.employeePaidInr).toBe(10);
  });

  it("buckets months ascending and only includes months with data", () => {
    const report = buildReport(
      {
        requests: [
          { status: "PAID", amountInr: 100, createdAt: new Date("2026-12-01T00:00:00.000Z") },
          { status: "PAID", amountInr: 60, createdAt: new Date("2026-10-15T00:00:00.000Z") },
        ],
        reimbursements: [
          {
            status: "PAID",
            amountInr: 30,
            submittedAt: new Date("2026-11-20T00:00:00.000Z"),
            travelCreatedAt: null,
          },
        ],
        travel: [],
      },
      now
    );
    expect(report.months).toEqual([
      { month: "2026-10", companyPaidInr: 60, employeePaidInr: 0 },
      { month: "2026-11", companyPaidInr: 0, employeePaidInr: 30 },
      { month: "2026-12", companyPaidInr: 100, employeePaidInr: 0 },
    ]);
  });

  it("buckets reimbursements by travel request createdAt with submittedAt fallback", () => {
    const report = buildReport(
      {
        requests: [],
        reimbursements: [
          {
            status: "PAID",
            amountInr: 30,
            submittedAt: new Date("2026-12-05T00:00:00.000Z"),
            travelCreatedAt: new Date("2026-11-10T00:00:00.000Z"),
          },
          {
            status: "PAID",
            amountInr: 20,
            submittedAt: new Date("2026-10-15T00:00:00.000Z"),
            travelCreatedAt: null,
          },
        ],
        travel: [],
      },
      now
    );
    expect(report.employeePaidInr).toBe(50);
    expect(report.months).toEqual([
      { month: "2026-10", companyPaidInr: 0, employeePaidInr: 20 },
      { month: "2026-11", companyPaidInr: 0, employeePaidInr: 30 },
    ]);
  });

  it("computes travel variance across rows with qualifying reimbursements", () => {
    const report = buildReport(
      {
        requests: [],
        reimbursements: [],
        travel: [
          {
            estimatedCostInr: 1000,
            reimbursements: [
              { status: "APPROVED", amountInr: 600 },
              { status: "PAID", amountInr: 500 },
            ],
          },
          {
            estimatedCostInr: null,
            reimbursements: [{ status: "APPROVED", amountInr: 200 }],
          },
          { estimatedCostInr: 500, reimbursements: [] },
        ],
      },
      now
    );
    expect(report.travel.estimatedInr).toBe(1000);
    expect(report.travel.actualInr).toBe(1300);
    expect(report.travel.variancePct).toBe(30);
  });

  it("excludes SUBMITTED and REJECTED reimbursements from travel variance", () => {
    const report = buildReport(
      {
        requests: [],
        reimbursements: [],
        travel: [
          {
            estimatedCostInr: 1000,
            reimbursements: [
              { status: "APPROVED", amountInr: 400 },
              { status: "SUBMITTED", amountInr: 999 },
              { status: "REJECTED", amountInr: 888 },
            ],
          },
          {
            estimatedCostInr: 700,
            reimbursements: [{ status: "SUBMITTED", amountInr: 300 }],
          },
        ],
      },
      now
    );
    expect(report.travel.estimatedInr).toBe(1000);
    expect(report.travel.actualInr).toBe(400);
    expect(report.travel.variancePct).toBe(-60);
  });

  it("returns null variance when the estimate is zero", () => {
    const report = buildReport(
      {
        requests: [],
        reimbursements: [],
        travel: [
          {
            estimatedCostInr: 0,
            reimbursements: [{ status: "PAID", amountInr: 100 }],
          },
          { estimatedCostInr: null, reimbursements: [] },
        ],
      },
      now
    );
    expect(report.travel.estimatedInr).toBe(0);
    expect(report.travel.actualInr).toBe(100);
    expect(report.travel.variancePct).toBeNull();
  });

  it("rounds totals to 2 decimals", () => {
    const report = buildReport(
      {
        requests: [
          { status: "PAID", amountInr: 0.1, createdAt: new Date("2026-12-01T00:00:00.000Z") },
          { status: "PAID", amountInr: 0.2, createdAt: new Date("2026-12-02T00:00:00.000Z") },
        ],
        reimbursements: [],
        travel: [],
      },
      now
    );
    expect(report.companyPaidInr).toBe(0.3);
    expect(report.months[0].companyPaidInr).toBe(0.3);
  });
});