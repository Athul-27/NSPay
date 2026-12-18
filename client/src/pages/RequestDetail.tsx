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
  Modal,
  PageSpinner,
  StatusBadge,
  Textarea,
  TypeBadge,
  WarningBanner,
} from "../components/ui";

type Decision = "APPROVE" | "REJECT";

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
    <div className="space-y-4">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-bold text-slate-900">{request.title}</h1>
          <StatusBadge status={request.status} />
          <TypeBadge type={request.type} />
        </div>
        <p className="mt-0.5 text-sm text-slate-500">
          Created by {request.createdBy.name} · {formatDate(request.createdAt)} ·{" "}
          {request.department}
        </p>
      </div>

      {request.budgetWarning && <WarningBanner message={request.budgetWarning} />}

      {recorded && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
          Decision recorded
        </div>
      )}

      <Card className="p-5">
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          <div>
            <dt className="text-xs uppercase text-slate-400">Amount</dt>
            <dd className="mt-0.5 text-sm font-medium text-slate-900">
              {formatMoney(request.amount, request.currency)}
            </dd>
          </div>
          <div>
            <dt className="text-xs uppercase text-slate-400">Currency</dt>
            <dd className="mt-0.5 text-sm text-slate-900">{request.currency}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase text-slate-400">Department</dt>
            <dd className="mt-0.5 text-sm text-slate-900">{request.department}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase text-slate-400">Project</dt>
            <dd className="mt-0.5 text-sm text-slate-900">
              {request.projectId ?? "—"}
            </dd>
          </div>
          <div>
            <dt className="text-xs uppercase text-slate-400">Request ID</dt>
            <dd className="mt-0.5 break-all font-mono text-xs text-slate-600">
              {request.id}
            </dd>
          </div>
        </dl>
      </Card>

      {travel && (
        <Card className="p-5">
          <h2 className="text-sm font-semibold text-slate-900">Trip details</h2>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium text-slate-900">{travel.origin}</span>
            <span className="text-slate-400">→</span>
            <span className="text-sm font-medium text-slate-900">{travel.destination}</span>
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
              {travel.domestic ? "Domestic" : "International"}
            </span>
          </div>
          <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div>
              <dt className="text-xs uppercase text-slate-400">Depart</dt>
              <dd className="mt-0.5 text-sm text-slate-900">
                {formatDate(travel.departDate)}
              </dd>
            </div>
            <div>
              <dt className="text-xs uppercase text-slate-400">Return</dt>
              <dd className="mt-0.5 text-sm text-slate-900">
                {formatDate(travel.returnDate)}
              </dd>
            </div>
            <div>
              <dt className="text-xs uppercase text-slate-400">Travelers</dt>
              <dd className="mt-0.5 text-sm text-slate-900">{travel.travelers}</dd>
            </div>
            <div>
              <dt className="text-xs uppercase text-slate-400">Estimated cost</dt>
              <dd className="mt-0.5 text-sm text-slate-900">
                {travel.estimatedCost !== null
                  ? formatMoney(travel.estimatedCost, travel.currency)
                  : "—"}
              </dd>
            </div>
          </dl>
          {travel.reimbursements && travel.reimbursements.length > 0 && (
            <div className="mt-4 border-t border-slate-100 pt-3">
              <h3 className="text-xs font-medium uppercase text-slate-400">
                Reimbursements
              </h3>
              <ul className="mt-2 space-y-2">
                {travel.reimbursements.map((reimb) => (
                  <li
                    key={reimb.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2"
                  >
                    <span className="text-sm font-medium text-slate-900">
                      {formatMoney(reimb.amount, reimb.currency)}
                    </span>
                    <span className="flex items-center gap-2">
                      <StatusBadge status={reimb.status} />
                      <span className="text-xs text-slate-500">
                        {reimb.receipts.length} receipt{reimb.receipts.length === 1 ? "" : "s"}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>
      )}

      <Card className="p-5">
        <h2 className="text-sm font-semibold text-slate-900">Approval chain</h2>
        {request.approvalSteps.length === 0 ? (
          <p className="mt-2 text-sm text-slate-500">No approval steps configured.</p>
        ) : (
          <ol className="mt-3 space-y-2">
            {request.approvalSteps.map((step) => (
              <li
                key={step.id}
                className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-3 py-2.5 ${
                  step.status === "PENDING" ? "bg-indigo-50 ring-1 ring-indigo-200" : ""
                }`}
              >
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                  Step {step.stepOrder}
                </span>
                <span className="text-sm font-medium text-slate-900">
                  {step.approver.name}
                </span>
                <StatusBadge status={step.status} />
                {step.comment && (
                  <span className="w-full text-sm italic text-slate-500">
                    {step.comment}
                  </span>
                )}
                {step.decidedAt && (
                  <span className="text-xs text-slate-400">
                    {formatDateTime(step.decidedAt)}
                  </span>
                )}
              </li>
            ))}
          </ol>
        )}
      </Card>

      {myStep && (
        <Card className="p-5">
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => openDecision("APPROVE")}>Approve</Button>
            <Button variant="danger" onClick={() => openDecision("REJECT")}>
              Reject
            </Button>
          </div>
        </Card>
      )}

      {isOwner && request.status === "PENDING" && !myStep && currentStep && (
        <p className="text-sm text-slate-500">
          Awaiting approval from {currentStep.approver.name}
        </p>
      )}

      <Modal
        open={decision !== null}
        onClose={closeDecision}
        title={decision === "REJECT" ? "Reject request" : "Approve request"}
      >
        <div className="space-y-3">
          <Textarea
            rows={3}
            placeholder="Add a comment (optional)"
            value={comment}
            onChange={(e) => setComment(e.target.value)}
          />
          {actionError && <ErrorBanner message={actionError} />}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={closeDecision} disabled={acting}>
              Cancel
            </Button>
            <Button
              variant={decision === "REJECT" ? "danger" : "primary"}
              onClick={() => void submitDecision()}
              disabled={acting}
            >
              {acting ? "Saving..." : "Confirm"}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}