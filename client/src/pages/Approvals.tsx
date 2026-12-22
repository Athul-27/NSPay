import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  ApiError,
  approveRequest,
  bulkDecide,
  errorMessage,
  formatMoney,
  formatDate,
  formatDateTime,
  pendingApprovals,
  rejectRequest,
  type BulkDecideResult,
} from "../lib/api";
import type { PurchaseRequest } from "../lib/types";
import {
  Button,
  Card,
  EmptyState,
  ErrorBanner,
  Field,
  Input,
  Modal,
  PageSpinner,
  Select,
  StatusBadge,
  Textarea,
  TypeBadge,
} from "../components/ui";
import { useToast } from "../components/Toast";

interface Decision {
  request: PurchaseRequest;
  action: "approve" | "reject";
}

function ApprovalsIcon() {
  return (
    <svg
      className="h-5 w-5"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
    >
      <circle cx="10" cy="10" r="7.25" />
      <path strokeLinecap="round" strokeLinejoin="round" d="m7 10.25 2.1 2.1L13.25 8" />
    </svg>
  );
}

function RequestIcon() {
  return (
    <svg
      className="h-4.5 w-4.5"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="M5 3.5h7l3 3v10H5v-13Z" />
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 3.5v3h3" />
      <path strokeLinecap="round" d="M7.5 10h5M7.5 13h3" />
    </svg>
  );
}

function currentStepOrder(req: PurchaseRequest): number {
  if (req.myStepOrder != null) return req.myStepOrder;
  const pending = req.approvalSteps.find((s) => s.status === "PENDING");
  return pending ? pending.stepOrder : 1;
}

const HIGH_VALUE_INR = 200000;

type SavedView = "all" | "awaiting-me" | "high-value";
const VIEWS: { id: SavedView; label: string }[] = [
  { id: "all", label: "All" },
  { id: "awaiting-me", label: "Awaiting me" },
  { id: "high-value", label: "High value" },
];

type SortOption = "newest" | "oldest" | "amount-desc" | "amount-asc";
const SORT_OPTIONS: { id: SortOption; label: string }[] = [
  { id: "newest", label: "Newest first" },
  { id: "oldest", label: "Oldest first" },
  { id: "amount-desc", label: "Amount: high to low" },
  { id: "amount-asc", label: "Amount: low to high" },
];

function inrValue(r: PurchaseRequest): number | null {
  if (r.amountInr != null) return r.amountInr;
  return r.currency === "INR" ? r.amount : null;
}

function slaInfo(req: PurchaseRequest): { dueAt: string | null; overdue: boolean } {
  const step =
    req.myStepOrder != null
      ? req.approvalSteps.find((s) => s.stepOrder === req.myStepOrder)
      : req.approvalSteps.find((s) => s.status === "PENDING");
  const dueAt = req.dueAt ?? step?.dueAt ?? null;
  const overdue =
    req.overdue === true ||
    step?.overdue === true ||
    (dueAt != null && new Date(dueAt).getTime() < Date.now());
  return { dueAt, overdue };
}

function isAwaitingMe(req: PurchaseRequest): boolean {
  if (req.myStepOrder == null) return false;
  const pendingOrders = req.approvalSteps
    .filter((s) => s.status === "PENDING")
    .map((s) => s.stepOrder);
  return pendingOrders.length > 0 && Math.min(...pendingOrders) === req.myStepOrder;
}

export default function Approvals() {
  const toast = useToast();
  const [requests, setRequests] = useState<PurchaseRequest[]>([]);
  const [search, setSearch] = useState("");
  const [view, setView] = useState<SavedView>("all");
  const [sort, setSort] = useState<SortOption>("newest");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [decision, setDecision] = useState<Decision | null>(null);
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkDecision, setBulkDecision] = useState<"APPROVE" | "REJECT" | null>(null);
  const [bulkComment, setBulkComment] = useState("");
  const [bulkSubmitting, setBulkSubmitting] = useState(false);
  const [bulkError, setBulkError] = useState<string | null>(null);
  const [bulkSummary, setBulkSummary] = useState<{
    succeeded: number;
    failures: BulkDecideResult[];
    decision: "APPROVE" | "REJECT";
  } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await pendingApprovals();
      setRequests(res.requests);
      setSelectedIds((prev) => {
        if (prev.size === 0) return prev;
        const next = new Set([...prev].filter((id) => res.requests.some((r) => r.id === id)));
        return next.size === prev.size ? prev : next;
      });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!success) return;
    const t = window.setTimeout(() => setSuccess(null), 4000);
    return () => window.clearTimeout(t);
  }, [success]);

  const visibleRequests = useMemo(() => {
    const query = search.trim().toLowerCase();
    const filtered = requests.filter((req) => {
      if (view === "awaiting-me" && !isAwaitingMe(req)) return false;
      if (view === "high-value") {
        const value = inrValue(req);
        if (value == null || value < HIGH_VALUE_INR) return false;
      }
      if (!query) return true;
      return [req.title, req.description, req.department, req.projectId ?? "", req.createdBy.name].some(
        (value) => value.toLowerCase().includes(query),
      );
    });
    return [...filtered].sort((a, b) => {
      if (sort === "newest" || sort === "oldest") {
        const cmp = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
        return sort === "newest" ? -cmp : cmp;
      }
      const aValue = inrValue(a);
      const bValue = inrValue(b);
      if (aValue == null && bValue == null) return 0;
      if (aValue == null) return 1;
      if (bValue == null) return -1;
      return sort === "amount-desc" ? bValue - aValue : aValue - bValue;
    });
  }, [requests, search, view, sort]);

  function clearFilters() {
    setSearch("");
    setView("all");
    setSort("newest");
  }

  function openDecision(request: PurchaseRequest, action: "approve" | "reject") {
    setDecision({ request, action });
    setComment("");
    setActionError(null);
  }

  async function confirmDecision() {
    if (!decision) return;
    setSubmitting(true);
    setActionError(null);
    try {
      const text = comment.trim() || undefined;
      const res =
        decision.action === "approve"
          ? await approveRequest(decision.request.id, text)
          : await rejectRequest(decision.request.id, text);
      if (res.quorumPending) {
        setSuccess(
          `Approval recorded for "${decision.request.title}" — ${res.approvalsCount ?? 1} of ${
            res.quorum ?? 2
          } approvals in; waiting on the other approver`
        );
      } else {
        setSuccess(
          decision.action === "approve"
            ? `Approved "${decision.request.title}"`
            : `Rejected "${decision.request.title}"`
        );
      }
      setDecision(null);
      await load();
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        toast.error(errorMessage(e));
        setDecision(null);
        void load();
      } else {
        setActionError(errorMessage(e));
      }
    } finally {
      setSubmitting(false);
    }
  }

  function toggleSelected(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function selectAllVisible() {
    setSelectedIds(new Set(visibleRequests.map((req) => req.id)));
  }

  function openBulk(decision: "APPROVE" | "REJECT") {
    setBulkDecision(decision);
    setBulkComment("");
    setBulkError(null);
  }

  async function confirmBulk() {
    if (!bulkDecision || selectedIds.size === 0) return;
    const ids = [...selectedIds];
    const decision = bulkDecision;
    setBulkSubmitting(true);
    setBulkError(null);
    try {
      const res = await bulkDecide(ids, decision, bulkComment.trim() || undefined);
      const failures = res.results.filter((result) => !result.ok);
      const succeeded = res.results.length - failures.length;
      setBulkSummary({ succeeded, failures, decision });
      setBulkDecision(null);
      setSelectedIds(new Set());
      if (succeeded > 0) {
        toast.success(
          `${succeeded} request${succeeded === 1 ? "" : "s"} ${decision === "APPROVE" ? "approved" : "rejected"}`
        );
      }
      if (failures.length > 0) {
        toast.error(
          `${failures.length} failed: ${failures
            .map((failure) => `${failure.requestId}: ${failure.error ?? "Failed"}`)
            .join("; ")}`
        );
      }
      await load();
    } catch (e) {
      setBulkError(errorMessage(e));
    } finally {
      setBulkSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="mb-8 flex items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-control bg-accent-soft text-accent-strong">
          <ApprovalsIcon />
        </div>
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.02em] text-ink">Approvals</h1>
          <p className="mt-1 text-sm text-ink-muted">Requests waiting for your decision</p>
        </div>
      </div>

      {success && (
        <div className="flex items-start gap-2.5 rounded-control border border-success/15 bg-success-soft px-4 py-3 text-sm text-success-strong">
          <svg
            className="mt-0.5 h-4 w-4 shrink-0"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.8}
          >
            <circle cx="10" cy="10" r="7.25" />
            <path strokeLinecap="round" strokeLinejoin="round" d="m7 10 2 2 4-4.5" />
          </svg>
          <span>{success}</span>
        </div>
      )}

      {error && <ErrorBanner message={error} />}

      {bulkSummary && (
        <div className="flex items-start justify-between gap-4 rounded-control border border-border bg-surface px-4 py-3 shadow-card">
          <p className="text-sm text-ink">
            Bulk {bulkSummary.decision === "APPROVE" ? "approval" : "rejection"}:{" "}
            {bulkSummary.succeeded} succeeded
            {bulkSummary.failures.length > 0 &&
              `, ${bulkSummary.failures.length} failed — ${bulkSummary.failures
                .map((failure) => `${failure.requestId}: ${failure.error ?? "Failed"}`)
                .join("; ")}`}
          </p>
          <button
            type="button"
            aria-label="Dismiss bulk result"
            onClick={() => setBulkSummary(null)}
            className="shrink-0 rounded-sm p-1 text-ink-faint transition-colors hover:bg-surface-sunken hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <svg
              className="h-4 w-4"
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.8}
            >
              <path strokeLinecap="round" d="m5 5 10 10M15 5l-10 10" />
            </svg>
          </button>
        </div>
      )}

      <Card className="p-5">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex flex-wrap gap-2" role="group" aria-label="Saved views">
            {VIEWS.map((v) => (
              <button
                key={v.id}
                type="button"
                aria-pressed={view === v.id}
                onClick={() => setView(v.id)}
                className={`rounded-pill px-4 py-2.5 text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                  view === v.id
                    ? "bg-accent text-white shadow-control"
                    : "border border-border bg-surface text-ink-muted shadow-control hover:border-border-strong hover:text-ink"
                }`}
              >
                {v.label}
              </button>
            ))}
          </div>
          <div className="min-w-52 flex-1">
            <span className="mb-2 block text-[13px] font-medium text-ink-muted">Search</span>
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search title, description, department, project, or requester..."
            />
          </div>
          <Field label="Sort">
            <Select value={sort} onChange={(e) => setSort(e.target.value as SortOption)}>
              {SORT_OPTIONS.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </Card>

      {selectedIds.size > 0 && (
        <div
          role="region"
          aria-label="Bulk actions"
          className="flex flex-wrap items-center gap-3 rounded-control border border-accent/20 bg-accent-soft px-4 py-3 shadow-card"
        >
          <span className="text-sm font-medium text-accent-strong">
            {selectedIds.size} selected
          </span>
          {visibleRequests.length > 0 && selectedIds.size < visibleRequests.length && (
            <Button type="button" variant="ghost" onClick={selectAllVisible}>
              Select all visible
            </Button>
          )}
          <div className="ml-auto flex flex-wrap items-center gap-3">
            <Button type="button" variant="secondary" onClick={() => setSelectedIds(new Set())}>
              Clear selection
            </Button>
            <Button type="button" onClick={() => openBulk("APPROVE")}>
              Approve selected
            </Button>
            <Button type="button" variant="danger" onClick={() => openBulk("REJECT")}>
              Reject selected
            </Button>
          </div>
        </div>
      )}

      {loading ? (
        <PageSpinner />
      ) : visibleRequests.length === 0 ? (
        requests.length === 0 && !search.trim() && view === "all" ? (
          <EmptyState
            title="You're all caught up"
            message="No requests are waiting for your approval."
          />
        ) : (
          <EmptyState
            title="No approvals match your filters"
            message="No requests match your search or saved view."
            action={
              <Button variant="secondary" onClick={clearFilters}>
                Clear filters
              </Button>
            }
          />
        )
      ) : (
        <div className="space-y-6">
          {visibleRequests.map((req) => {
            const myStep = currentStepOrder(req);
            const sla = slaInfo(req);
            const selected = selectedIds.has(req.id);
            const decisionLines = req.approvalSteps.flatMap((step) =>
              (step.decisions ?? []).map((d, i) => ({ step, d, key: `${step.id}-${i}` }))
            );
            return (
              <Card
                key={req.id}
                className={`p-4 sm:p-6${selected ? " border-accent/40 ring-1 ring-accent/30" : ""}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="flex min-w-0 gap-3.5">
                    <input
                      type="checkbox"
                      aria-label={`Select ${req.title} for bulk decision`}
                      checked={selected}
                      onChange={() => toggleSelected(req.id)}
                      className="mt-2.5 h-4 w-4 shrink-0 cursor-pointer accent-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                    />
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-control bg-accent-soft text-accent-strong">
                      <RequestIcon />
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-3">
                        <Link
                          to={`/requests/${req.id}`}
                          className="text-base font-semibold tracking-[-0.01em] text-ink transition-colors hover:text-accent"
                        >
                          {req.title}
                        </Link>
                        <TypeBadge type={req.type} />
                        <StatusBadge status={req.status} />
                        {sla.overdue ? (
                          <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-pill bg-danger-soft px-3 py-1.5 text-xs font-medium text-danger-strong">
                            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-danger" />
                            Overdue
                            {sla.dueAt && ` · Due ${formatDateTime(sla.dueAt)}`}
                          </span>
                        ) : sla.dueAt ? (
                          <span className="text-xs text-ink-muted">
                            Due {formatDateTime(sla.dueAt)}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1 text-sm tabular-nums text-ink-muted">
                        {req.createdBy.name} · {req.department} ·{" "}
                        {formatMoney(req.amount, req.currency)} · {formatDate(req.createdAt)}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 gap-3">
                    <Button type="button" onClick={() => openDecision(req, "approve")}>
                      Approve
                    </Button>
                    <Button
                      type="button"
                      variant="danger"
                      onClick={() => openDecision(req, "reject")}
                    >
                      Reject
                    </Button>
                  </div>
                </div>

                <div className="mt-5 rounded-control border border-accent/15 bg-accent-soft px-5 py-4 text-sm font-medium tabular-nums text-accent-strong">
                  Your decision is step {myStep} of {req.approvalSteps.length}
                </div>

                <div className="mt-5 flex flex-wrap gap-3">
                  {req.approvalSteps.map((step) => {
                    const active = step.status === "PENDING" && step.stepOrder === myStep;
                    const quorum = step.quorum === 2 ? 2 : 1;
                    const approvalsCount = step.approvalsCount ?? 0;
                    return (
                      <div
                        key={step.id}
                        className={`flex flex-wrap items-center gap-3 rounded-control border px-5 py-4 text-sm tabular-nums ${
                          active
                            ? "border-accent/40 bg-accent-soft ring-1 ring-accent/30"
                            : "border-border bg-surface-sunken"
                        }`}
                      >
                        <span className="font-medium text-ink">Step {step.stepOrder}</span>
                        <span className="text-ink-muted">{step.approver.name}</span>
                        <StatusBadge status={step.status} />
                        {quorum === 2 && (
                          <span className="inline-flex items-center gap-2 whitespace-nowrap rounded-pill bg-surface px-3 py-1.5 text-xs font-medium text-ink-muted ring-1 ring-border">
                            <span className="flex items-center gap-1" aria-hidden="true">
                              {Array.from({ length: quorum }).map((_, i) => (
                                <span
                                  key={i}
                                  className={`h-1.5 w-1.5 rounded-full ${
                                    i < approvalsCount ? "bg-success" : "bg-border-strong"
                                  }`}
                                />
                              ))}
                            </span>
                            {approvalsCount} of {quorum} approvals
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>

                {decisionLines.length > 0 && (
                  <ul className="mt-3 space-y-1.5">
                    {decisionLines.map(({ step, d, key }) => (
                      <li
                        key={key}
                        className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-ink-muted"
                      >
                        <span className="font-medium text-ink">
                          {d.approverName ?? "Approver"}
                        </span>
                        <span
                          className={
                            d.decision === "APPROVED"
                              ? "font-medium text-success-strong"
                              : "font-medium text-danger-strong"
                          }
                        >
                          {d.decision === "APPROVED" ? "approved" : "rejected"}
                        </span>
                        {d.decidedAt && (
                          <time dateTime={d.decidedAt}>{formatDateTime(d.decidedAt)}</time>
                        )}
                        {step.quorum === 2 && (
                          <span>
                            · {step.approvalsCount ?? 0} of {step.quorum} approvals in
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            );
          })}
        </div>
      )}

      <Modal
        open={decision !== null}
        onClose={() => setDecision(null)}
        title={decision?.action === "approve" ? "Approve request" : "Reject request"}
      >
        <div className="space-y-5">
          <p className="text-sm leading-relaxed text-ink-muted">
            {decision?.action === "approve"
              ? `Approve "${decision?.request.title}"?`
              : `Reject "${decision?.request.title}"?`}
          </p>
          <Field label="Comment (optional)">
            <Textarea
              rows={3}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Add a note for the requester…"
            />
          </Field>
          {actionError && <ErrorBanner message={actionError} />}
          <div className="flex flex-wrap justify-end gap-3 border-t border-border pt-5">
            <Button
              type="button"
              variant="secondary"
              disabled={submitting}
              onClick={() => setDecision(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant={decision?.action === "approve" ? "primary" : "danger"}
              disabled={submitting}
              onClick={() => void confirmDecision()}
            >
              {submitting
                ? "Working…"
                : decision?.action === "approve"
                  ? "Confirm approval"
                  : "Confirm rejection"}
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        open={bulkDecision !== null}
        onClose={() => {
          if (!bulkSubmitting) setBulkDecision(null);
        }}
        title={
          bulkDecision === "APPROVE"
            ? `Approve ${selectedIds.size} request${selectedIds.size === 1 ? "" : "s"}`
            : `Reject ${selectedIds.size} request${selectedIds.size === 1 ? "" : "s"}`
        }
      >
        <div className="space-y-5">
          <p className="text-sm leading-relaxed text-ink-muted">
            {bulkDecision === "APPROVE"
              ? `Approve ${selectedIds.size} selected request${selectedIds.size === 1 ? "" : "s"}?`
              : `Reject ${selectedIds.size} selected request${selectedIds.size === 1 ? "" : "s"}?`}{" "}
            Requests that are no longer awaiting your decision will be reported as failures.
          </p>
          <Field label="Comment (optional)">
            <Textarea
              rows={3}
              value={bulkComment}
              onChange={(e) => setBulkComment(e.target.value)}
              placeholder="Add a note for the requester…"
            />
          </Field>
          {bulkError && <ErrorBanner message={bulkError} />}
          <div className="flex flex-wrap justify-end gap-3 border-t border-border pt-5">
            <Button
              type="button"
              variant="secondary"
              disabled={bulkSubmitting}
              onClick={() => setBulkDecision(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant={bulkDecision === "APPROVE" ? "primary" : "danger"}
              disabled={bulkSubmitting || selectedIds.size === 0}
              onClick={() => void confirmBulk()}
            >
              {bulkSubmitting
                ? "Working…"
                : bulkDecision === "APPROVE"
                  ? `Confirm approval (${selectedIds.size})`
                  : `Confirm rejection (${selectedIds.size})`}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
