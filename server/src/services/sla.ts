import { prisma } from "../lib/prisma.js";
import { notify } from "./notifications.js";

export const SLA_REMINDER_GRACE_HOURS = 24;
export const SLA_REMINDER_TYPE = "sla.reminder";
export const SLA_REMINDER_INTERVAL_MS = 15 * 60 * 1000;

export function slaRemindersEnabled(
  env: NodeJS.ProcessEnv = process.env
): boolean {
  const raw = env.SLA_REMINDERS_ENABLED;
  if (raw !== undefined && raw !== "") {
    return raw === "true" || raw === "1";
  }
  return env.NODE_ENV !== "production";
}

export function slaReminderCutoff(now: Date = new Date()): Date {
  return new Date(now.getTime() - SLA_REMINDER_GRACE_HOURS * 60 * 60 * 1000);
}

export async function runSlaReminders(now: Date = new Date()): Promise<number> {
  const cutoff = slaReminderCutoff(now);
  const steps = await prisma.approvalStep.findMany({
    where: { status: "PENDING", dueAt: { lt: cutoff } },
    include: { request: { select: { id: true, title: true } } },
  });
  let created = 0;
  for (const step of steps) {
    const existing = await prisma.notification.findMany({
      where: { userId: step.approverId, type: SLA_REMINDER_TYPE },
    });
    if (existing.some((n) => n.message.includes(step.requestId))) continue;
    const title = step.request?.title ?? step.requestId;
    await notify(
      step.approverId,
      SLA_REMINDER_TYPE,
      "Approval overdue",
      `Approval for request ${step.requestId} ("${title}") is overdue. Please review it as soon as possible.`
    );
    created += 1;
  }
  return created;
}
