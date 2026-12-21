export interface BudgetVerdict {
  allowed: boolean;
  warning: string | null;
  monthlySpendInr: number;
  additionInr: number;
  limitInr: number | null;
}

export function evaluateBudget(
  monthlySpendInr: number,
  additionInr: number,
  limitInr: number | null
): BudgetVerdict {
  const projected = monthlySpendInr + additionInr;
  if (limitInr === null) {
    return { allowed: true, warning: null, monthlySpendInr, additionInr, limitInr: null };
  }
  if (projected > limitInr) {
    return {
      allowed: false,
      warning: null,
      monthlySpendInr,
      additionInr,
      limitInr,
    };
  }
  const warning =
    projected > limitInr * 0.8
      ? `This request puts the department at ${Math.round((projected / limitInr) * 100)}% of its monthly budget limit.`
      : null;
  return { allowed: true, warning, monthlySpendInr, additionInr, limitInr };
}

export function combineWarnings(...parts: Array<string | null>): string | null {
  const present = parts.filter((p): p is string => typeof p === "string" && p.length > 0);
  return present.length > 0 ? present.join(" ") : null;
}