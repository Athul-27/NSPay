export function templateOverlapWarnings(
  templates: Array<{
    id: string;
    name: string;
    type: string;
    minAmountUsd: number | null;
    maxAmountUsd: number | null;
    isActive?: boolean;
  }>
): string[] {
  const bands = templates
    .filter((t) => t.isActive !== false)
    .map((t) => ({
      id: t.id,
      name: t.name,
      type: t.type,
      min: t.minAmountUsd === null ? null : Number(t.minAmountUsd),
      max: t.maxAmountUsd === null ? null : Number(t.maxAmountUsd),
    }))
    .sort((a, b) => a.id.localeCompare(b.id));

  const warnings: string[] = [];
  for (let i = 0; i < bands.length; i += 1) {
    for (let j = i + 1; j < bands.length; j += 1) {
      const a = bands[i];
      const b = bands[j];
      if (a.type !== b.type) continue;
      const aMin = a.min === null ? Number.NEGATIVE_INFINITY : a.min;
      const aMax = a.max === null ? Number.POSITIVE_INFINITY : a.max;
      const bMin = b.min === null ? Number.NEGATIVE_INFINITY : b.min;
      const bMax = b.max === null ? Number.POSITIVE_INFINITY : b.max;
      if (aMin <= bMax && bMin <= aMax) {
        warnings.push(
          `${a.name} and ${b.name} have overlapping amount bands - pickTemplate takes the first match.`
        );
      }
    }
  }
  return warnings;
}