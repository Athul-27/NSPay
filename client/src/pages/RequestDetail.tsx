import { useCallback, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import {
  ApiError,
  addComment,
  approveRequest,
  cancelRequest,
  downloadFile,
  errorMessage,
  formatDate,
  formatDateTime,
  formatMoney,
  getComments,
  getRequest,
  getRequestAudit,
  rejectRequest,
  updateRequest,
  updateRequestStatus,
  uploadRequestReceipts,
} from "../lib/api";
import type { AnomalyWarning, PurchaseRequest, ReceiptCategory } from "../lib/types";
import type { AuditEntry, RequestComment } from "../lib/api";
import { useAuth } from "../context/AuthContext";
import {
  Badge,
  Button,
  Card,
  ErrorBanner,
  Field,
  Input,
  Modal,
  Select,
  Skeleton,
  StatusBadge,
  Textarea,
  TypeBadge,
  WarningBanner,
} from "../components/ui";
import { useToast } from "../components/Toast";

type Decision = "APPROVE" | "REJECT";

const CURRENCIES = ["USD", "INR", "EUR", "GBP", "JPY", "SGD", "AED", "AUD", "CAD"];
const RECEIPT_CATEGORIES: ReceiptCategory[] = [
  "FLIGHT",
  "HOTEL",
  "FOOD",
  "LOCAL_TRANSPORT",
  "OTHER",
];

interface EditForm {
  title: string;
  description: string;
  amount: string;
  currency: string;
  quantity: string;
  deadline: string;
  projectId: string;
}

interface ReceiptRow {
  vendor: string;
  amount: string;
  currency: string;
  date: string;
  category: ReceiptCategory;
  file: File | null;
}

function emptyReceiptRow(): ReceiptRow {
  return {
    vendor: "",
    amount: "",
    currency: "INR",
    date: "",
    category: "OTHER",
    file: null,
  };
}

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

type TimelineKind = "done" | "current" | "rejected" | "skipped" | "future" | "cancelled";

interface TimelineItem {
  id: string;
  kind: TimelineKind;
  title: string;
  detail?: string;
  timestamp?: string | null;
  comment?: string | null;
  badge?: string;
}

function TimelineNode({ kind }: { kind: TimelineKind }) {
  const base =
    "relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full";
  if (kind === "done") {
    return (
      <span className={`${base} bg-accent text-white`}>
        <svg
          className="h-4 w-4"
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
  if (kind === "rejected") {
    return (
      <span className={`${base} bg-danger text-white`}>
        <svg
          className="h-4 w-4"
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
  if (kind === "cancelled") {
    return (
      <span className={`${base} border-2 border-ink-faint bg-surface text-ink-faint`}>
        <svg
          className="h-4 w-4"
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
  if (kind === "skipped") {
    return <span className={`${base} border-2 border-border bg-surface opacity-70`} />;
  }
  if (kind === "current") {
    return (
      <span
        className={`${base} border-2 border-accent bg-surface ring-4 ring-accent-soft`}
      >
        <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-accent" />
      </span>
    );
  }
  return (
    <span className={`${base} border-2 border-border bg-surface-sunken opacity-70`}>
      <span className="h-2 w-2 rounded-full bg-ink-faint" />
    </span>
  );
}

function auditSummary(details: AuditEntry["details"]): string {
  if (!details) return "";
  const parts: string[] = [];
  const before = details.before as Record<string, unknown> | undefined;
  const after = details.after as Record<string, unknown> | undefined;
  if (before?.status && after?.status && before.status !== after.status) {
    parts.push(`Status ${String(before.status)} → ${String(after.status)}`);
  }
  if (
    before?.amount !== undefined &&
    after?.amount !== undefined &&
    before.amount !== after.amount
  ) {
    parts.push(
      `Amount ${String(before.amount)} → ${String(after.amount)} ${String(after.currency ?? details.currency ?? "")}`.trim()
    );
  } else if (typeof details.amount === "number" || typeof details.amount === "string") {
    parts.push(`${String(details.amount)} ${String(details.currency ?? "")}`.trim());
  }
  if (details.beforeTemplateId !== undefined || details.afterTemplateId !== undefined) {
    parts.push(
      `Template ${String(details.beforeTemplateId ?? "none")} → ${String(details.afterTemplateId ?? "none")}`
    );
  }
  if (typeof details.stepOrder === "number") parts.push(`Step ${details.stepOrder}`);
  if (typeof details.nextStepOrder === "number") {
    parts.push(`Next step ${details.nextStepOrder}`);
  }
  if (typeof details.title === "string" && details.title) parts.push(details.title);
  if (typeof details.comment === "string" && details.comment) {
    parts.push(`“${details.comment}”`);
  }
  if (typeof details.reason === "string" && details.reason) parts.push(details.reason);
  return parts.join(" · ");
}

function relativeTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const seconds = Math.floor((Date.now() - date.getTime()) / 1000);
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return formatDateTime(value);
}

export default function RequestDetail() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const toast = useToast();
  const [request, setRequest] = useState<PurchaseRequest | null>(null);
  const [anomalies, setAnomalies] = useState<AnomalyWarning[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [decision, setDecision] = useState<Decision | null>(null);
  const [comment, setComment] = useState("");
  const [acting, setActing] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [recorded, setRecorded] = useState(false);
  const [statusBusy, setStatusBusy] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editForm, setEditForm] = useState<EditForm>({
    title: "",
    description: "",
    amount: "",
    currency: "INR",
    quantity: "",
    deadline: "",
    projectId: "",
  });
  const [editError, setEditError] = useState<string | null>(null);
  const [editBusy, setEditBusy] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelBusy, setCancelBusy] = useState(false);
  const [receiptsOpen, setReceiptsOpen] = useState(false);
  const [receiptRows, setReceiptRows] = useState<ReceiptRow[]>([]);
  const [receiptsError, setReceiptsError] = useState<string | null>(null);
  const [receiptsBusy, setReceiptsBusy] = useState(false);
  const [uploadWarnings, setUploadWarnings] = useState<string[]>([]);
  const [auditEntries, setAuditEntries] = useState<AuditEntry[] | null>(null);
  const [comments, setComments] = useState<RequestComment[] | null>(null);
  const [commentsError, setCommentsError] = useState<string | null>(null);
  const [commentDraft, setCommentDraft] = useState("");
  const [postingComment, setPostingComment] = useState(false);

  const loadAudit = useCallback(async () => {
    if (!id) return;
    try {
      const res = await getRequestAudit(id);
      setAuditEntries(res.audit);
    } catch {
      setAuditEntries([]);
    }
  }, [id]);

  const loadComments = useCallback(async () => {
    if (!id) return;
    try {
      const res = await getComments(id);
      setComments(res.comments);
      setCommentsError(null);
    } catch (e) {
      setComments([]);
      setCommentsError(errorMessage(e));
    }
  }, [id]);

  const load = useCallback(
    async (silent = false) => {
      if (!id) return;
      if (!silent) setLoading(true);
      setError(null);
      try {
        const res = await getRequest(id);
        setRequest(res.request);
        setAnomalies(res.anomalies ?? []);
        void loadAudit();
        void loadComments();
      } catch (e) {
        setError(errorMessage(e));
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [id, loadAudit, loadComments]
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
      if (e instanceof ApiError && e.status === 409) {
        toast.error(errorMessage(e));
        setDecision(null);
        void load(true);
      } else {
        setActionError(errorMessage(e));
      }
    } finally {
      setActing(false);
    }
  }

  async function submitComment() {
    if (!id) return;
    const body = commentDraft.trim();
    if (!body || postingComment) return;
    setPostingComment(true);
    try {
      await addComment(id, body);
      setCommentDraft("");
      await loadComments();
      toast.success("Comment posted");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setPostingComment(false);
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

  function openEdit() {
    if (!request) return;
    setEditForm({
      title: request.title,
      description: request.description,
      amount: String(request.amount),
      currency: request.currency,
      quantity: request.quantity != null ? String(request.quantity) : "",
      deadline: request.deadline ? request.deadline.slice(0, 10) : "",
      projectId: request.projectId ?? "",
    });
    setEditError(null);
    setEditOpen(true);
  }

  async function saveEdit() {
    if (!request) return;
    if (editForm.title.trim() === "") {
      setEditError("Title is required");
      return;
    }
    const amount = Number(editForm.amount);
    if (editForm.amount.trim() === "" || !Number.isFinite(amount) || amount <= 0) {
      setEditError("Enter a valid amount");
      return;
    }
    const quantity = editForm.quantity.trim() === "" ? null : Number(editForm.quantity);
    if (quantity !== null && (!Number.isFinite(quantity) || quantity <= 0)) {
      setEditError("Quantity must be a positive number");
      return;
    }
    setEditBusy(true);
    setEditError(null);
    try {
      await updateRequest(request.id, {
        title: editForm.title.trim(),
        description: editForm.description.trim(),
        amount,
        currency: editForm.currency,
        quantity,
        deadline: editForm.deadline.trim() === "" ? null : editForm.deadline.trim(),
        projectId: editForm.projectId.trim() === "" ? null : editForm.projectId.trim(),
      });
      setEditOpen(false);
      toast.success("Request updated");
      await load(true);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        toast.error(errorMessage(e));
        setEditOpen(false);
        void load(true);
      } else {
        setEditError(errorMessage(e));
      }
    } finally {
      setEditBusy(false);
    }
  }

  async function confirmCancel() {
    if (!request) return;
    setCancelBusy(true);
    try {
      await cancelRequest(request.id);
      setCancelOpen(false);
      toast.success("Request cancelled");
      await load(true);
    } catch (e) {
      toast.error(errorMessage(e));
      if (e instanceof ApiError && e.status === 409) {
        setCancelOpen(false);
        void load(true);
      }
    } finally {
      setCancelBusy(false);
    }
  }

  function openReceipts() {
    setReceiptRows([emptyReceiptRow()]);
    setReceiptsError(null);
    setUploadWarnings([]);
    setReceiptsOpen(true);
  }

  function updateReceiptRow(index: number, patch: Partial<ReceiptRow>) {
    setReceiptRows((rows) =>
      rows.map((row, i) => (i === index ? { ...row, ...patch } : row))
    );
  }

  function addReceiptRow() {
    setReceiptRows((rows) =>
      rows.length >= 5 ? rows : [...rows, emptyReceiptRow()]
    );
  }

  function removeReceiptRow(index: number) {
    setReceiptRows((rows) => rows.filter((_, i) => i !== index));
  }

  async function submitReceipts() {
    if (!request) return;
    for (const row of receiptRows) {
      if (row.vendor.trim() === "" || row.date === "" || row.file === null) {
        setReceiptsError("Each receipt needs a vendor, date and file");
        return;
      }
      const amount = Number(row.amount);
      if (row.amount.trim() === "" || !Number.isFinite(amount) || amount <= 0) {
        setReceiptsError("Each receipt needs a valid amount");
        return;
      }
    }
    setReceiptsBusy(true);
    setReceiptsError(null);
    try {
      const res = await uploadRequestReceipts(
        request.id,
        receiptRows.map((row) => ({
          vendor: row.vendor.trim(),
          amount: Number(row.amount),
          currency: row.currency,
          date: row.date,
          category: row.category,
        })),
        receiptRows.map((row) => row.file as File)
      );
      setUploadWarnings(
        res.duplicateWarnings.map((warning) => {
          const match = receiptRows.find(
            (row) => row.vendor.trim() === warning.vendor && row.date === warning.date
          );
          const currency = match?.currency ?? "INR";
          const scopeLabel =
            warning.scope === "reimbursement" ? "a reimbursement" : "this request";
          return `Possible duplicate: ${warning.vendor} — ${formatMoney(
            warning.amount,
            currency
          )} on ${formatDate(warning.date)} already exists in ${scopeLabel}.`;
        })
      );
      toast.success(
        res.receipts.length === 1
          ? "Receipt uploaded"
          : `${res.receipts.length} receipts uploaded`
      );
      await load(true);
      if (res.duplicateWarnings.length === 0) setReceiptsOpen(false);
    } catch (e) {
      setReceiptsError(errorMessage(e));
    } finally {
      setReceiptsBusy(false);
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
          <div className="mt-6 grid grid-cols-1 gap-y-5 min-[420px]:grid-cols-2 min-[420px]:gap-x-6 sm:grid-cols-3">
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
  const canEdit =
    isOwner &&
    (request.status === "DRAFT" ||
      (request.status === "PENDING" &&
        request.approvalSteps.every((s) => s.status === "PENDING")));
  const canCancel =
    (isOwner || isAdmin) &&
    (request.status === "DRAFT" || request.status === "PENDING");
  const canUploadReceipts = isOwner || isAdmin;
  const orderedSteps = [...request.approvalSteps].sort(
    (a, b) => a.stepOrder - b.stepOrder
  );
  const templateRef = orderedSteps[0]?.template ?? null;
  const travel = request.travelRequest;
  const receipts = request.receipts ?? [];
  const timelineItems: TimelineItem[] = [
    {
      id: "created",
      kind: "done",
      title: "Request created",
      detail: `by ${request.createdBy.name}`,
      timestamp: formatDateTime(request.createdAt),
    },
  ];
  let seenRejected = false;
  let seenCurrent = false;
  for (const step of orderedSteps) {
    let kind: TimelineKind;
    let detail: string | undefined;
    if (step.status === "APPROVED") {
      kind = "done";
    } else if (step.status === "REJECTED") {
      kind = "rejected";
      seenRejected = true;
    } else if (step.status === "SKIPPED") {
      kind = "skipped";
    } else if (!seenRejected && !seenCurrent && request.status === "PENDING") {
      kind = "current";
      seenCurrent = true;
      detail = "Awaiting decision";
    } else {
      kind = "future";
      detail = "Not yet reached";
    }
    timelineItems.push({
      id: step.id,
      kind,
      title: `Step ${step.stepOrder} — ${step.approver.name}`,
      detail,
      timestamp: step.decidedAt ? formatDateTime(step.decidedAt) : null,
      comment: step.comment,
      badge: step.status,
    });
  }
  if (request.status === "APPROVED") {
    timelineItems.push({ id: "final", kind: "done", title: "Approved", badge: "APPROVED" });
  } else if (request.status === "PAID") {
    timelineItems.push({ id: "final", kind: "done", title: "Paid", badge: "PAID" });
  } else if (request.status === "REJECTED") {
    timelineItems.push({ id: "final", kind: "rejected", title: "Rejected", badge: "REJECTED" });
  } else if (request.status === "CANCELLED") {
    timelineItems.push({ id: "final", kind: "cancelled", title: "Cancelled", badge: "CANCELLED" });
  } else if (request.status === "PENDING") {
    timelineItems.push({
      id: "final",
      kind: "future",
      title: "Awaiting approval",
      detail: currentStep
        ? `Next approver: ${currentStep.approver.name}`
        : "Waiting for approval",
    });
  } else {
    timelineItems.push({
      id: "final",
      kind: "future",
      title: "Awaiting submission",
      detail: "Submit the request to start the approval chain",
    });
  }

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

      {anomalies.length > 0 && (
        <Card className="p-6">
          <h2 className="mb-5 text-[15px] font-semibold text-ink">Anomalies</h2>
          <ul className="space-y-2.5">
            {anomalies.map((anomaly, i) => {
              const isWarn = anomaly.severity === "warn";
              return (
                <li
                  key={`${anomaly.code}-${i}`}
                  className={`flex items-start gap-3 rounded-control border px-4 py-3 ${
                    isWarn
                      ? "border-warning/20 bg-warning-soft"
                      : "border-info/20 bg-info-soft"
                  }`}
                >
                  <svg
                    className={`mt-0.5 h-4 w-4 shrink-0 ${
                      isWarn ? "text-warning-strong" : "text-info-strong"
                    }`}
                    viewBox="0 0 20 20"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={1.8}
                  >
                    {isWarn ? (
                      <>
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="M10 3.5 2.5 16.5h15L10 3.5Z"
                        />
                        <path strokeLinecap="round" d="M10 8.5v3M10 14h.01" />
                      </>
                    ) : (
                      <>
                        <circle cx="10" cy="10" r="7.25" />
                        <path strokeLinecap="round" d="M10 9v4.25M10 6.5h.01" />
                      </>
                    )}
                  </svg>
                  <div className="min-w-0 flex-1">
                    <p
                      className={`text-sm ${
                        isWarn ? "text-warning-strong" : "text-info-strong"
                      }`}
                    >
                      {anomaly.message}
                    </p>
                    <span
                      className={`mt-1.5 inline-block rounded-pill px-2 py-0.5 font-mono text-[11px] ${
                        isWarn
                          ? "bg-warning/10 text-warning-strong"
                          : "bg-info/10 text-info-strong"
                      }`}
                    >
                      {anomaly.code}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      )}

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
        <dl className="grid grid-cols-1 gap-y-4 min-[420px]:grid-cols-2 min-[420px]:gap-x-6 sm:grid-cols-3">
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

      <Card className="p-6">
        <h2 className="mb-5 text-[15px] font-semibold text-ink">
          Request lifecycle
        </h2>
        <ol>
          {timelineItems.map((item, i) => (
            <li key={item.id} className="relative flex gap-4 pb-7 last:pb-0">
              {i < timelineItems.length - 1 && (
                <span
                  aria-hidden="true"
                  className={`absolute bottom-0 left-[15px] top-9 w-0.5 ${
                    item.kind === "done"
                      ? "bg-accent"
                      : item.kind === "rejected"
                        ? "bg-danger"
                        : "bg-border"
                  }`}
                />
              )}
              <TimelineNode kind={item.kind} />
              <div className="min-w-0 flex-1 pt-1.5">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  <span
                    className={`text-sm font-medium ${
                      item.kind === "future" ? "text-ink-faint" : "text-ink"
                    }`}
                  >
                    {item.title}
                  </span>
                  {item.badge && <StatusBadge status={item.badge} />}
                  {item.timestamp && (
                    <span className="text-xs text-ink-faint">{item.timestamp}</span>
                  )}
                </div>
                {item.detail && (
                  <p className="mt-1 text-sm text-ink-muted">{item.detail}</p>
                )}
                {item.comment && (
                  <p className="mt-1 text-sm italic text-ink-muted">
                    {item.comment}
                  </p>
                )}
              </div>
            </li>
          ))}
        </ol>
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
          <dl className="mt-5 grid grid-cols-1 gap-y-4 min-[420px]:grid-cols-2 min-[420px]:gap-x-6 sm:grid-cols-4">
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
            {!travel.domestic && (
              <>
                <div>
                  <dt className="text-xs text-ink-faint">Passport</dt>
                  <dd className="mt-1 text-sm text-ink">
                    {travel.passportNumber ?? "—"}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-faint">Visa</dt>
                  <dd className="mt-1 text-sm text-ink">
                    {travel.visaRequired ? "Required" : "Not required"}
                  </dd>
                </div>
              </>
            )}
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
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-[15px] font-semibold text-ink">Receipts</h2>
          {canUploadReceipts && (
            <Button variant="secondary" onClick={openReceipts}>
              Upload receipts
            </Button>
          )}
        </div>
        {uploadWarnings.length > 0 && (
          <div className="mb-4 space-y-2">
            {uploadWarnings.map((message) => (
              <WarningBanner key={message} message={message} />
            ))}
          </div>
        )}
        {receipts.length === 0 ? (
          <p className="text-sm text-ink-muted">No receipts uploaded yet.</p>
        ) : (
          <ul className="space-y-2.5">
            {receipts.map((receipt) => (
              <li
                key={receipt.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-border bg-surface-sunken px-3.5 py-3"
              >
                <div className="min-w-0">
                  <a
                    href="#"
                    onClick={(e) => {
                      e.preventDefault();
                      downloadFile(
                        `/api/receipts/${receipt.id}/file`,
                        `receipt-${receipt.vendor}-${receipt.id}.pdf`
                      ).catch((err) => toast.error(errorMessage(err)));
                    }}
                    className="text-sm font-medium text-accent-strong hover:underline"
                  >
                    {receipt.vendor}
                  </a>
                  <p className="mt-0.5 text-xs text-ink-faint">
                    {formatDate(receipt.date)} ·{" "}
                    {formatMoney(receipt.amount, receipt.currency)}
                  </p>
                </div>
                <Badge value={receipt.category} />
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="p-6">
        <h2 className="mb-5 text-[15px] font-semibold text-ink">
          Approval chain
        </h2>
        {templateRef && (
          <p className="-mt-4 mb-5 text-xs text-ink-faint">
            Routed via: {templateRef.name} — {orderedSteps.length}-step chain
          </p>
        )}
        {request.status === "DRAFT" && orderedSteps.length === 0 ? (
          <p className="text-sm text-ink-muted">
            Draft — not yet submitted for approval
          </p>
        ) : orderedSteps.length === 0 ? (
          <p className="text-sm text-ink-muted">No approval steps configured.</p>
        ) : (
          <ol>
            {orderedSteps.map((step, i) => {
              const quorum = step.quorum === 2 ? 2 : 1;
              const approvalsCount = step.approvalsCount ?? 0;
              const decisions = step.decisions ?? [];
              return (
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
                    {quorum === 2 && (
                      <span className="inline-flex items-center gap-2 whitespace-nowrap rounded-pill bg-surface-sunken px-2.5 py-1 text-xs font-medium text-ink-muted">
                        <span className="flex items-center gap-1" aria-hidden="true">
                          {Array.from({ length: quorum }).map((_, j) => (
                            <span
                              key={j}
                              className={`h-1.5 w-1.5 rounded-full ${
                                j < approvalsCount ? "bg-success" : "bg-border-strong"
                              }`}
                            />
                          ))}
                        </span>
                        {approvalsCount} of {quorum} approvals
                      </span>
                    )}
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
                  {quorum === 2 && decisions.length > 0 && (
                    <ul className="mt-2 space-y-1.5 rounded-control border border-border bg-surface-sunken px-3.5 py-2.5">
                      {decisions.map((d, j) => (
                        <li
                          key={`${step.id}-${j}`}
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
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </li>
              );
            })}
          </ol>
        )}
      </Card>

      <Card className="p-6">
        <h2 className="mb-5 text-[15px] font-semibold text-ink">Activity</h2>
        {auditEntries === null ? (
          <p className="text-sm text-ink-muted">Loading activity…</p>
        ) : auditEntries.length === 0 ? (
          <p className="text-sm text-ink-muted">No activity recorded yet.</p>
        ) : (
          <ol className="space-y-4">
            {[...auditEntries].reverse().map((entry) => {
              const summary = auditSummary(entry.details);
              return (
                <li
                  key={entry.id}
                  className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 rounded-control border border-border bg-surface-sunken px-3.5 py-3"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      <span className="font-mono text-sm font-medium text-ink">
                        {entry.action}
                      </span>
                      <Badge value={entry.entityType} />
                    </div>
                    <p className="mt-1 text-sm text-ink-muted">
                      {entry.actorEmail}
                      {summary ? ` · ${summary}` : ""}
                    </p>
                  </div>
                  <span className="shrink-0 text-xs text-ink-faint">
                    {formatDateTime(entry.createdAt)}
                  </span>
                </li>
              );
            })}
          </ol>
        )}
      </Card>

      <Card className="p-6">
        <h2 className="mb-5 text-[15px] font-semibold text-ink">Discussion</h2>
        {commentsError && (
          <div className="mb-4">
            <ErrorBanner message={commentsError} />
          </div>
        )}
        {comments === null ? (
          <p className="text-sm text-ink-muted">Loading discussion…</p>
        ) : comments.length === 0 ? (
          <p className="text-sm text-ink-muted">No comments yet.</p>
        ) : (
          <ul className="space-y-4">
            {comments.map((entry) => (
              <li
                key={entry.id}
                className="rounded-control border border-border bg-surface-sunken px-3.5 py-3"
              >
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  <span className="text-sm font-medium text-ink">
                    {entry.author?.name ?? "Unknown"}
                  </span>
                  {entry.author?.email && (
                    <span className="text-xs text-ink-faint">{entry.author.email}</span>
                  )}
                  <span className="text-xs text-ink-faint">
                    {relativeTime(entry.createdAt)} ·{" "}
                    <time dateTime={entry.createdAt} title={formatDateTime(entry.createdAt)}>
                      {formatDateTime(entry.createdAt)}
                    </time>
                  </span>
                </div>
                <p className="mt-1 whitespace-pre-wrap text-sm text-ink-muted">{entry.body}</p>
              </li>
            ))}
          </ul>
        )}
        <form
          className="mt-5 space-y-4 border-t border-border pt-5"
          onSubmit={(e) => {
            e.preventDefault();
            void submitComment();
          }}
        >
          <Field label="Add a comment">
            <Textarea
              rows={3}
              placeholder="Share an update or note for the requester and approvers…"
              value={commentDraft}
              onChange={(e) => setCommentDraft(e.target.value)}
            />
          </Field>
          <div className="flex justify-end">
            <Button type="submit" disabled={postingComment || commentDraft.trim() === ""}>
              {postingComment ? "Posting…" : "Post comment"}
            </Button>
          </div>
        </form>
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

      {(canEdit || canSubmit || canCancel || canMarkPaid) && (
        <Card className="p-6">
          <div className="flex flex-wrap gap-3">
            {canEdit && (
              <Button variant="secondary" onClick={openEdit}>
                Edit
              </Button>
            )}
            {canSubmit && (
              <Button
                onClick={() => void changeStatus("SUBMITTED")}
                disabled={statusBusy}
              >
                {statusBusy ? "Submitting…" : "Submit for approval"}
              </Button>
            )}
            {canCancel && (
              <Button
                variant="danger"
                onClick={() => setCancelOpen(true)}
                disabled={statusBusy}
              >
                Cancel request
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
          <div className="mt-8 flex flex-wrap justify-end gap-3 border-t border-border pt-4">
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

      <Modal open={editOpen} onClose={() => setEditOpen(false)} title="Edit request">
        <div className="space-y-4">
          <Field label="Title">
            <Input
              value={editForm.title}
              onChange={(e) => setEditForm((f) => ({ ...f, title: e.target.value }))}
            />
          </Field>
          <Field label="Description">
            <Textarea
              rows={3}
              value={editForm.description}
              onChange={(e) =>
                setEditForm((f) => ({ ...f, description: e.target.value }))
              }
            />
          </Field>
          <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
            <Field label="Amount">
              <Input
                type="number"
                min="0"
                step="0.01"
                value={editForm.amount}
                onChange={(e) => setEditForm((f) => ({ ...f, amount: e.target.value }))}
              />
            </Field>
            <Field label="Currency">
              <Select
                value={editForm.currency}
                onChange={(e) => setEditForm((f) => ({ ...f, currency: e.target.value }))}
              >
                {CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Quantity">
              <Input
                type="number"
                min="1"
                step="1"
                value={editForm.quantity}
                onChange={(e) => setEditForm((f) => ({ ...f, quantity: e.target.value }))}
              />
            </Field>
            <Field label="Deadline">
              <Input
                type="date"
                value={editForm.deadline}
                onChange={(e) => setEditForm((f) => ({ ...f, deadline: e.target.value }))}
              />
            </Field>
          </div>
          <Field label="Project ID" hint="Optional project code for cost rollups">
            <Input
              value={editForm.projectId}
              onChange={(e) => setEditForm((f) => ({ ...f, projectId: e.target.value }))}
            />
          </Field>
          {editError && <ErrorBanner message={editError} />}
          <div className="flex flex-wrap justify-end gap-3 border-t border-border pt-4">
            <Button
              variant="secondary"
              onClick={() => setEditOpen(false)}
              disabled={editBusy}
            >
              Cancel
            </Button>
            <Button onClick={() => void saveEdit()} disabled={editBusy}>
              {editBusy ? "Saving…" : "Save changes"}
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title="Cancel request"
      >
        <div className="space-y-5">
          <p className="text-sm text-ink-muted">
            This will cancel the request
            {request.status === "PENDING"
              ? " and stop the pending approval chain"
              : ""}
            . This action cannot be undone.
          </p>
          <div className="flex flex-wrap justify-end gap-3 border-t border-border pt-4">
            <Button
              variant="secondary"
              onClick={() => setCancelOpen(false)}
              disabled={cancelBusy}
            >
              Keep request
            </Button>
            <Button
              variant="danger"
              onClick={() => void confirmCancel()}
              disabled={cancelBusy}
            >
              {cancelBusy ? "Cancelling…" : "Cancel request"}
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        open={receiptsOpen}
        onClose={() => setReceiptsOpen(false)}
        title="Upload receipts"
      >
        <div className="max-h-[70vh] space-y-4 overflow-y-auto pr-1">
          {receiptRows.map((row, index) => (
            <div
              key={index}
              className="space-y-3 rounded-control border border-border bg-surface-sunken p-4"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium uppercase tracking-wide text-ink-faint">
                  Receipt {index + 1}
                </span>
                {receiptRows.length > 1 && (
                  <button
                    type="button"
                    onClick={() => removeReceiptRow(index)}
                    className="text-xs font-medium text-danger hover:underline"
                  >
                    Remove
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
                <Field label="Vendor">
                  <Input
                    value={row.vendor}
                    placeholder="Vendor name"
                    onChange={(e) =>
                      updateReceiptRow(index, { vendor: e.target.value })
                    }
                  />
                </Field>
                <Field label="Amount">
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    value={row.amount}
                    placeholder="0.00"
                    onChange={(e) =>
                      updateReceiptRow(index, { amount: e.target.value })
                    }
                  />
                </Field>
                <Field label="Currency">
                  <Select
                    value={row.currency}
                    onChange={(e) =>
                      updateReceiptRow(index, { currency: e.target.value })
                    }
                  >
                    {CURRENCIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Date">
                  <Input
                    type="date"
                    value={row.date}
                    onChange={(e) =>
                      updateReceiptRow(index, { date: e.target.value })
                    }
                  />
                </Field>
              </div>
              <Field label="Category">
                <Select
                  value={row.category}
                  onChange={(e) =>
                    updateReceiptRow(index, {
                      category: e.target.value as ReceiptCategory,
                    })
                  }
                >
                  {RECEIPT_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c.replace(/_/g, " ")}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="File" hint="PDF, JPEG, PNG or WebP, max 10 MB">
                <Input
                  type="file"
                  accept=".pdf,image/*"
                  onChange={(e) =>
                    updateReceiptRow(index, { file: e.target.files?.[0] ?? null })
                  }
                />
              </Field>
            </div>
          ))}
          {receiptRows.length < 5 && (
            <Button variant="secondary" onClick={addReceiptRow}>
              Add another receipt
            </Button>
          )}
          {receiptsError && <ErrorBanner message={receiptsError} />}
          <div className="flex flex-wrap justify-end gap-3 border-t border-border pt-4">
            <Button
              variant="secondary"
              onClick={() => setReceiptsOpen(false)}
              disabled={receiptsBusy}
            >
              Close
            </Button>
            <Button
              onClick={() => void submitReceipts()}
              disabled={receiptsBusy || receiptRows.length === 0}
            >
              {receiptsBusy ? "Uploading…" : "Upload"}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}