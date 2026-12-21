import { AppError } from "../lib/errors.js";

export type StatusTransition = "DRAFT" | "SUBMITTED" | "PAID";

export function validateStatusTransition(
  current: string,
  next: StatusTransition,
  user: { id: string; role: string },
  ownerId: string
): void {
  if (next === "SUBMITTED") {
    if (current !== "DRAFT") {
      throw new AppError(400, `Only DRAFT requests can be submitted (current status: ${current})`);
    }
    if (user.role !== "ADMIN" && user.id !== ownerId) {
      throw new AppError(403, "Only the request owner or an admin can submit this request");
    }
    return;
  }
  if (next === "PAID") {
    if (current !== "APPROVED") {
      throw new AppError(400, `Only APPROVED requests can be marked as paid (current status: ${current})`);
    }
    if (user.role !== "ADMIN") {
      throw new AppError(403, "Only admins can mark a request as paid");
    }
    return;
  }
  throw new AppError(400, "Transitions to DRAFT are not allowed");
}

export function canEditRequest(status: string, stepStatuses: string[]): boolean {
  if (status === "DRAFT") return true;
  if (status !== "PENDING") return false;
  return stepStatuses.every((s) => s === "PENDING");
}

export function canCancelRequest(status: string): boolean {
  return status === "DRAFT" || status === "PENDING";
}