import { useEffect, useState } from "react";
import {
  errorMessage,
  formatDateTime,
  formatMoney,
  getPolicyVersions,
} from "../lib/api";
import type { PolicyEntityType, PolicyVersion } from "../lib/types";
import { EmptyState, ErrorBanner, Modal, Spinner } from "./ui";

export interface PolicyHistoryTarget {
  entityType: PolicyEntityType;
  entityId: string;
  title: string;
}

interface FieldDef {
  key: string;
  label: string;
  format: (value: unknown) => string;
}

type DiffEntry =
  | { kind: "field"; label: string; oldValue: string; newValue: string }
  | { kind: "steps"; oldSteps: string[]; newSteps: string[] };

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function formatText(value: unknown): string {
  return typeof value === "string" && value !== "" ? value : "—";
}

function formatActive(value: unknown): string {
  if (value === true) return "Active";
  if (value === false) return "Inactive";
  return "—";
}

function formatAmount(value: unknown): string {
  return typeof value === "number" && Number.isFinite(value)
    ? formatMoney(value, "INR")
    : "Any";
}

function formatLimit(value: unknown): string {
  return typeof value === "number" && Number.isFinite(value)
    ? formatMoney(value, "INR")
    : "—";
}

function formatCategory(value: unknown): string {
  return typeof value === "string" && value !== "" ? value : "Any";
}

function formatQuorum(value: unknown): string {
  return typeof value === "number" && Number.isFinite(value)
    ? String(value)
    : "—";
}

const TEMPLATE_FIELDS: FieldDef[] = [
  { key: "name", label: "Name", format: formatText },
  { key: "requestType", label: "Request type", format: formatText },
  { key: "isActive", label: "Status", format: formatActive },
  { key: "quorum", label: "Quorum", format: formatQuorum },
  { key: "minAmountInr", label: "Min amount", format: formatAmount },
  { key: "maxAmountInr", label: "Max amount", format: formatAmount },
];

const POLICY_FIELDS: FieldDef[] = [
  { key: "department", label: "Department", format: formatText },
  { key: "category", label: "Category", format: formatCategory },
  { key: "monthlyLimitInr", label: "Monthly limit", format: formatLimit },
  { key: "isActive", label: "Status", format: formatActive },
];

function fieldsFor(entityType: PolicyEntityType): FieldDef[] {
  return entityType === "ApprovalTemplate" ? TEMPLATE_FIELDS : POLICY_FIELDS;
}

function stepsSummary(snapshot: Record<string, unknown>): string[] {
  const steps = Array.isArray(snapshot.steps) ? snapshot.steps : [];
  return steps
    .map((step) => asRecord(step))
    .sort((a, b) => Number(a.stepOrder ?? 0) - Number(b.stepOrder ?? 0))
    .map((step) => {
      const approver = asRecord(step.approver);
      const name =
        typeof approver.name === "string" && approver.name !== ""
          ? approver.name
          : "Unknown";
      const order = typeof step.stepOrder === "number" ? step.stepOrder : "?";
      return `Step ${order}: ${name}`;
    });
}

function computeDiff(
  entityType: PolicyEntityType,
  oldSnapshot: Record<string, unknown>,
  newSnapshot: Record<string, unknown>
): DiffEntry[] {
  const entries: DiffEntry[] = [];
  for (const field of fieldsFor(entityType)) {
    const oldValue = field.format(oldSnapshot[field.key]);
    const newValue = field.format(newSnapshot[field.key]);
    if (oldValue !== newValue) {
      entries.push({ kind: "field", label: field.label, oldValue, newValue });
    }
  }
  if (entityType === "ApprovalTemplate") {
    const oldSteps = stepsSummary(oldSnapshot);
    const newSteps = stepsSummary(newSnapshot);
    if (oldSteps.join("\n") !== newSteps.join("\n")) {
      entries.push({ kind: "steps", oldSteps, newSteps });
    }
  }
  return entries;
}

export function PolicyHistoryModal({
  target,
  onClose,
}: {
  target: PolicyHistoryTarget | null;
  onClose: () => void;
}) {
  const [versions, setVersions] = useState<PolicyVersion[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  useEffect(() => {
    if (!target) {
      setVersions([]);
      setSelectedIds([]);
      setError(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    setVersions([]);
    setSelectedIds([]);
    getPolicyVersions(target.entityType, target.entityId)
      .then((res) => {
        if (!cancelled) setVersions(res.versions);
      })
      .catch((e) => {
        if (!cancelled) setError(errorMessage(e));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [target]);

  function toggleSelect(id: string) {
    setSelectedIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 2) return [prev[prev.length - 1], id];
      return [...prev, id];
    });
  }

  function versionNumber(v: PolicyVersion): number {
    return versions.length - versions.indexOf(v);
  }

  const selected = versions.filter((v) => selectedIds.includes(v.id));

  let older: PolicyVersion | null = null;
  let newer: PolicyVersion | null = null;
  if (selected.length === 2) {
    const [a, b] = selected;
    if (a.changedAt < b.changedAt) {
      older = a;
      newer = b;
    } else if (b.changedAt < a.changedAt) {
      older = b;
      newer = a;
    } else {
      older = versions.indexOf(a) > versions.indexOf(b) ? a : b;
      newer = older === a ? b : a;
    }
  }

  const diff =
    target && older && newer
      ? computeDiff(target.entityType, older.snapshot, newer.snapshot)
      : [];

  const singleRows =
    target && versions.length === 1
      ? fieldsFor(target.entityType).map((field) => ({
          label: field.label,
          value: field.format(versions[0].snapshot[field.key]),
        }))
      : [];

  const singleSteps =
    target?.entityType === "ApprovalTemplate" && versions.length === 1
      ? stepsSummary(versions[0].snapshot)
      : [];

  return (
    <Modal
      open={target !== null}
      onClose={onClose}
      title={target ? `Version history — ${target.title}` : "Version history"}
    >
      {target &&
        (loading ? (
          <Spinner />
        ) : error ? (
          <ErrorBanner message={error} />
        ) : versions.length === 0 ? (
          <EmptyState
            title="No versions"
            message="No changes have been recorded for this item yet."
          />
        ) : (
          <div className="space-y-5">
            <ul className="space-y-2">
              {versions.map((v) => {
                const checked = selectedIds.includes(v.id);
                return (
                  <li key={v.id}>
                    <label
                      className={`flex cursor-pointer items-start gap-3 rounded-control border px-4 py-3 transition-colors ${
                        checked
                          ? "border-accent/40 bg-accent-soft/40"
                          : "border-border hover:bg-surface-sunken"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSelect(v.id)}
                        className="mt-0.5 h-5 w-5 shrink-0 rounded-sm accent-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center rounded-pill bg-surface-sunken px-2.5 py-0.5 text-xs font-semibold text-ink-muted">
                            v{versionNumber(v)}
                          </span>
                          <span className="text-sm text-ink-muted">
                            {formatDateTime(v.changedAt)}
                          </span>
                        </span>
                        <span className="mt-1 block truncate text-sm text-ink-muted">
                          {v.changedBy
                            ? `${v.changedBy.name} (${v.changedBy.email})`
                            : "Unknown"}
                        </span>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>

            {versions.length === 1 ? (
              <div className="space-y-3">
                <div className="rounded-control border border-info/20 bg-info-soft px-4 py-3 text-sm text-info-strong">
                  First version — no previous state to compare.
                </div>
                <div className="space-y-2">
                  {singleRows.map((row) => (
                    <div
                      key={row.label}
                      className="flex items-baseline justify-between gap-3 rounded-control border border-border bg-surface-sunken px-4 py-2.5"
                    >
                      <span className="text-xs font-medium uppercase tracking-wide text-ink-faint">
                        {row.label}
                      </span>
                      <span className="text-right text-sm font-medium text-ink">
                        {row.value}
                      </span>
                    </div>
                  ))}
                </div>
                {singleSteps.length > 0 && (
                  <div className="rounded-control border border-border bg-surface-sunken px-4 py-3">
                    <p className="text-xs font-medium uppercase tracking-wide text-ink-faint">
                      Approval steps
                    </p>
                    <ul className="mt-2 space-y-1 text-sm text-ink-muted">
                      {singleSteps.map((step) => (
                        <li key={step}>{step}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ) : older && newer ? (
              <div className="space-y-3 border-t border-border pt-5">
                <p className="text-sm font-medium text-ink">
                  Comparing v{versionNumber(older)} → v{versionNumber(newer)}
                </p>
                {diff.length === 0 ? (
                  <p className="text-sm text-ink-muted">
                    No field changes between these versions.
                  </p>
                ) : (
                  diff.map((entry) =>
                    entry.kind === "field" ? (
                      <div
                        key={entry.label}
                        className="rounded-control border border-border bg-surface-sunken px-4 py-3"
                      >
                        <p className="text-xs font-medium uppercase tracking-wide text-ink-faint">
                          {entry.label}
                        </p>
                        <p className="mt-1.5 break-words text-sm">
                          <span className="text-ink-muted line-through">
                            {entry.oldValue}
                          </span>
                          <span className="mx-2 text-ink-faint">→</span>
                          <span className="font-medium text-ink">
                            {entry.newValue}
                          </span>
                        </p>
                      </div>
                    ) : (
                      <div
                        key="steps"
                        className="rounded-control border border-border bg-surface-sunken px-4 py-3"
                      >
                        <p className="text-xs font-medium uppercase tracking-wide text-ink-faint">
                          Approval steps
                        </p>
                        <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <div>
                            <p className="text-xs font-medium text-ink-muted">
                              v{versionNumber(older)}
                            </p>
                            <ul className="mt-1 space-y-1 text-sm text-ink-muted">
                              {entry.oldSteps.length === 0 ? (
                                <li>None</li>
                              ) : (
                                entry.oldSteps.map((step) => (
                                  <li key={step}>{step}</li>
                                ))
                              )}
                            </ul>
                          </div>
                          <div>
                            <p className="text-xs font-medium text-ink-muted">
                              v{versionNumber(newer)}
                            </p>
                            <ul className="mt-1 space-y-1 text-sm text-ink-muted">
                              {entry.newSteps.length === 0 ? (
                                <li>None</li>
                              ) : (
                                entry.newSteps.map((step) => (
                                  <li key={step}>{step}</li>
                                ))
                              )}
                            </ul>
                          </div>
                        </div>
                      </div>
                    )
                  )
                )}
              </div>
            ) : (
              <p className="text-sm text-ink-muted">
                {selected.length === 0
                  ? "Select two versions to see what changed."
                  : "Select one more version to compare."}
              </p>
            )}
          </div>
        ))}
    </Modal>
  );
}