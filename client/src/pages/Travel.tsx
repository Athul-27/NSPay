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
    currency: "USD",
    department: user?.department ?? "",
    projectId: "",
    origin: "",
    destination: "",
    domestic: false,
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
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Travel</h1>
        <p className="text-sm text-slate-500">Create travel requests and track their status</p>
      </div>

      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        <Card className="w-full shrink-0 p-5 lg:w-96">
          <h2 className="text-base font-semibold text-slate-900">New travel request</h2>
          <div className="mt-4 space-y-4">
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
            <div className="grid grid-cols-2 gap-3">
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
            <div className="grid grid-cols-2 gap-3">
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
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={form.domestic}
                onChange={(e) => set("domestic", e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              Domestic trip
            </label>
            <div className="grid grid-cols-2 gap-3">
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
            <div className="grid grid-cols-2 gap-3">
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
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
                {success}
              </div>
            )}

            <Button
              type="button"
              className="w-full"
              disabled={submitting}
              onClick={() => void submit()}
            >
              {submitting ? "Submitting…" : "Submit travel request"}
            </Button>
          </div>
        </Card>

        <div className="min-w-0 flex-1 space-y-3">
          {error && <ErrorBanner message={error} />}
          {loading ? (
            <PageSpinner />
          ) : trips.length === 0 ? (
            <EmptyState
              title="No travel requests"
              message="Travel requests you submit will appear here."
            />
          ) : (
            trips.map((req) => {
              const t = req.travelRequest;
              return (
                <Card key={req.id} className="p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          to={`/requests/${req.id}`}
                          className="font-semibold text-slate-900 hover:text-indigo-600"
                        >
                          {req.title}
                        </Link>
                        <StatusBadge status={req.status} />
                      </div>
                      {t && (
                        <p className="mt-1 text-sm text-slate-600">
                          {t.origin} → {t.destination} · {t.domestic ? "Domestic" : "International"}
                        </p>
                      )}
                    </div>
                    <p className="shrink-0 text-sm font-semibold text-slate-900">
                      {formatMoney(req.amount, req.currency)}
                    </p>
                  </div>
                  {t && (
                    <div className="mt-3 grid grid-cols-2 gap-3 text-sm text-slate-600 sm:grid-cols-4">
                      <div>
                        <span className="block text-xs uppercase tracking-wide text-slate-400">
                          Dates
                        </span>
                        {formatDate(t.departDate)} – {formatDate(t.returnDate)}
                      </div>
                      <div>
                        <span className="block text-xs uppercase tracking-wide text-slate-400">
                          Travelers
                        </span>
                        {t.travelers}
                      </div>
                      <div>
                        <span className="block text-xs uppercase tracking-wide text-slate-400">
                          Estimated cost
                        </span>
                        {t.estimatedCost !== null
                          ? formatMoney(t.estimatedCost, t.currency)
                          : "—"}
                      </div>
                      {t.reimbursements && t.reimbursements.length > 0 && (
                        <div>
                          <span className="block text-xs uppercase tracking-wide text-slate-400">
                            Reimbursements
                          </span>
                          {t.reimbursements.length} ·{" "}
                          {t.reimbursements.map((r) => r.status).join(", ")}
                        </div>
                      )}
                    </div>
                  )}
                </Card>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
