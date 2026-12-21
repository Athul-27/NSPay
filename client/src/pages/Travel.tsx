import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  createTravel,
  errorMessage,
  formatMoney,
  formatDate,
  listTravel,
} from "../lib/api";
import type { PurchaseRequest } from "../lib/types";
import { useAuth } from "../context/AuthContext";
import {
  Button,
  Card,
  EmptyState,
  ErrorBanner,
  Field,
  Input,
  PageSpinner,
  Select,
  StatusBadge,
  Textarea,
} from "../components/ui";

const CURRENCIES = ["USD", "INR", "EUR", "GBP", "JPY", "SGD", "AED", "AUD", "CAD"];

function TravelIcon() {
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
        d="M17.5 2.5 2.5 8.75l6 2.25m8.75-8.5-6.25 15-2.5-6.5m8.75-8.5-8.75 8.5"
      />
    </svg>
  );
}

interface FormState {
  title: string;
  description: string;
  amount: string;
  currency: string;
  department: string;
  projectId: string;
  origin: string;
  destination: string;
  domestic: boolean;
  passportNumber: string;
  visaRequired: boolean;
  departDate: string;
  returnDate: string;
  travelers: string;
  estimatedCost: string;
}

export default function Travel() {
  const { user } = useAuth();
  const [trips, setTrips] = useState<PurchaseRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(() => ({
    title: "",
    description: "",
    amount: "",
    currency: "INR",
    department: user?.department ?? "",
    projectId: "",
    origin: "",
    destination: "",
    domestic: false,
    passportNumber: "",
    visaRequired: false,
    departDate: "",
    returnDate: "",
    travelers: "1",
    estimatedCost: "",
  }));

  const load = useCallback(async () => {
    try {
      const res = await listTravel();
      setTrips(res.requests);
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

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function submit() {
    setSubmitError(null);
    setSuccess(null);
    if (!form.title.trim() || !form.description.trim() || !form.department.trim()) {
      setSubmitError("Title, description and department are required.");
      return;
    }
    const amount = Number(form.amount);
    if (!form.amount.trim() || Number.isNaN(amount) || amount <= 0) {
      setSubmitError("Enter a valid amount.");
      return;
    }
    if (!form.origin.trim() || !form.destination.trim()) {
      setSubmitError("Origin and destination are required.");
      return;
    }
    if (!form.domestic && form.passportNumber.trim() === "") {
      setSubmitError("Passport number is required for international trips.");
      return;
    }
    if (!form.departDate || !form.returnDate) {
      setSubmitError("Departure and return dates are required.");
      return;
    }
    const travelers = Number(form.travelers);
    if (Number.isNaN(travelers) || travelers < 1) {
      setSubmitError("Travelers must be at least 1.");
      return;
    }
    setSubmitting(true);
    try {
      await createTravel({
        type: "TRAVEL",
        title: form.title.trim(),
        description: form.description.trim(),
        amount,
        currency: form.currency,
        department: form.department.trim(),
        projectId: form.projectId.trim() === "" ? null : form.projectId.trim(),
        origin: form.origin.trim(),
        destination: form.destination.trim(),
        domestic: form.domestic,
        ...(form.domestic
          ? {}
          : {
              passportNumber: form.passportNumber.trim(),
              visaRequired: form.visaRequired,
            }),
        departDate: form.departDate,
        returnDate: form.returnDate,
        travelers,
        estimatedCost: form.estimatedCost.trim() === "" ? undefined : Number(form.estimatedCost),
      });
      setForm((f) => ({
        title: "",
        description: "",
        amount: "",
        currency: f.currency,
        department: f.department,
        projectId: "",
        origin: "",
        destination: "",
        domestic: false,
        passportNumber: "",
        visaRequired: false,
        departDate: "",
        returnDate: "",
        travelers: "1",
        estimatedCost: "",
      }));
      setSuccess("Travel request submitted for approval");
      await load();
    } catch (e) {
      setSubmitError(errorMessage(e));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="mb-8 flex items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-control bg-accent-soft text-accent-strong">
          <TravelIcon />
        </div>
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.02em] text-ink">Travel</h1>
          <p className="mt-1 text-sm text-ink-muted">Create travel requests and track their status</p>
        </div>
      </div>

      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        <Card className="w-full shrink-0 p-6 lg:w-96">
          <h2 className="mb-5 text-[15px] font-semibold text-ink">
            New travel request
          </h2>
          <div className="space-y-5">
            <Field label="Title">
              <Input
                value={form.title}
                onChange={(e) => set("title", e.target.value)}
                placeholder="e.g. Customer visit — Berlin"
              />
            </Field>
            <Field label="Description">
              <Textarea
                rows={3}
                value={form.description}
                onChange={(e) => set("description", e.target.value)}
                placeholder="Purpose of the trip…"
              />
            </Field>
            <div className="grid grid-cols-1 gap-y-5 sm:grid-cols-2 sm:gap-x-6">
              <Field label="Amount">
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.amount}
                  onChange={(e) => set("amount", e.target.value)}
                  placeholder="0.00"
                />
              </Field>
              <Field label="Currency">
                <Select value={form.currency} onChange={(e) => set("currency", e.target.value)}>
                  {CURRENCIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <Field label="Department">
              <Input
                value={form.department}
                onChange={(e) => set("department", e.target.value)}
                placeholder="Engineering"
              />
            </Field>
            <Field label="Project ID (optional)">
              <Input
                value={form.projectId}
                onChange={(e) => set("projectId", e.target.value)}
                placeholder="e.g. PRJ-204"
              />
            </Field>
            <div className="grid grid-cols-1 gap-y-5 sm:grid-cols-2 sm:gap-x-6">
              <Field label="Origin">
                <Input
                  value={form.origin}
                  onChange={(e) => set("origin", e.target.value)}
                  placeholder="Bengaluru"
                />
              </Field>
              <Field label="Destination">
                <Input
                  value={form.destination}
                  onChange={(e) => set("destination", e.target.value)}
                  placeholder="Berlin"
                />
              </Field>
            </div>
            <label className="flex items-center gap-2.5 text-sm text-ink">
              <input
                type="checkbox"
                checked={form.domestic}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    domestic: e.target.checked,
                    passportNumber: e.target.checked ? "" : f.passportNumber,
                    visaRequired: e.target.checked ? false : f.visaRequired,
                  }))
                }
                className="h-5 w-5 shrink-0 accent-accent"
              />
              Domestic trip
            </label>
            {!form.domestic && (
              <>
                <Field label="Passport number">
                  <Input
                    value={form.passportNumber}
                    onChange={(e) => set("passportNumber", e.target.value)}
                    placeholder="e.g. X1234567"
                  />
                </Field>
                <div className="flex items-center gap-2.5">
                  <input
                    id="travel-visa-required"
                    type="checkbox"
                    checked={form.visaRequired}
                    onChange={(e) => set("visaRequired", e.target.checked)}
                    className="h-5 w-5 shrink-0 accent-accent"
                  />
                  <label htmlFor="travel-visa-required" className="text-sm text-ink">
                    Visa required
                  </label>
                </div>
              </>
            )}
            <div className="grid grid-cols-1 gap-y-5 sm:grid-cols-2 sm:gap-x-6">
              <Field label="Depart date">
                <Input
                  type="date"
                  value={form.departDate}
                  onChange={(e) => set("departDate", e.target.value)}
                />
              </Field>
              <Field label="Return date">
                <Input
                  type="date"
                  value={form.returnDate}
                  onChange={(e) => set("returnDate", e.target.value)}
                />
              </Field>
            </div>
            <div className="grid grid-cols-1 gap-y-5 sm:grid-cols-2 sm:gap-x-6">
              <Field label="Travelers">
                <Input
                  type="number"
                  min="1"
                  value={form.travelers}
                  onChange={(e) => set("travelers", e.target.value)}
                />
              </Field>
              <Field label="Estimated cost (optional)">
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.estimatedCost}
                  onChange={(e) => set("estimatedCost", e.target.value)}
                  placeholder="0.00"
                />
              </Field>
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
                  <path strokeLinecap="round" strokeLinejoin="round" d="m7 10 2 2 4-4.5" />
                </svg>
                <span>{success}</span>
              </div>
            )}

            <div className="mt-8 border-t border-border pt-5">
              <Button
                type="button"
                className="w-full"
                disabled={submitting}
                onClick={() => void submit()}
              >
                {submitting ? "Submitting…" : "Submit travel request"}
              </Button>
            </div>
          </div>
        </Card>

        <div className="min-w-0 flex-1 space-y-6">
          {error && <ErrorBanner message={error} />}
          {loading ? (
            <PageSpinner />
          ) : trips.length === 0 ? (
            <EmptyState
              title="No travel requests"
              message="Travel requests you submit will appear here."
            />
          ) : (
            <Card className="overflow-hidden">
              <div className="border-b border-border px-5 py-4">
                <h2 className="text-[15px] font-semibold text-ink">
                  Your travel requests
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-y border-border bg-surface-sunken text-left">
                      <th className="px-5 py-3 text-[11px] font-medium uppercase tracking-wide text-ink-faint">
                        Trip
                      </th>
                      <th className="px-5 py-3 text-[11px] font-medium uppercase tracking-wide text-ink-faint">
                        Dates
                      </th>
                      <th className="px-5 py-3 text-right text-[11px] font-medium uppercase tracking-wide text-ink-faint">
                        Travelers
                      </th>
                      <th className="px-5 py-3 text-right text-[11px] font-medium uppercase tracking-wide text-ink-faint">
                        Est. cost
                      </th>
                      <th className="px-5 py-3 text-right text-[11px] font-medium uppercase tracking-wide text-ink-faint">
                        Amount
                      </th>
                      <th className="px-5 py-3 text-[11px] font-medium uppercase tracking-wide text-ink-faint">
                        Status
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {trips.map((req) => {
                      const t = req.travelRequest;
                      return (
                        <tr
                          key={req.id}
                          className="transition-colors hover:bg-surface-sunken/60"
                        >
                          <td className="px-5 py-4">
                            <Link
                              to={`/requests/${req.id}`}
                              className="font-medium text-accent hover:text-accent-strong"
                            >
                              {req.title}
                            </Link>
                            {t && (
                              <p className="mt-1 text-xs text-ink-muted">
                                {t.origin} → {t.destination} ·{" "}
                                {t.domestic ? "Domestic" : "International"}
                              </p>
                            )}
                            {t && t.visaRequired && (
                              <span className="mt-1.5 inline-flex items-center rounded-pill bg-warning-soft px-2.5 py-1 text-[11px] font-medium text-warning-strong">
                                Visa required
                              </span>
                            )}
                            {t && t.reimbursements && t.reimbursements.length > 0 && (
                              <p className="mt-1 text-xs text-ink-faint">
                                {t.reimbursements.length} ·{" "}
                                {t.reimbursements.map((r) => r.status).join(", ")}
                              </p>
                            )}
                          </td>
                          <td className="px-5 py-4 text-ink-muted">
                            {t ? (
                              <span>
                                {formatDate(t.departDate)} – {formatDate(t.returnDate)}
                              </span>
                            ) : (
                              <span>—</span>
                            )}
                          </td>
                          <td className="px-5 py-4 text-right tabular-nums text-ink-muted">
                            {t ? t.travelers : "—"}
                          </td>
                          <td className="px-5 py-4 text-right font-medium tabular-nums text-ink">
                            {t && t.estimatedCost !== null
                              ? formatMoney(t.estimatedCost, t.currency)
                              : "—"}
                          </td>
                          <td className="px-5 py-4 text-right font-medium tabular-nums text-ink">
                            {formatMoney(req.amount, req.currency)}
                          </td>
                          <td className="px-5 py-4">
                            <StatusBadge status={req.status} />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
