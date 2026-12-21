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
  minAmountUsd: number | null;
  maxAmountUsd: number | null;
}

function boundsCount(t: TemplateRangeLike): number {
  return (t.minAmountUsd === null ? 0 : 1) + (t.maxAmountUsd === null ? 0 : 1);
}

function rangeWidth(t: TemplateRangeLike): number {
  const min = t.minAmountUsd ?? 0;
  const max = t.maxAmountUsd ?? Number.POSITIVE_INFINITY;
  return max - min;
}

export function needsAdminRouting(template: { steps: unknown[] } | null): boolean {
  return template === null || template.steps.length === 0;
}

export function pickTemplate<T extends TemplateRangeLike>(
  templates: T[],
  amountUsd: number
): T | null {
  const matches = templates.filter((t) => {
    if (t.minAmountUsd !== null && amountUsd < t.minAmountUsd) return false;
    if (t.maxAmountUsd !== null && amountUsd > t.maxAmountUsd) return false;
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