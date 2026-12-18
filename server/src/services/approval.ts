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