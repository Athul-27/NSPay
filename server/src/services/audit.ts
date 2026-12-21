import type { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma.js";

export interface AuditActor {
  id: string;
  email: string;
}

export type AuditEntityType =
  | "PurchaseRequest"
  | "Reimbursement"
  | "TravelRequest"
  | "ApprovalTemplate"
  | "BudgetPolicy"
  | "User"
  | "Auth";

export async function recordAudit(
  actor: AuditActor | null,
  action: string,
  entityType: AuditEntityType,
  entityId: string,
  details?: Prisma.InputJsonValue
): Promise<void> {
  try {
    const detailEmail =
      details !== null &&
      details !== undefined &&
      typeof details === "object" &&
      !Array.isArray(details) &&
      typeof (details as Record<string, unknown>).email === "string"
        ? ((details as Record<string, unknown>).email as string)
        : null;
    await prisma.auditLog.create({
      data: {
        actorId: actor?.id ?? null,
        actorEmail: actor?.email ?? detailEmail ?? "unknown",
        action,
        entityType,
        entityId,
        ...(details !== undefined ? { details } : {}),
      },
    });
  } catch {
  }
}
