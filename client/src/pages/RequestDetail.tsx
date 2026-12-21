import { useCallback, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import {
  approveRequest,
  errorMessage,
  formatDate,
  formatDateTime,
  formatMoney,
  getRequest,
  rejectRequest,
  updateRequestStatus,
} from "../lib/api";
import type { PurchaseRequest } from "../lib/types";
import { useAuth } from "../context/AuthContext";
import {
  Button,
  Card,
  ErrorBanner,
  Field,
  Modal,
  Skeleton,
  StatusBadge,
  Textarea,
  TypeBadge,
  WarningBanner,
} from "../components/ui";
import { useToast } from "../components/Toast";

type Decision = "APPROVE" | "REJECT";

function RequestIcon() {
  return (
    <svg
      className="h-5 w-5"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M5 3.5h7l3 3v10H5v-13Z"
      />
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 3.5v3h3" />
      <path strokeLinecap="round" d="M7.5 10h5M7.5 13h3" />
    </svg>
  );
}

function StepCircle({ status }: { status: string }) {
  const base =
    "relative z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-full";
  if (status === "APPROVED") {
    return (
      <span className={`${base} bg-success text-white`}>
        <svg
          className="h-3.5 w-3.5"
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth={2.2}
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="m5 10.5 3.5 3.5L15 7" />
        </svg>
      </span>
    );
  }
  if (status === "REJECTED") {
    return (
      <span className={`${base} bg-danger text-white`}>
        <svg
          className="h-3.5 w-3.5"
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth={2.2}
        >
          <path strokeLinecap="round" d="m6 6 8 8M14 6l-8 8" />
        </svg>
      </span>
    );
  }
  if (status === "SKIPPED") {
    return (
      <span className={`${base} border-2 border-border bg-surface opacity-70`} />
    );
  }
  return (
    <span
      className={`${base} border-2 border-accent bg-surface ring-4 ring-accent-soft`}
    >
      <span className="h-2 w-2 animate-pulse rounded-full bg-accent" />
    </span>
  );
}

export default function RequestDetail() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const toast = useToast();
  const [request, setRequest] = useState<PurchaseRequest | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [decision, setDecision] = useState<Decision | null>(null);
  const [comment, setComment] = useState("");
  const [acting, setActing] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [recorded, setRecorded] = useState(false);
  const [statusBusy, setStatusBusy] = useState(false);

  const load = useCallback(
    async (silent = false) => {
      if (!id) return;
      if (!silent) setLoading(true);
      setError(null);
      try {
        const res = await getRequest(id);
        setRequest(res.request);
      } catch (e) {
        setError(errorMessage(e));
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [id]
  );

  useEffect(() => {
    void load();
  }, [load]);

  function openDecision(kind: Decision) {
    setDecision(kind);
    setComment("");
    setActionError(null);
    setRecorded(false);
  }

  function closeDecision() {
    setDecision(null);
    setActionError(null);
  }

  async function submitDecision() {
    if (!request || decision === null) return;
    setActing(true);
    setActionError(null);
    try {
      const trimmed = comment.trim();
      if (decision === "APPROVE") {
        await approveRequest(request.id, trimmed || undefined);
      } else {
        await rejectRequest(request.id, trimmed || undefined);
      }
      setDecision(null);
      setComment("");
      setRecorded(true);
      await load(true);
    } catch (e) {
      setActionError(errorMessage(e));
    } finally {
      setActing(false);
    }
  }

  async function changeStatus(next: "SUBMITTED" | "PAID") {
    if (!request || statusBusy) return;
    setStatusBusy(true);
    try {
      await updateRequestStatus(request.id, next);
      toast.success(
        next === "SUBMITTED"
          ? "Request submitted for approval"
          : "Marked as paid"
      );
      await load(true);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setStatusBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="mb-8 flex items-start gap-3">
          <Skeleton className="h-11 w-11 shrink-0 rounded-control" />
          <div className="min-w-0 flex-1 space-y-2.5">
            <Skeleton className="h-7 w-2/3 max-w-md" />
            <Skeleton className="h-4 w-1/2 max-w-xs" />
          </div>
        </div>
        <Card className="p-6">
          <Skeleton className="h-5 w-36" />
          <div className="mt-6 grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-3">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="space-y-2">
                <Skeleton className="h-3 w-16" />
                <Skeleton className="h-4 w-24" />
              </div>
            ))}
          </div>
        </Card>
        <Card className="p-6">
          <Skeleton className="h-5 w-32" />
          <div className="mt-6 space-y-6">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex gap-4">
                <Skeleton className="h-7 w-7 shrink-0 rounded-full" />
                <div className="min-w-0 flex-1 space-y-2">
                  <Skeleton className="h-4 w-56" />
                  <Skeleton className="h-3 w-36" />
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>
    );
  }
  if (error) return <ErrorBanner message={error} />;
  if (!request) return null;

  const myStep = request.approvalSteps.find(
    (s) => s.status === "PENDING" && s.approver.id === user?.id
  );
  const currentStep = request.approvalSteps.find((s) => s.status === "PENDING");
  const isOwner = user?.id === request.createdBy.id;
  const isAdmin = user?.role === "ADMIN";
  const canSubmit = isOwner && request.status === "DRAFT";
  const canMarkPaid = isAdmin && request.status === "APPROVED";
  const orderedSteps = [...request.approvalSteps].sort(
    (a, b) => a.stepOrder - b.stepOrder
  );
  const travel = request.travelRequest;

  return (
    <div className="space-y-6">
      <div className="mb-8 flex items-start gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control bg-accent-soft text-accent-strong">
          <RequestIcon />
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-[-0.02em] text-ink">
              {request.title}
            </h1>
            <StatusBadge status={request.status} />
            <TypeBadge type={request.type} />
          </div>
          <p className="mt-1 text-sm text-ink-muted">
            Created by {request.createdBy.name} · {formatDate(request.createdAt)} ·{" "}
            {request.department}
          </p>
        </div>
      </div>

      {request.budgetWarning && <WarningBanner message={request.budgetWarning} />}

      {recorded && (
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
          <span>Decision recorded</span>
        </div>
      )}

      <Card className="p-6">
        <h2 className="mb-5 text-[15px] font-semibold text-ink">
          Request details
        </h2>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3">
          <div>
            <dt className="text-xs text-ink-faint">Amount</dt>
            <dd className="mt-1 text-sm font-medium text-ink tabular-nums">
              {formatMoney(request.amount, request.currency)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-ink-faint">Currency</dt>
            <dd className="mt-1 text-sm text-ink">{request.currency}</dd>
          </div>
          <div>
            <dt className="text-xs text-ink-faint">Department</dt>
            <dd className="mt-1 text-sm text-ink">{request.department}</dd>
          </div>
          {request.quantity != null && (
            <div>
              <dt className="text-xs text-ink-faint">Quantity</dt>
              <dd className="mt-1 text-sm text-ink tabular-nums">
                {request.quantity}
              </dd>
            </div>
          )}
          {request.deadline && (
            <div>
              <dt className="text-xs text-ink-faint">Deadline</dt>
              <dd className="mt-1 text-sm text-ink">
                {formatDate(request.deadline)}
              </dd>
            </div>
          )}
          <div>
            <dt className="text-xs text-ink-faint">Project</dt>
            <dd className="mt-1 text-sm text-ink">{request.projectId ?? "—"}</dd>
          </div>
          <div>
            <dt className="text-xs text-ink-faint">Request ID</dt>
            <dd className="mt-1 break-all font-mono text-xs text-ink-muted">
              {request.id}
            </dd>
          </div>
        </dl>
      </Card>

      {travel && (
        <Card className="p-6">
          <h2 className="mb-5 text-[15px] font-semibold text-ink">
            Trip details
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium text-ink">{travel.origin}</span>
            <span className="text-ink-faint">→</span>
            <span className="text-sm font-medium text-ink">{travel.destination}</span>
            <span className="rounded-pill bg-surface-sunken px-2.5 py-1 text-xs font-medium text-ink-muted">
              {travel.domestic ? "Domestic" : "International"}
            </span>
          </div>
          <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
            <div>
              <dt className="text-xs text-ink-faint">Depart</dt>
              <dd className="mt-1 text-sm text-ink">
                {formatDate(travel.departDate)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-ink-faint">Return</dt>
              <dd className="mt-1 text-sm text-ink">
                {formatDate(travel.returnDate)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-ink-faint">Travelers</dt>
              <dd className="mt-1 text-sm text-ink">{travel.travelers}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-faint">Estimated cost</dt>
              <dd className="mt-1 text-sm text-ink tabular-nums">
                {travel.estimatedCost !== null
                  ? formatMoney(travel.estimatedCost, travel.currency)
                  : "—"}
              </dd>
            </div>
          </dl>
          {travel.reimbursements && travel.reimbursements.length > 0 && (
            <div className="mt-5 border-t border-border pt-4">
              <h3 className="text-xs font-medium uppercase tracking-wide text-ink-faint">
                Reimbursements
              </h3>
              <ul className="mt-2.5 space-y-3">
                {travel.reimbursements.map((reimb) => (
                  <li
                    key={reimb.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-border bg-surface-sunken px-3.5 py-3.5"
                  >
                    <span className="text-sm font-medium text-ink tabular-nums">
                      {formatMoney(reimb.amount, reimb.currency)}
                    </span>
                    <span className="flex items-center gap-2">
                      <StatusBadge status={reimb.status} />
                      <span className="text-xs text-ink-faint">
                        {reimb.receipts.length} receipt
                        {reimb.receipts.length === 1 ? "" : "s"}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>
      )}

      <Card className="p-6">
        <h2 className="mb-5 text-[15px] font-semibold text-ink">
          Approval chain
        </h2>
        {request.status === "DRAFT" && orderedSteps.length === 0 ? (
          <p className="text-sm text-ink-muted">
            Draft — not yet submitted for approval
          </p>
        ) : orderedSteps.length === 0 ? (
          <p className="text-sm text-ink-muted">No approval steps configured.</p>
        ) : (
          <ol>
            {orderedSteps.map((step, i) => (
              <li key={step.id} className="relative flex gap-4 pb-7 last:pb-0">
                {i < orderedSteps.length - 1 && (
                  <span
                    aria-hidden="true"
                    className={`absolute bottom-0 left-[13px] top-8 w-0.5 ${
                      step.status === "APPROVED" ? "bg-success" : "bg-border"
                    }`}
                  />
                )}
                <StepCircle status={step.status} />
                <div className="min-w-0 flex-1 pt-1">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                    <span className="text-sm font-medium text-ink">
                      Step {step.stepOrder} — {step.approver.name}
                    </span>
                    <StatusBadge status={step.status} />
                    {step.decidedAt && (
                      <span className="text-xs text-ink-faint">
                        {formatDateTime(step.decidedAt)}
                      </span>
                    )}
                  </div>
                  {step.comment && (
                    <p className="mt-1 text-sm italic text-ink-muted">
                      {step.comment}
                    </p>
                  )}
                </div>
              </li>
            ))}
          </ol>
        )}
      </Card>

      {myStep && (
        <Card className="p-6">
          <div className="flex flex-wrap gap-3">
            <Button onClick={() => openDecision("APPROVE")}>Approve</Button>
            <Button variant="danger" onClick={() => openDecision("REJECT")}>
              Reject
            </Button>
          </div>
        </Card>
      )}

      {isOwner && request.status === "PENDING" && !myStep && currentStep && (
        <p className="text-sm text-ink-muted">
          Awaiting approval from {currentStep.approver.name}
        </p>
      )}

      {(canSubmit || canMarkPaid) && (
        <Card className="p-6">
          <div className="flex flex-wrap gap-3">
            {canSubmit && (
              <Button
                onClick={() => void changeStatus("SUBMITTED")}
                disabled={statusBusy}
              >
                {statusBusy ? "Submitting…" : "Submit for approval"}
              </Button>
            )}
            {canMarkPaid && (
              <Button
                onClick={() => void changeStatus("PAID")}
                disabled={statusBusy}
              >
                {statusBusy ? "Marking as paid…" : "Mark as paid"}
              </Button>
            )}
          </div>
        </Card>
      )}

      <Modal
        open={decision !== null}
        onClose={closeDecision}
        title={decision === "REJECT" ? "Reject request" : "Approve request"}
      >
        <div className="space-y-5">
          <Field label="Comment (optional)">
            <Textarea
              rows={3}
              placeholder="Add a comment (optional)"
              value={comment}
              onChange={(e) => setComment(e.target.value)}
            />
          </Field>
          {actionError && <ErrorBanner message={actionError} />}
          <div className="mt-8 flex justify-end gap-3 border-t border-border pt-4">
            <Button variant="secondary" onClick={closeDecision} disabled={acting}>
              Cancel
            </Button>
            <Button
              variant={decision === "REJECT" ? "danger" : "primary"}
              onClick={() => void submitDecision()}
              disabled={acting}
            >
              {acting ? "Saving…" : "Confirm"}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}