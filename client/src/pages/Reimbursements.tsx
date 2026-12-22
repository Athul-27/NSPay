import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  approveReimbursement,
  applyReceiptOcr,
  createReimbursement,
  errorMessage,
  formatMoney,
  formatDate,
  getReceiptOcr,
  listDuplicateReceipts,
  listReimbursements,
  listTravel,
  rejectReimbursement,
  runReceiptOcr,
} from "../lib/api";
import type {
  DuplicatePair,
  OcrData,
  PurchaseRequest,
  Receipt,
  ReceiptCategory,
  Reimbursement,
} from "../lib/types";
import { useAuth } from "../context/AuthContext";
import {
  Badge,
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
  WarningBanner,
} from "../components/ui";

const CURRENCIES = [
  "USD",
  "INR",
  "EUR",
  "GBP",
  "JPY",
  "SGD",
  "AED",
  "AUD",
  "CAD",
];

const RECEIPT_CATEGORIES: ReceiptCategory[] = [
  "FLIGHT",
  "HOTEL",
  "FOOD",
  "LOCAL_TRANSPORT",
  "OTHER",
];

interface ReceiptRow {
  vendor: string;
  amount: string;
  currency: string;
  date: string;
  category: ReceiptCategory;
  file: File | null;
}

const EMPTY_RECEIPT: ReceiptRow = {
  vendor: "",
  amount: "",
  currency: "INR",
  date: "",
  category: "OTHER",
  file: null,
};

interface OcrPanelState {
  phase: "scanning" | "done" | "failed";
  data: OcrData | null;
  error: string | null;
  applying: boolean;
  applyError: string | null;
  applied: boolean;
  showRaw: boolean;
}

const RAW_TEXT_LIMIT = 1500;
const OCR_POLL_INTERVAL_MS = 3000;
const OCR_POLL_MAX_ATTEMPTS = 40;

function newOcrPanel(): OcrPanelState {
  return {
    phase: "scanning",
    data: null,
    error: null,
    applying: false,
    applyError: null,
    applied: false,
    showRaw: false,
  };
}

function ScanIcon() {
  return (
    <svg
      className="h-3.5 w-3.5"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M3.5 7V5 a1.5 1.5 0 0 1 1.5-1.5h2M13 3.5h2A1.5 1.5 0 0 1 16.5 5v2M16.5 13v2a1.5 1.5 0 0 1-1.5 1.5h-2M7 16.5H5A1.5 1.5 0 0 1 3.5 15v-2M3.5 10h13"
      />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg
      className="h-3.5 w-3.5"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M4 6h12M8 6V4.5h4V6m-7 0 .6 10.2a1.5 1.5 0 0 0 1.5 1.3h5.8a1.5 1.5 0 0 0 1.5-1.3L16 6"
      />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg
      className="h-3.5 w-3.5"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
    >
      <path strokeLinecap="round" d="M10 4.5v11M4.5 10h11" />
    </svg>
  );
}

function ReceiptIcon() {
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
        d="M5 3.5h10v13l-1.75-1.25L11.5 17l-1.75-1.25L8 17l-1.75-1.25L4.5 17v-13Z"
      />
      <path strokeLinecap="round" d="M7 7h6M7 10h6M7 13h3.5" />
    </svg>
  );
}

export default function Reimbursements() {
  const { user } = useAuth();
  const [travelOptions, setTravelOptions] = useState<
    { value: string; label: string }[]
  >([]);
  const [reimbursements, setReimbursements] = useState<Reimbursement[]>([]);
  const [duplicates, setDuplicates] = useState<DuplicatePair[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [travelRequestId, setTravelRequestId] = useState("");
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState("INR");
  const [receipts, setReceipts] = useState<ReceiptRow[]>([
    { ...EMPTY_RECEIPT },
  ]);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [decision, setDecision] = useState<{
    reimbursement: Reimbursement;
    action: "approve" | "reject";
  } | null>(null);
  const [comment, setComment] = useState("");
  const [deciding, setDeciding] = useState(false);
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [ocrPanels, setOcrPanels] = useState<Record<string, OcrPanelState>>({});
  const travelById = useRef<Map<string, PurchaseRequest>>(new Map());
  const mountedRef = useRef(true);

  useEffect(
    () => () => {
      mountedRef.current = false;
    },
    [],
  );

  const load = useCallback(async () => {
    try {
      const [travelRes, reimbRes, dupRes] = await Promise.all([
        listTravel(),
        listReimbursements(),
        listDuplicateReceipts(),
      ]);
      const options: { value: string; label: string }[] = [];
      const map = new Map<string, PurchaseRequest>();
      for (const r of travelRes.requests) {
        if (!r.travelRequest) continue;
        options.push({
          value: r.travelRequest.id,
          label: `${r.title} (${formatDate(r.travelRequest.departDate)})`,
        });
        map.set(r.travelRequest.id, r);
      }
      setTravelOptions(options);
      travelById.current = map;
      setReimbursements(reimbRes.reimbursements);
      setDuplicates(dupRes.duplicates);
      setOcrPanels((prev) => {
        const next = { ...prev };
        for (const reimb of reimbRes.reimbursements) {
          for (const rc of reimb.receipts) {
            if (rc.ocrStatus !== "done" && rc.ocrStatus !== "failed") continue;
            next[rc.id] = {
              phase: rc.ocrStatus,
              data: rc.ocrData ?? null,
              error: rc.ocrData?.error ?? null,
              applying: false,
              applyError: null,
              applied: prev[rc.id]?.applied ?? false,
              showRaw: prev[rc.id]?.showRaw ?? false,
            };
          }
        }
        return next;
      });
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function updateReceipt(index: number, patch: Partial<ReceiptRow>) {
    setReceipts((rows) =>
      rows.map((r, i) => (i === index ? { ...r, ...patch } : r)),
    );
  }

  function addReceipt() {
    setReceipts((rows) => [...rows, { ...EMPTY_RECEIPT }]);
  }

  function removeReceipt(index: number) {
    setReceipts((rows) => rows.filter((_, i) => i !== index));
  }

  function patchOcrPanel(receiptId: string, patch: Partial<OcrPanelState>) {
    setOcrPanels((prev) => {
      const current = prev[receiptId] ?? newOcrPanel();
      return { ...prev, [receiptId]: { ...current, ...patch } };
    });
  }

  function finishOcr(receiptId: string, status: string | null, data: OcrData | null) {
    const failed = status === "failed";
    patchOcrPanel(receiptId, {
      phase: failed ? "failed" : "done",
      data,
      error: data?.error ?? (failed ? "OCR failed" : null),
      applying: false,
      applyError: null,
    });
  }

  function pollOcr(receiptId: string, attempt: number) {
    window.setTimeout(() => {
      void (async () => {
        if (!mountedRef.current) return;
        if (attempt >= OCR_POLL_MAX_ATTEMPTS) {
          patchOcrPanel(receiptId, {
            phase: "failed",
            error: "OCR is taking longer than expected. Please retry.",
          });
          return;
        }
        try {
          const res = await getReceiptOcr(receiptId);
          if (!mountedRef.current) return;
          if (res.ocrStatus === "done" || res.ocrStatus === "failed") {
            finishOcr(receiptId, res.ocrStatus, res.ocr);
          } else {
            pollOcr(receiptId, attempt + 1);
          }
        } catch {
          if (!mountedRef.current) return;
          pollOcr(receiptId, attempt + 1);
        }
      })();
    }, OCR_POLL_INTERVAL_MS);
  }

  async function scanReceipt(rc: Receipt) {
    setOcrPanels((prev) => ({ ...prev, [rc.id]: newOcrPanel() }));
    try {
      const res = await runReceiptOcr(rc.id);
      if (!mountedRef.current) return;
      if ("ocrStatus" in res) {
        finishOcr(rc.id, res.ocrStatus, res.ocr);
      } else {
        pollOcr(rc.id, 0);
      }
    } catch (e) {
      if (!mountedRef.current) return;
      patchOcrPanel(rc.id, { phase: "failed", error: errorMessage(e) });
    }
  }

  async function applyOcr(rc: Receipt) {
    patchOcrPanel(rc.id, { applying: true, applyError: null });
    try {
      await applyReceiptOcr(rc.id);
      if (!mountedRef.current) return;
      patchOcrPanel(rc.id, { applying: false, applied: true });
      await load();
    } catch (e) {
      if (!mountedRef.current) return;
      patchOcrPanel(rc.id, { applying: false, applyError: errorMessage(e) });
    }
  }

  function toggleRawText(receiptId: string) {
    setOcrPanels((prev) => {
      const current = prev[receiptId];
      if (!current) return prev;
      return { ...prev, [receiptId]: { ...current, showRaw: !current.showRaw } };
    });
  }

  function renderOcrPanel(rc: Receipt) {
    const st = ocrPanels[rc.id];
    if (!st) return null;
    const parsed = st.data?.parsed;
    const rawText = st.data?.rawText ?? "";
    return (
      <div
        key={rc.id}
        className="mt-2 w-72 rounded-control border border-border bg-surface p-3 text-left"
      >
        <div className="flex items-center justify-between gap-2">
          {st.phase === "scanning" && (
            <span className="inline-flex items-center gap-2 text-xs font-medium text-ink-muted">
              <span className="h-3 w-3 animate-spin rounded-full border-2 border-accent border-t-transparent" />
              Scanning…
            </span>
          )}
          {st.phase === "done" && (
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-pill bg-success-soft px-2.5 py-1 text-xs font-medium text-success-strong">
              <span className="h-1.5 w-1.5 rounded-full bg-success" />
              OCR done
            </span>
          )}
          {st.phase === "failed" && (
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-pill bg-danger-soft px-2.5 py-1 text-xs font-medium text-danger-strong">
              <span className="h-1.5 w-1.5 rounded-full bg-danger" />
              OCR failed
            </span>
          )}
          {st.phase === "done" && (
            <button
              type="button"
              onClick={() => void scanReceipt(rc)}
              className="text-xs font-medium text-accent hover:text-accent-strong"
            >
              Re-scan
            </button>
          )}
        </div>

        {st.phase === "done" && (
          <div className="mt-2.5 space-y-1.5 text-xs text-ink-muted">
            {parsed?.vendor && (
              <p>
                <span className="font-medium text-ink">Vendor:</span>{" "}
                {parsed.vendor}
              </p>
            )}
            {parsed?.amount != null && (
              <p>
                <span className="font-medium text-ink">Amount:</span>{" "}
                <span className="tabular-nums">
                  {formatMoney(
                    parsed.amount,
                    parsed.currency || rc.currency,
                  )}
                </span>
              </p>
            )}
            {parsed?.date && (
              <p>
                <span className="font-medium text-ink">Date:</span>{" "}
                {formatDate(parsed.date)}
              </p>
            )}
            {!parsed?.vendor &&
              parsed?.amount == null &&
              !parsed?.date &&
              !parsed?.currency && (
                <p className="text-ink-faint">
                  No fields could be parsed from this receipt.
                </p>
              )}
            <div className="pt-1">
              <button
                type="button"
                disabled={st.applying || st.applied}
                onClick={() => void applyOcr(rc)}
                className="inline-flex items-center gap-1.5 rounded-control bg-accent px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-accent-strong disabled:cursor-not-allowed disabled:bg-accent/35"
              >
                {st.applying ? "Applying…" : st.applied ? "Applied" : "Apply to receipt"}
              </button>
            </div>
            {st.applyError && <p className="text-danger">{st.applyError}</p>}
          </div>
        )}

        {st.phase === "failed" && (
          <div className="mt-2.5 space-y-2 text-xs">
            <p className="text-danger">
              {st.error ?? "OCR failed. Please try again."}
            </p>
            <button
              type="button"
              onClick={() => void scanReceipt(rc)}
              className="inline-flex items-center gap-1.5 rounded-control border border-border bg-surface px-3 py-1.5 font-medium text-ink transition-colors hover:border-border-strong hover:bg-surface-sunken"
            >
              Retry
            </button>
          </div>
        )}

        {rawText && (
          <div className="mt-2.5 border-t border-border pt-2">
            <button
              type="button"
              onClick={() => toggleRawText(rc.id)}
              className="inline-flex items-center gap-1 text-xs font-medium text-ink-muted transition-colors hover:text-ink"
            >
              <svg
                className={`h-3 w-3 transition-transform ${st.showRaw ? "rotate-90" : ""}`}
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="m7 5 5 5-5 5" />
              </svg>
              Raw text
            </button>
            {st.showRaw && (
              <pre className="mt-1.5 max-h-32 overflow-auto whitespace-pre-wrap rounded-control bg-surface-sunken p-2 font-mono text-[11px] leading-relaxed text-ink-muted">
                {rawText.length > RAW_TEXT_LIMIT
                  ? `${rawText.slice(0, RAW_TEXT_LIMIT)}…`
                  : rawText}
              </pre>
            )}
          </div>
        )}
      </div>
    );
  }

  async function submit() {
    setSubmitError(null);
    setSuccess(null);
    setWarnings([]);
    if (!travelRequestId) {
      setSubmitError("Select a travel request.");
      return;
    }
    const total = Number(amount);
    if (!amount.trim() || Number.isNaN(total) || total <= 0) {
      setSubmitError("Enter a valid amount.");
      return;
    }
    if (receipts.length === 0) {
      setSubmitError("Add at least one receipt.");
      return;
    }
    for (let i = 0; i < receipts.length; i += 1) {
      const r = receipts[i];
      if (
        !r.vendor.trim() ||
        !r.amount.trim() ||
        Number.isNaN(Number(r.amount)) ||
        !r.date ||
        r.file === null
      ) {
        setSubmitError(
          `Receipt ${i + 1}: vendor, amount, date and file are required.`,
        );
        return;
      }
    }
    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append("travelRequestId", travelRequestId);
      fd.append("amount", String(total));
      fd.append("currency", currency);
      fd.append(
        "receipts",
        JSON.stringify(
          receipts.map((r) => ({
            vendor: r.vendor.trim(),
            amount: Number(r.amount),
            currency: r.currency,
            date: r.date,
            category: r.category,
          })),
        ),
      );
      for (const r of receipts) {
        fd.append("files", r.file as File);
      }
      const res = await createReimbursement(fd);
      const trip = travelById.current.get(travelRequestId);
      setSuccess(
        trip
          ? `Reimbursement submitted for "${trip.title}".`
          : "Reimbursement submitted.",
      );
      setWarnings(
        res.duplicateWarnings.map(
          (w) =>
            `Possible duplicate: ${w.receipt} matches ${w.duplicateOf.vendor} (${formatMoney(
              w.duplicateOf.amount,
              res.reimbursement.currency,
            )}, ${formatDate(w.duplicateOf.date)})`,
        ),
      );
      setTravelRequestId("");
      setAmount("");
      setReceipts([{ ...EMPTY_RECEIPT }]);
      await load();
    } catch (e) {
      setSubmitError(errorMessage(e));
    } finally {
      setSubmitting(false);
    }
  }

  const canDecide =
    !!user && (user.role === "APPROVER" || user.role === "ADMIN");

  function openDecision(r: Reimbursement, action: "approve" | "reject") {
    setDecision({ reimbursement: r, action });
    setComment("");
    setDecisionError(null);
  }

  async function confirmDecision() {
    if (!decision) return;
    setDeciding(true);
    setDecisionError(null);
    try {
      const id = decision.reimbursement.id;
      const text = comment.trim() || undefined;
      if (decision.action === "approve") {
        await approveReimbursement(id, text);
      } else {
        await rejectReimbursement(id, text);
      }
      setDecision(null);
      await load();
    } catch (e) {
      setDecisionError(errorMessage(e));
    } finally {
      setDeciding(false);
    }
  }

  const showRequester = !!user && user.role !== "REQUESTER";

  return (
    <div className="space-y-6">
      <div className="mb-8 flex items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-control bg-accent-soft text-accent-strong">
          <ReceiptIcon />
        </div>
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.02em] text-ink">
            Reimbursements
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            Submit expense claims against your travel requests
          </p>
        </div>
      </div>

      {loading ? (
        <PageSpinner />
      ) : (
        <div className="space-y-6">
          {error && <ErrorBanner message={error} />}

          <Card className="p-6">
            <h2 className="mb-5 text-[15px] font-semibold text-ink">
              Submit reimbursement
            </h2>
            <div className="mt-5 space-y-5">
              <Field label="Travel request">
                <Select
                  value={travelRequestId}
                  disabled={travelOptions.length === 0}
                  onChange={(e) => setTravelRequestId(e.target.value)}
                >
                  {travelOptions.length === 0 && (
                    <option value="">No travel requests available</option>
                  )}
                  {travelOptions.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="grid grid-cols-1 gap-y-5 sm:grid-cols-2 sm:gap-x-6">
                <Field label="Amount">
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="0.00"
                  />
                </Field>
                <Field label="Currency">
                  <Select
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value)}
                  >
                    {CURRENCIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>

              <div>
                <div className="mb-2.5 flex items-center justify-between">
                  <span className="text-[13px] font-medium text-ink-muted">
                    Receipts
                  </span>
                  <span className="text-xs text-ink-faint">
                    {receipts.length}{" "}
                    {receipts.length === 1 ? "receipt" : "receipts"}
                  </span>
                </div>
                <div className="space-y-5">
                  {receipts.map((row, i) => (
                    <div
                      key={i}
                      className="rounded-control border border-border bg-surface-sunken p-6 transition-colors hover:border-border-strong"
                    >
                      <div className="mb-3.5 flex items-center justify-between">
                        <span className="text-xs font-semibold uppercase tracking-wide text-ink-faint">
                          Receipt {i + 1}
                        </span>
                        <button
                          type="button"
                          onClick={() => removeReceipt(i)}
                          className="inline-flex items-center gap-2 rounded-control px-4 py-2.5 text-sm font-medium text-danger transition-colors hover:bg-danger-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-danger"
                        >
                          <TrashIcon />
                          Remove
                        </button>
                      </div>
                      <div className="grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2">
                        <Field label="Vendor">
                          <Input
                            value={row.vendor}
                            onChange={(e) =>
                              updateReceipt(i, { vendor: e.target.value })
                            }
                            placeholder="Vendor name"
                          />
                        </Field>
                        <Field label="Amount">
                          <Input
                            type="number"
                            min="0"
                            step="0.01"
                            value={row.amount}
                            onChange={(e) =>
                              updateReceipt(i, { amount: e.target.value })
                            }
                            placeholder="0.00"
                          />
                        </Field>
                        <Field label="Currency">
                          <Select
                            value={row.currency}
                            onChange={(e) =>
                              updateReceipt(i, { currency: e.target.value })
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
                              updateReceipt(i, { date: e.target.value })
                            }
                          />
                        </Field>
                        <Field label="Category">
                          <Select
                            value={row.category}
                            onChange={(e) =>
                              updateReceipt(i, {
                                category: e.target
                                  .value as ReceiptCategory,
                              })
                            }
                          >
                            {RECEIPT_CATEGORIES.map((c) => (
                              <option key={c} value={c}>
                                {c.replace(/_/g, " ").toLowerCase()}
                              </option>
                            ))}
                          </Select>
                        </Field>
                      </div>
                      <div className="mt-5">
                        <Field label="File (PDF or image)">
                          <Input
                            type="file"
                            accept=".pdf,image/*"
                            onChange={(e) =>
                              updateReceipt(i, {
                                file: e.target.files?.[0] ?? null,
                              })
                            }
                          />
                        </Field>
                      </div>
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={addReceipt}
                  className="mt-3 inline-flex items-center gap-2 rounded-control border border-dashed border-border-strong px-4 py-2.5 text-sm font-medium text-ink-muted transition-colors hover:border-accent hover:bg-accent-soft hover:text-accent-strong focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  <PlusIcon />
                  Add receipt
                </button>
              </div>

              {submitError && <ErrorBanner message={submitError} />}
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
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="m7 10 2 2 4-4.5"
                    />
                  </svg>
                  <span>{success}</span>
                </div>
              )}
              {warnings.length > 0 && (
                <div className="space-y-2">
                  {warnings.map((w, i) => (
                    <WarningBanner key={i} message={w} />
                  ))}
                </div>
              )}

              <div className="mt-8 flex flex-col gap-3 border-t border-border pt-5 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-xs text-ink-faint">
                  Receipts are checked for duplicates automatically on submit.
                </p>
                <Button
                  type="button"
                  className="w-full sm:w-auto"
                  disabled={submitting}
                  onClick={() => void submit()}
                >
                  {submitting ? "Submitting…" : "Submit reimbursement"}
                </Button>
              </div>
            </div>
          </Card>

          <Card className="p-4 sm:p-6">
            <h2 className="mb-5 text-[15px] font-semibold text-ink">
              Your reimbursements
            </h2>
            {reimbursements.length === 0 ? (
              <div className="mt-4">
                <EmptyState
                  title="No reimbursements"
                  message="Submitted reimbursements will appear here."
                />
              </div>
            ) : (
              <div className="mt-5 -mx-4 overflow-x-auto sm:-mx-6">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-y border-border bg-surface-sunken text-left">
                      <th className="px-5 py-3 text-[11px] font-medium uppercase tracking-wide text-ink-faint">
                        Travel
                      </th>
                      {showRequester && (
                        <th className="px-5 py-3 text-[11px] font-medium uppercase tracking-wide text-ink-faint">
                          Requester
                        </th>
                      )}
                      <th className="px-5 py-3 text-right text-[11px] font-medium uppercase tracking-wide text-ink-faint">
                        Amount
                      </th>
                      <th className="px-5 py-3 text-[11px] font-medium uppercase tracking-wide text-ink-faint">
                        Status
                      </th>
                      <th className="px-5 py-3 text-[11px] font-medium uppercase tracking-wide text-ink-faint">
                        Submitted
                      </th>
                      <th className="px-5 py-3 text-[11px] font-medium uppercase tracking-wide text-ink-faint">
                        Receipts
                      </th>
                      {canDecide && (
                        <th className="px-5 py-3 text-[11px] font-medium uppercase tracking-wide text-ink-faint">
                          Actions
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {reimbursements.map((r) => (
                      <tr
                        key={r.id}
                        className="transition-colors hover:bg-surface-sunken/60"
                      >
                        <td className="px-5 py-4">
                          <Link
                            to={`/requests/${r.travelRequest.request.id}`}
                            className="font-medium text-accent hover:text-accent-strong"
                          >
                            {r.travelRequest.request.title}
                          </Link>
                        </td>
                        {showRequester && (
                          <td className="px-5 py-4 text-ink-muted">
                            {r.requester.name}
                          </td>
                        )}
                        <td className="px-5 py-4 text-right font-medium text-ink tabular-nums">
                          {formatMoney(r.amount, r.currency)}
                        </td>
                        <td className="px-5 py-4">
                          <StatusBadge status={r.status} />
                        </td>
                        <td className="px-5 py-4 text-ink-muted">
                          {formatDate(r.submittedAt)}
                        </td>
                        <td className="px-5 py-4 text-ink-muted">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="tabular-nums">
                              {r.receipts.length}
                            </span>
                            {r.receipts.map((rc) => {
                              const st = ocrPanels[rc.id];
                              const scanning = st?.phase === "scanning";
                              return (
                                <span
                                  key={rc.id}
                                  className="inline-flex items-center gap-1.5"
                                >
                                  <Badge value={rc.category} />
                                  <button
                                    type="button"
                                    disabled={scanning}
                                    onClick={() => void scanReceipt(rc)}
                                    className="inline-flex items-center gap-1 rounded-control border border-border bg-surface px-2 py-1 text-[11px] font-medium text-ink-muted transition-colors hover:border-border-strong hover:text-ink disabled:cursor-not-allowed disabled:opacity-60"
                                  >
                                    {scanning ? (
                                      <span className="h-3 w-3 animate-spin rounded-full border-2 border-accent border-t-transparent" />
                                    ) : (
                                      <ScanIcon />
                                    )}
                                    {scanning ? "Scanning…" : "Scan"}
                                  </button>
                                </span>
                              );
                            })}
                          </div>
                          {r.receipts.map((rc) => renderOcrPanel(rc))}
                        </td>
                        {canDecide && (
                          <td className="px-5 py-4">
                            {r.status === "SUBMITTED" ? (
                              <div className="flex gap-2">
                                <Button
                                  type="button"
                                  onClick={() => openDecision(r, "approve")}
                                >
                                  Approve
                                </Button>
                                <Button
                                  type="button"
                                  variant="danger"
                                  onClick={() => openDecision(r, "reject")}
                                >
                                  Reject
                                </Button>
                              </div>
                            ) : (
                              <span className="text-xs text-ink-faint">—</span>
                            )}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          {duplicates.length > 0 && (
            <Card className="p-6">
              <h2 className="mb-5 text-[15px] font-semibold text-ink">
                Duplicate detection
              </h2>
              <p className="mt-1 text-sm text-ink-muted">
                Receipts that look like duplicates of previously submitted ones.
              </p>
              <ul className="mt-4 space-y-2">
                {duplicates.map((d, i) => (
                  <li
                    key={i}
                    className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-control border border-warning/20 bg-warning-soft px-4 py-3 text-sm text-warning-strong"
                  >
                    <svg
                      className="h-4 w-4 shrink-0"
                      viewBox="0 0 20 20"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={1.8}
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M10 3.5 2.5 16.5h15L10 3.5Z"
                      />
                      <path strokeLinecap="round" d="M10 8.5v3M10 14h.01" />
                    </svg>
                    <span className="font-medium">{d.a.vendor}</span>
                    <span className="tabular-nums">
                      {formatMoney(d.a.amount, d.a.currency)}
                    </span>
                    <span className="text-warning/70">
                      on {formatDate(d.a.date)}
                    </span>
                    <span className="mx-1 font-semibold text-warning-strong/60">
                      vs
                    </span>
                    <span className="font-medium">{d.b.vendor}</span>
                    <span className="tabular-nums">
                      {formatMoney(d.b.amount, d.b.currency)}
                    </span>
                    <span className="text-warning/70">
                      on {formatDate(d.b.date)}
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      )}

      <Modal
        open={decision !== null}
        onClose={() => setDecision(null)}
        title={
          decision?.action === "approve"
            ? "Approve reimbursement"
            : "Reject reimbursement"
        }
      >
        {decision && (
          <div className="space-y-5">
            <p className="text-sm leading-relaxed text-ink-muted">
              {decision.action === "approve" ? "Approve" : "Reject"} the
              reimbursement of{" "}
              <span className="font-medium text-ink tabular-nums">
                {formatMoney(
                  decision.reimbursement.amount,
                  decision.reimbursement.currency,
                )}
              </span>{" "}
              for "{decision.reimbursement.travelRequest.request.title}"
              submitted by{" "}
              <span className="font-medium text-ink">
                {decision.reimbursement.requester.name}
              </span>
              .
            </p>
            <Field label="Comment (optional)">
              <Textarea
                rows={3}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Add an optional comment"
              />
            </Field>
            {decisionError && <ErrorBanner message={decisionError} />}
            <div className="flex flex-wrap justify-end gap-3 border-t border-border pt-4">
              <Button
                type="button"
                variant="secondary"
                disabled={deciding}
                onClick={() => setDecision(null)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant={decision.action === "approve" ? "primary" : "danger"}
                disabled={deciding}
                onClick={() => void confirmDecision()}
              >
                {deciding
                  ? "Saving…"
                  : decision.action === "approve"
                    ? "Approve"
                    : "Reject"}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
