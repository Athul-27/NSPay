export interface BudgetVerdict {
  allowed: boolean;
  warning: string | null;
  monthlySpendUsd: number;
  additionUsd: number;
  limitUsd: number | null;
}

export function evaluateBudget(
  monthlySpendUsd: number,
  additionUsd: number,
  limitUsd: number | null
): BudgetVerdict {
  const projected = monthlySpendUsd + additionUsd;
  if (limitUsd === null) {
    return { allowed: true, warning: null, monthlySpendUsd, additionUsd, limitUsd: null };
  }
  if (projected > limitUsd) {
    return {
      allowed: false,
      warning: null,
      monthlySpendUsd,
      additionUsd,
      limitUsd,
    };
  }
  const warning =
    projected > limitUsd * 0.8
      ? `This request puts the department at ${Math.round((projected / limitUsd) * 100)}% of its monthly budget limit.`
      : null;
  return { allowed: true, warning, monthlySpendUsd, additionUsd, limitUsd };
}

export function combineWarnings(...parts: Array<string | null>): string | null {
  const present = parts.filter((p): p is string => typeof p === "string" && p.length > 0);
  return present.length > 0 ? present.join(" ") : null;
}