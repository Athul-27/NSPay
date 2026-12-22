import type { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { findDuplicateRequests } from "./duplicate.js";

export interface AnomalyWarning {
  code: string;
  severity: "info" | "warn";
  message: string;
}

export interface AnomalyInput {
  amountInr: number;
  department: string;
  type: string;
  requesterId: string;
  excludeRequestId?: string;
  title?: string;
}

const HIGH_VALUE_INR = 500_000;
const VELOCITY_MIN_REQUESTS = 5;
const OUTLIER_MIN_SAMPLES = 5;
const OUTLIER_SIGMAS = 2;
const MEDIAN_MULTIPLIER = 5;

function meanOf(values: number[]): number {
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

function stddevOf(values: number[], avg: number): number {
  const variance =
    values.reduce((sum, v) => sum + (v - avg) * (v - avg), 0) / values.length;
  return Math.sqrt(variance);
}

function medianOf(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

export async function detectAnomalies(input: AnomalyInput): Promise<AnomalyWarning[]> {
  try {
    const warnings: AnomalyWarning[] = [];
    const now = Date.now();
    const ninetyDaysAgo = new Date(now - 90 * 24 * 60 * 60 * 1000);
    const dayAgo = new Date(now - 24 * 60 * 60 * 1000);
    const thirtyDaysAgo = new Date(now - 30 * 24 * 60 * 60 * 1000);
    const excludeClause: Prisma.PurchaseRequestWhereInput = input.excludeRequestId
      ? { id: { not: input.excludeRequestId } }
      : {};

    const deptWhere: Prisma.PurchaseRequestWhereInput = {
      department: input.department,
      status: { in: ["APPROVED", "PENDING"] },
      createdAt: { gte: ninetyDaysAgo },
      amountInr: { not: null },
      ...excludeClause,
    };
    const velocityWhere: Prisma.PurchaseRequestWhereInput = {
      createdById: input.requesterId,
      createdAt: { gte: dayAgo },
      ...excludeClause,
    };

    const [deptRows, velocityCount] = await Promise.all([
      prisma.purchaseRequest.findMany({ where: deptWhere, select: { amountInr: true } }),
      prisma.purchaseRequest.count({ where: velocityWhere }),
    ]);

    const amounts = deptRows.map((row) => Number(row.amountInr));
    const outlierReasons: string[] = [];
    if (amounts.length >= OUTLIER_MIN_SAMPLES) {
      const avg = meanOf(amounts);
      if (input.amountInr > avg + OUTLIER_SIGMAS * stddevOf(amounts, avg)) {
        outlierReasons.push(
          `more than ${OUTLIER_SIGMAS} standard deviations above the ${input.department} 90-day mean of ${Math.round(avg)} INR`
        );
      }
    }
    if (amounts.length > 0) {
      const med = medianOf(amounts);
      if (med > 0 && input.amountInr > MEDIAN_MULTIPLIER * med) {
        outlierReasons.push(
          `more than ${MEDIAN_MULTIPLIER}x the ${input.department} 90-day median of ${med} INR`
        );
      }
    }
    if (outlierReasons.length > 0) {
      warnings.push({
        code: "amount.outlier",
        severity: "warn",
        message: `Request amount ${input.amountInr} INR is ${outlierReasons.join(" and ")}.`,
      });
    }

    if (velocityCount >= VELOCITY_MIN_REQUESTS) {
      warnings.push({
        code: "velocity",
        severity: "warn",
        message: `This requester created ${velocityCount} requests in the last 24 hours.`,
      });
    }

    if (input.amountInr > HIGH_VALUE_INR) {
      warnings.push({
        code: "high.value.single",
        severity: "info",
        message: `Request amount ${input.amountInr} INR exceeds ${HIGH_VALUE_INR} INR - a large single purchase worth a second look.`,
      });
    }

    if (input.title !== undefined) {
      const dupWhere: Prisma.PurchaseRequestWhereInput = {
        createdAt: { gte: thirtyDaysAgo },
        amountInr: { gte: input.amountInr * 0.99, lte: input.amountInr * 1.0102 },
        ...excludeClause,
      };
      const candidates = await prisma.purchaseRequest.findMany({
        where: dupWhere,
        select: { id: true, title: true, amountInr: true, createdById: true },
      });
      const matches = findDuplicateRequests(
        { createdById: input.requesterId, amountInr: input.amountInr, title: input.title },
        candidates.map((row) => ({ ...row, amountInr: Number(row.amountInr) }))
      );
      if (matches.length > 0) {
        warnings.push({
          code: "duplicate.pattern",
          severity: "warn",
          message: `${matches.length} request(s) with a matching title and amount were created in the last 30 days.`,
        });
      }
    }

    return warnings;
  } catch {
    return [];
  }
}