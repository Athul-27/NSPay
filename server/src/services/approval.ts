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
    minAmountUsd: unknown;
    maxAmountUsd: unknown;
    isActive: boolean;
  }>
): string[] {
  const active = templates.filter((t) => t.isActive);
  const pairs: Array<{ aId: string; bId: string; aName: string; bName: string }> = [];
  for (const a of active) {
    for (const b of active) {
      if (a.id >= b.id || a.type !== b.type) continue;
      const aMin = bandLowerBound(a.minAmountUsd);
      const aMax = bandUpperBound(a.maxAmountUsd);
      const bMin = bandLowerBound(b.minAmountUsd);
      const bMax = bandUpperBound(b.maxAmountUsd);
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