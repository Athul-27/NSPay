import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { createRequest, errorMessage, intake } from "../lib/api";
import type { IntakeResult, RequestType } from "../lib/types";
import { useAuth } from "../context/AuthContext";
import { Button, Card, ErrorBanner, Field, Input, Select, Textarea } from "../components/ui";

const TYPES: RequestType[] = ["MATERIAL", "SERVICE", "TRAVEL", "MISC"];
const CURRENCIES = ["USD", "INR", "EUR", "GBP", "JPY", "SGD", "AED", "AUD", "CAD"];

interface FormState {
  type: RequestType;
  title: string;
  description: string;
  amount: string;
  currency: string;
  department: string;
  projectId: string;
}

export default function NewRequest() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [prompt, setPrompt] = useState("");
  const [analyzing, setAnalyzing] = useState(false);
  const [result, setResult] = useState<IntakeResult | null>(null);
  const [intakeError, setIntakeError] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>({
    type: "MATERIAL",
    title: "",
    description: "",
    amount: "",
    currency: "USD",
    department: user?.department ?? "",
    projectId: "",
  });
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function runIntake() {
    if (prompt.trim().length === 0) {
      setIntakeError("Describe what you need before running the analysis.");
      return;
    }
    setAnalyzing(true);
    setIntakeError(null);
    try {
      const res = await intake(prompt.trim());
      const r = res.result;
      setResult(r);
      setForm((f) => ({
        ...f,
        type: r.type,
        title: r.title || f.title,
        description: r.description || f.description,
        department: r.department && r.department !== "General" ? r.department : f.department,
        amount: r.amount !== null ? String(r.amount) : f.amount,
        currency: r.currency ?? f.currency,
      }));
    } catch (e) {
      setIntakeError(errorMessage(e));
    } finally {
      setAnalyzing(false);
    }
  }

  async function submit() {
    setSubmitError(null);
    if (
      form.title.trim().length === 0 ||
      form.description.trim().length === 0 ||
      form.amount.trim().length === 0
    ) {
      setSubmitError("Title, description and amount are required.");
      return;
    }
    const amount = Number(form.amount);
    if (!Number.isFinite(amount) || amount < 0) {
      setSubmitError("Amount must be a number greater than or equal to 0.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await createRequest({
        type: form.type,
        title: form.title.trim(),
        description: form.description.trim(),
        amount,
        currency: form.currency,
        department: form.department.trim(),
        projectId: form.projectId.trim() || undefined,
      });
      navigate(`/requests/${res.request.id}`);
    } catch (e) {
      setSubmitError(errorMessage(e));
    } finally {
      setSubmitting(false);
    }
  }

  const confidencePct = result ? Math.round(result.confidence * 100) : 0;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">New Request</h1>
        <p className="mt-0.5 text-sm text-slate-500">
          Describe it in plain language — AI fills in the form for you
        </p>
      </div>

      <Card className="p-5">
        <h2 className="text-sm font-semibold text-slate-900">AI Intake</h2>
        <div className="mt-3 space-y-3">
          <Textarea
            rows={4}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Describe what you need in plain language, e.g. 'Engineering team needs 5 laptops around 1200 USD each before Dec 20'"
          />
          <Button onClick={() => void runIntake()} disabled={analyzing}>
            {analyzing ? "Analyzing..." : "Analyze with AI"}
          </Button>
          {intakeError && <ErrorBanner message={intakeError} />}
          {result && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium text-slate-700">
                  Confidence: {confidencePct}%
                </p>
                <p className="text-xs font-medium text-indigo-600">
                  Form pre-filled — review and submit
                </p>
              </div>
              {result.matched.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {result.matched.map((m) => (
                    <span
                      key={m}
                      className="rounded-full bg-slate-200 px-2 py-0.5 text-xs text-slate-600"
                    >
                      {m}
                    </span>
                  ))}
                </div>
              )}
              <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-5">
                <div>
                  <dt className="text-xs uppercase text-slate-400">Type</dt>
                  <dd className="mt-0.5 text-sm text-slate-900">{result.type}</dd>
                </div>
                <div>
                  <dt className="text-xs uppercase text-slate-400">Amount</dt>
                  <dd className="mt-0.5 text-sm text-slate-900">
                    {result.amount !== null
                      ? `${result.amount} ${result.currency ?? ""}`.trim()
                      : "—"}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs uppercase text-slate-400">Department</dt>
                  <dd className="mt-0.5 text-sm text-slate-900">
                    {result.department || "—"}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs uppercase text-slate-400">Quantity</dt>
                  <dd className="mt-0.5 text-sm text-slate-900">
                    {result.quantity ?? "—"}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs uppercase text-slate-400">Deadline</dt>
                  <dd className="mt-0.5 text-sm text-slate-900">
                    {result.deadline ?? "—"}
                  </dd>
                </div>
              </dl>
              {result.type === "TRAVEL" && (
                <p className="mt-3 text-sm text-slate-600">
                  Travel requests need trip details — use the{" "}
                  <Link
                    to="/travel"
                    className="font-medium text-indigo-600 hover:text-indigo-800"
                  >
                    Travel page
                  </Link>
                  .
                </p>
              )}
            </div>
          )}
        </div>
      </Card>

      <Card className="p-5">
        <h2 className="text-sm font-semibold text-slate-900">Details</h2>
        <div className="mt-4 space-y-4">
          <Field label="Type">
            <Select
              value={form.type}
              onChange={(e) => set("type", e.target.value as RequestType)}
            >
              {TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Title">
            <Input
              value={form.title}
              onChange={(e) => set("title", e.target.value)}
              placeholder="What is this request for?"
              required
            />
          </Field>
          <Field label="Description">
            <Textarea
              rows={4}
              value={form.description}
              onChange={(e) => set("description", e.target.value)}
              placeholder="Details, justification, links..."
              required
            />
          </Field>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Amount">
              <Input
                type="number"
                min="0"
                step="0.01"
                value={form.amount}
                onChange={(e) => set("amount", e.target.value)}
                placeholder="0.00"
                required
              />
            </Field>
            <Field label="Currency">
              <Select
                value={form.currency}
                onChange={(e) => set("currency", e.target.value)}
              >
                {CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Department">
              <Input
                value={form.department}
                onChange={(e) => set("department", e.target.value)}
              />
            </Field>
            <Field label="Project ID" hint="Optional project code for cost rollups">
              <Input
                value={form.projectId}
                onChange={(e) => set("projectId", e.target.value)}
                placeholder="e.g. PRJ-204"
              />
            </Field>
          </div>

          {submitError && <ErrorBanner message={submitError} />}

          {form.type === "TRAVEL" ? (
            <p className="rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-indigo-700">
              Travel requests need trip details — use the{" "}
              <Link to="/travel" className="font-medium underline underline-offset-2">
                Travel page
              </Link>{" "}
              to submit this request.
            </p>
          ) : (
            <Button onClick={() => void submit()} disabled={submitting}>
              {submitting ? "Submitting..." : "Submit for approval"}
            </Button>
          )}
        </div>
      </Card>
    </div>
  );
}