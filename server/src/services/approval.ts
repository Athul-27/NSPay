export const SLA_HOURS = 48;

export function slaDueAt(from: Date = new Date()): Date {
  return new Date(from.getTime() + SLA_HOURS * 60 * 60 * 1000);
}

export function isOverdue(
  dueAt: Date | null | undefined,
  status: string,
  now: Date = new Date()
): boolean {
  return status === "PENDING" && dueAt !== null && dueAt !== undefined && dueAt.getTime() < now.getTime();
}

export function activateFirstStep(
  rows: Array<{ approverId: string; stepOrder: number; templateId: string | null }>,
  now: Date = new Date()
): Array<{ approverId: string; stepOrder: number; templateId: string | null; dueAt: Date | null }> {
  if (rows.length === 0) return [];
  const firstOrder = Math.min(...rows.map((r) => r.stepOrder));
  return rows.map((row) =>
    row.stepOrder === firstOrder ? { ...row, dueAt: slaDueAt(now) } : { ...row, dueAt: null }
  );
}

export function enrichApprovalSteps<T extends Record<string, unknown>>(steps: T[]) {
  return steps.map((step) => {
    const rawDecisions = Array.isArray(step.decisions) ? step.decisions : [];
    const template = step.template as { quorum?: unknown } | null | undefined;
    const quorumValue =
      typeof template?.quorum === "number"
        ? template.quorum
        : typeof step.quorum === "number"
          ? step.quorum
          : 1;
    const decisions = rawDecisions.map((raw) => {
      const d = raw as Record<string, unknown>;
      const approverObj =
        d.approver !== null && typeof d.approver === "object"
          ? (d.approver as Record<string, unknown>)
          : null;
      const approverId =
        typeof d.approverId === "string"
          ? d.approverId
          : typeof approverObj?.id === "string"
            ? approverObj.id
            : null;
      const approverName =
        typeof d.approverName === "string"
          ? d.approverName
          : typeof approverObj?.name === "string"
            ? approverObj.name
            : typeof d.name === "string"
              ? d.name
              : null;
      return {
        id: d.id ?? null,
        stepId: d.stepId ?? step.id ?? null,
        approverId,
        approverName,
        name: approverName,
        approver: approverId
          ? { id: approverId, name: approverName }
          : approverObj
            ? { id: approverObj.id ?? null, name: approverObj.name ?? null }
            : null,
        decision: d.decision,
        comment: d.comment ?? null,
        decidedAt: d.decidedAt,
      };
    });
    const approvalsCount = new Set(
      decisions.filter((d) => d.decision === "APPROVED").map((d) => d.approverId)
    ).size;
    return { ...step, quorum: quorumValue === 2 ? 2 : 1, approvalsCount, decisions };
  });
}

export interface StepLike {
  stepOrder: number;
  status: string;
}

export function currentStep<T extends StepLike>(steps: T[]): T | null {
  const pending = steps
    .filter((s) => s.status === "PENDING")
    .sort((a, b) => a.stepOrder - b.stepOrder);
  return pending[0] ?? null;
}

export function chainComplete(steps: StepLike[]): boolean {
  return steps.length > 0 && steps.every((s) => s.status !== "PENDING");
}

export function chainApproved(steps: StepLike[]): boolean {
  return chainComplete(steps) && steps.every((s) => s.status === "APPROVED");
}

export interface TemplateRangeLike {
  minAmountInr: number | null;
  maxAmountInr: number | null;
}

function boundsCount(t: TemplateRangeLike): number {
  return (t.minAmountInr === null ? 0 : 1) + (t.maxAmountInr === null ? 0 : 1);
}

function rangeWidth(t: TemplateRangeLike): number {
  const min = t.minAmountInr ?? 0;
  const max = t.maxAmountInr ?? Number.POSITIVE_INFINITY;
  return max - min;
}

export function needsAdminRouting(template: { steps: unknown[] } | null): boolean {
  return template === null || template.steps.length === 0;
}

export function pickTemplate<T extends TemplateRangeLike>(
  templates: T[],
  amountInr: number
): T | null {
  const matches = templates.filter((t) => {
    if (t.minAmountInr !== null && amountInr < t.minAmountInr) return false;
    if (t.maxAmountInr !== null && amountInr > t.maxAmountInr) return false;
    return true;
  });
  if (matches.length === 0) return null;
  const sorted = [...matches].sort((a, b) => {
    const byBounds = boundsCount(b) - boundsCount(a);
    if (byBounds !== 0) return byBounds;
    return rangeWidth(a) - rangeWidth(b);
  });
  return sorted[0] ?? null;
}

function bandLowerBound(value: unknown): number {
  if (value === null || value === undefined) return Number.NEGATIVE_INFINITY;
  return Number(value);
}

function bandUpperBound(value: unknown): number {
  if (value === null || value === undefined) return Number.POSITIVE_INFINITY;
  return Number(value);
}

export function templateOverlapWarnings(
  templates: Array<{
    id: string;
    name: string;
    type: string;
    minAmountInr: unknown;
    maxAmountInr: unknown;
    isActive: boolean;
  }>
): string[] {
  const active = templates.filter((t) => t.isActive);
  const pairs: Array<{ aId: string; bId: string; aName: string; bName: string }> = [];
  for (const a of active) {
    for (const b of active) {
      if (a.id >= b.id || a.type !== b.type) continue;
      const aMin = bandLowerBound(a.minAmountInr);
      const aMax = bandUpperBound(a.maxAmountInr);
      const bMin = bandLowerBound(b.minAmountInr);
      const bMax = bandUpperBound(b.maxAmountInr);
      if (aMin <= bMax && bMin <= aMax) {
        pairs.push({ aId: a.id, bId: b.id, aName: a.name, bName: b.name });
      }
    }
  }
  pairs.sort((x, y) => {
    if (x.aId !== y.aId) return x.aId < y.aId ? -1 : 1;
    return x.bId < y.bId ? -1 : 1;
  });
  return pairs.map(
    (p) =>
      `${p.aName} and ${p.bName} have overlapping amount bands - pickTemplate takes the first match.`
  );
}