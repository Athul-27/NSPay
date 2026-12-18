import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  approveReimbursement,
  createReimbursement,
  errorMessage,
  formatMoney,
  formatDate,
  listDuplicateReceipts,
  listReimbursements,
  listTravel,
  rejectReimbursement,
} from "../lib/api";
import type { DuplicatePair, PurchaseRequest, Reimbursement } from "../lib/types";
import { useAuth } from "../context/AuthContext";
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
  WarningBanner,
} from "../components/ui";

const CURRENCIES = ["USD", "INR", "EUR", "GBP", "JPY", "SGD", "AED", "AUD", "CAD"];

interface ReceiptRow {
  vendor: string;
  amount: string;
  currency: string;
  date: string;
  file: File | null;
}

const EMPTY_RECEIPT: ReceiptRow = {
  vendor: "",
  amount: "",
  currency: "USD",
  date: "",
  file: null,
};

export default function Reimbursements() {
  const { user } = useAuth();
  const [travelOptions, setTravelOptions] = useState<{ value: string; label: string }[]>([]);
  const [reimbursements, setReimbursements] = useState<Reimbursement[]>([]);
  const [duplicates, setDuplicates] = useState<DuplicatePair[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [travelRequestId, setTravelRequestId] = useState("");
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [receipts, setReceipts] = useState<ReceiptRow[]>([{ ...EMPTY_RECEIPT }]);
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
  const travelById = useRef<Map<string, PurchaseRequest>>(new Map());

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
    setReceipts((rows) => rows.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  }

  function addReceipt() {
    setReceipts((rows) => [...rows, { ...EMPTY_RECEIPT }]);
  }

  function removeReceipt(index: number) {
    setReceipts((rows) => rows.filter((_, i) => i !== index));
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
        setSubmitError(`Receipt ${i + 1}: vendor, amount, date and file are required.`);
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
          }))
        )
      );
      for (const r of receipts) {
        fd.append("files", r.file as File);
      }
      const res = await createReimbursement(fd);
      const trip = travelById.current.get(travelRequestId);
      setSuccess(
        trip ? `Reimbursement submitted for "${trip.title}".` : "Reimbursement submitted."
      );
      setWarnings(
        res.duplicateWarnings.map(
          (w) =>
            `Possible duplicate: ${w.receipt} matches ${w.duplicateOf.vendor} (${formatMoney(
              w.duplicateOf.amount,
              res.reimbursement.currency
            )}, ${formatDate(w.duplicateOf.date)})`
        )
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

  const canDecide = !!user && (user.role === "APPROVER" || user.role === "ADMIN");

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
      <div>
        <h1 className="text-xl font-bold text-slate-900">Reimbursements</h1>
        <p className="text-sm text-slate-500">
          Submit expense claims against your travel requests
        </p>
      </div>

      {loading ? (
        <PageSpinner />
      ) : (
        <div className="space-y-6">
          {error && <ErrorBanner message={error} />}

          <Card className="p-5">
            <h2 className="text-base font-semibold text-slate-900">Submit reimbursement</h2>
            <div className="mt-4 space-y-4">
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
              <div className="grid grid-cols-2 gap-3">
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
                  <Select value={currency} onChange={(e) => setCurrency(e.target.value)}>
                    {CURRENCIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>

              <div>
                <span className="mb-2 block text-sm font-medium text-slate-700">Receipts</span>
                <div className="space-y-3">
                  {receipts.map((row, i) => (
                    <div key={i} className="rounded-lg border border-slate-200 p-3">
                      <div className="mb-3 flex items-center justify-between">
                        <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                          Receipt {i + 1}
                        </span>
                        <Button
                          type="button"
                          variant="ghost"
                          className="px-2 py-1 text-rose-600 hover:bg-rose-50"
                          onClick={() => removeReceipt(i)}
                        >
                          Remove
                        </Button>
                      </div>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <Field label="Vendor">
                          <Input
                            value={row.vendor}
                            onChange={(e) => updateReceipt(i, { vendor: e.target.value })}
                            placeholder="Vendor name"
                          />
                        </Field>
                        <Field label="Amount">
                          <Input
                            type="number"
                            min="0"
                            step="0.01"
                            value={row.amount}
                            onChange={(e) => updateReceipt(i, { amount: e.target.value })}
                            placeholder="0.00"
                          />
                        </Field>
                        <Field label="Currency">
                          <Select
                            value={row.currency}
                            onChange={(e) => updateReceipt(i, { currency: e.target.value })}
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
                            onChange={(e) => updateReceipt(i, { date: e.target.value })}
                          />
                        </Field>
                      </div>
                      <div className="mt-3">
                        <Field label="File (PDF or image)">
                          <Input
                            type="file"
                            accept=".pdf,image/*"
                            onChange={(e) =>
                              updateReceipt(i, { file: e.target.files?.[0] ?? null })
                            }
                          />
                        </Field>
                      </div>
                    </div>
                  ))}
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  className="mt-3"
                  onClick={addReceipt}
                >
                  Add receipt
                </Button>
              </div>

              {submitError && <ErrorBanner message={submitError} />}
              {success && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
                  {success}
                </div>
              )}
              {warnings.length > 0 && (
                <div className="space-y-2">
                  {warnings.map((w, i) => (
                    <WarningBanner key={i} message={w} />
                  ))}
                </div>
              )}

              <Button
                type="button"
                disabled={submitting}
                onClick={() => void submit()}
              >
                {submitting ? "Submitting…" : "Submit reimbursement"}
              </Button>
            </div>
          </Card>

          <Card className="p-5">
            <h2 className="text-base font-semibold text-slate-900">Your reimbursements</h2>
            {reimbursements.length === 0 ? (
              <div className="mt-4">
                <EmptyState
                  title="No reimbursements"
                  message="Submitted reimbursements will appear here."
                />
              </div>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
                      <th className="px-4 py-3">Travel</th>
                      {showRequester && <th className="px-4 py-3">Requester</th>}
                      <th className="px-4 py-3">Amount</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Submitted</th>
                      <th className="px-4 py-3">Receipts</th>
                      {canDecide && <th className="px-4 py-3">Actions</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {reimbursements.map((r) => (
                      <tr key={r.id}>
                        <td className="px-4 py-3">
                          <Link
                            to={`/requests/${r.travelRequest.request.id}`}
                            className="font-medium text-indigo-600 hover:text-indigo-800"
                          >
                            {r.travelRequest.request.title}
                          </Link>
                        </td>
                        {showRequester && (
                          <td className="px-4 py-3 text-slate-600">{r.requester.name}</td>
                        )}
                        <td className="px-4 py-3 text-slate-900">
                          {formatMoney(r.amount, r.currency)}
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge status={r.status} />
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          {formatDate(r.submittedAt)}
                        </td>
                        <td className="px-4 py-3 text-slate-600">{r.receipts.length}</td>
                        {canDecide && (
                          <td className="px-4 py-3">
                            {r.status === "SUBMITTED" ? (
                              <div className="flex gap-2">
                                <Button
                                  type="button"
                                  className="px-2.5 py-1 text-xs"
                                  onClick={() => openDecision(r, "approve")}
                                >
                                  Approve
                                </Button>
                                <Button
                                  type="button"
                                  variant="danger"
                                  className="px-2.5 py-1 text-xs"
                                  onClick={() => openDecision(r, "reject")}
                                >
                                  Reject
                                </Button>
                              </div>
                            ) : (
                              <span className="text-xs text-slate-400">—</span>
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
            <Card className="p-5">
              <h2 className="text-base font-semibold text-slate-900">Duplicate detection</h2>
              <p className="mt-1 text-sm text-slate-500">
                Receipts that look like duplicates of previously submitted ones.
              </p>
              <ul className="mt-3 space-y-2">
                {duplicates.map((d, i) => (
                  <li
                    key={i}
                    className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800"
                  >
                    {d.a.vendor} / {formatMoney(d.a.amount, d.a.currency)} on{" "}
                    {formatDate(d.a.date)}
                    <span className="mx-2 font-semibold">vs</span>
                    {d.b.vendor} / {formatMoney(d.b.amount, d.b.currency)} on{" "}
                    {formatDate(d.b.date)}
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
        title={decision?.action === "approve" ? "Approve reimbursement" : "Reject reimbursement"}
      >
        {decision && (
          <div className="space-y-4">
            <p className="text-sm text-slate-600">
              {decision.action === "approve" ? "Approve" : "Reject"} the reimbursement of{" "}
              {formatMoney(decision.reimbursement.amount, decision.reimbursement.currency)} for "
              {decision.reimbursement.travelRequest.request.title}" submitted by{" "}
              {decision.reimbursement.requester.name}.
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
            <div className="flex justify-end gap-2">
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
