import type { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma.js";

export type PolicyEntityType = "ApprovalTemplate" | "BudgetPolicy";

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function decimalToNumber(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return value;
  if (typeof value === "bigint") return Number(value);
  if (typeof value === "string") return Number(value);
  if (typeof value === "object") {
    const candidate = value as { toNumber?: unknown; toString?: unknown };
    if (typeof candidate.toNumber === "function") {
      return Number((candidate.toNumber as () => unknown).call(value));
    }
    if (typeof candidate.toString === "function") {
      return Number((candidate.toString as () => unknown).call(value));
    }
    return Number(value);
  }
  return Number(value);
}

function serializeDate(value: unknown): unknown {
  return value instanceof Date ? value.toISOString() : value;
}

export function snapshotTemplate(template: unknown): Record<string, unknown> {
  const source = asRecord(template);
  const rawSteps = Array.isArray(source.steps) ? source.steps : [];
  const steps = [...rawSteps]
    .sort((a, b) => Number(asRecord(a).stepOrder ?? 0) - Number(asRecord(b).stepOrder ?? 0))
    .map((step) => {
      const record = asRecord(step);
      const snapshot: Record<string, unknown> = {};
      if (record.id !== undefined) snapshot.id = record.id;
      if (record.templateId !== undefined) snapshot.templateId = record.templateId;
      snapshot.approverId = record.approverId;
      snapshot.stepOrder = record.stepOrder;
      if (record.approver !== null && record.approver !== undefined) {
        const approver = asRecord(record.approver);
        const approverSnapshot: Record<string, unknown> = {};
        if (approver.id !== undefined) approverSnapshot.id = approver.id;
        if (approver.name !== undefined) approverSnapshot.name = approver.name;
        if (approver.email !== undefined) approverSnapshot.email = approver.email;
        snapshot.approver = approverSnapshot;
      }
      return snapshot;
    });
  return {
    id: source.id,
    name: source.name,
    requestType: source.requestType,
    isActive: source.isActive,
    quorum: source.quorum,
    minAmountInr: decimalToNumber(source.minAmountInr),
    maxAmountInr: decimalToNumber(source.maxAmountInr),
    createdAt: serializeDate(source.createdAt),
    steps,
  };
}

export function snapshotBudgetPolicy(policy: unknown): Record<string, unknown> {
  const source = asRecord(policy);
  return {
    id: source.id,
    department: source.department,
    category: source.category ?? null,
    monthlyLimitInr: decimalToNumber(source.monthlyLimitInr),
    isActive: source.isActive,
  };
}

export async function recordPolicyVersion(
  entityType: PolicyEntityType,
  entityId: string,
  snapshot: unknown,
  changedById: string | null
): Promise<void> {
  try {
    await prisma.policyVersion.create({
      data: {
        entityType,
        entityId,
        snapshot: snapshot as Prisma.InputJsonValue,
        changedById,
      },
    });
  } catch {
  }
}
