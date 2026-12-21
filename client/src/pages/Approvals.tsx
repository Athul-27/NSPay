import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  ApiError,
  approveRequest,
  errorMessage,
  formatMoney,
  formatDate,
  pendingApprovals,
  rejectRequest,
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

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await pendingApprovals();
      setRequests(res.requests);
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
      if (decision.action === "approve") {
        await approveRequest(decision.request.id, text);
        setSuccess(`Approved "${decision.request.title}"`);
      } else {
        await rejectRequest(decision.request.id, text);
        setSuccess(`Rejected "${decision.request.title}"`);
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
            return (
              <Card key={req.id} className="p-4 sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="flex min-w-0 gap-3.5">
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
                    return (
                      <div
                        key={step.id}
                        className={`flex items-center gap-3 rounded-control border px-5 py-4 text-sm tabular-nums ${
                          active
                            ? "border-accent/40 bg-accent-soft ring-1 ring-accent/30"
                            : "border-border bg-surface-sunken"
                        }`}
                      >
                        <span className="font-medium text-ink">Step {step.stepOrder}</span>
                        <span className="text-ink-muted">{step.approver.name}</span>
                        <StatusBadge status={step.status} />
                      </div>
                    );
                  })}
                </div>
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
    </div>
  );
}
