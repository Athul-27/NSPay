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
} from "../lib/api";
import type { PurchaseRequest } from "../lib/types";
import { useAuth } from "../context/AuthContext";
import {
  Button,
  Card,
  ErrorBanner,
  Field,
  Modal,
  PageSpinner,
  StatusBadge,
  Textarea,
  TypeBadge,
  WarningBanner,
} from "../components/ui";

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

function stepDotClass(status: string): string {
  switch (status) {
    case "APPROVED":
      return "bg-success";
    case "REJECTED":
      return "bg-danger";
    case "SKIPPED":
      return "bg-ink-faint";
    default:
      return "bg-warning ring-4 ring-warning-soft";
  }
}

export default function RequestDetail() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const [request, setRequest] = useState<PurchaseRequest | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [decision, setDecision] = useState<Decision | null>(null);
  const [comment, setComment] = useState("");
  const [acting, setActing] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [recorded, setRecorded] = useState(false);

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

  if (loading) return <PageSpinner />;
  if (error) return <ErrorBanner message={error} />;
  if (!request) return null;

  const myStep = request.approvalSteps.find(
    (s) => s.status === "PENDING" && s.approver.id === user?.id
  );
  const currentStep = request.approvalSteps.find((s) => s.status === "PENDING");
  const isOwner = user?.id === request.createdBy.id;
  const travel = request.travelRequest;

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-control bg-accent-soft text-accent-strong">
          <RequestIcon />
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold tracking-[-0.01em] text-ink">
              {request.title}
            </h1>
            <StatusBadge status={request.status} />
            <TypeBadge type={request.type} />
          </div>
          <p className="mt-0.5 text-sm text-ink-muted">
            Created by {request.createdBy.name} · {formatDate(request.createdAt)} ·{" "}
            {request.department}
          </p>
        </div>
      </div>

      {request.budgetWarning && <WarningBanner message={request.budgetWarning} />}

      {recorded && (
        <div className="flex items-start gap-2.5 rounded-control border border-success/15 bg-success-soft px-3.5 py-2.5 text-sm text-success-strong">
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
        <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-ink">
          Request details
        </h2>
        <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3">
          <div>
            <dt className="text-xs text-ink-faint">Amount</dt>
            <dd className="mt-1 text-sm font-medium text-ink">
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
          <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-ink">
            Trip details
          </h2>
          <div className="mt-3 flex flex-wrap items-center gap-2">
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
              <dd className="mt-1 text-sm text-ink">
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
              <ul className="mt-2.5 space-y-2">
                {travel.reimbursements.map((reimb) => (
                  <li
                    key={reimb.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-border bg-surface-sunken px-3.5 py-2.5"
                  >
                    <span className="text-sm font-medium text-ink">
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
        <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-ink">
          Approval chain
        </h2>
        {request.approvalSteps.length === 0 ? (
          <p className="mt-2 text-sm text-ink-muted">No approval steps configured.</p>
        ) : (
          <ol className="mt-4">
            {request.approvalSteps.map((step, i) => (
              <li
                key={step.id}
                className={`relative flex gap-3.5 ${
                  i < request.approvalSteps.length - 1 ? "pb-5" : ""
                }`}
              >
                {i < request.approvalSteps.length - 1 && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-0 left-[6px] top-5 w-px bg-border"
                  />
                )}
                <span
                  className={`relative mt-1.5 h-3 w-3 shrink-0 rounded-full ${stepDotClass(
                    step.status,
                  )}`}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                    <span className="text-xs font-medium uppercase tracking-wide text-ink-faint">
                      Step {step.stepOrder}
                    </span>
                    <span className="text-sm font-medium text-ink">
                      {step.approver.name}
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
          <div className="flex flex-wrap gap-2">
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

      <Modal
        open={decision !== null}
        onClose={closeDecision}
        title={decision === "REJECT" ? "Reject request" : "Approve request"}
      >
        <div className="space-y-4">
          <Field label="Comment (optional)">
            <Textarea
              rows={3}
              placeholder="Add a comment (optional)"
              value={comment}
              onChange={(e) => setComment(e.target.value)}
            />
          </Field>
          {actionError && <ErrorBanner message={actionError} />}
          <div className="flex justify-end gap-2 border-t border-border pt-4">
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