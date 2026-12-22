import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  createRequest,
  errorMessage,
  formatDate,
  formatMoney,
  intake,
  listProjects,
  listTemplates,
} from "../lib/api";
import type { ProjectOption } from "../lib/api";
import type {
  ApprovalTemplate,
  DuplicateRequestWarning,
  FormField,
  IntakeResult,
  RequestType,
} from "../lib/types";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../components/Toast";
import { Button, Card, ErrorBanner, Field, Input, Select, Textarea } from "../components/ui";

const TYPES: RequestType[] = ["MATERIAL", "SERVICE", "TRAVEL", "MISC"];
const CURRENCIES = ["USD", "INR", "EUR", "GBP", "JPY", "SGD", "AED", "AUD", "CAD"];

function templateBounds(t: ApprovalTemplate): { min: number | null; max: number | null } {
  return {
    min: t.minAmountInr === null ? null : Number(t.minAmountInr),
    max: t.maxAmountInr === null ? null : Number(t.maxAmountInr),
  };
}

function pickMatchedTemplate(
  templates: ApprovalTemplate[],
  type: RequestType,
  amount: number
): ApprovalTemplate | null {
  const matches = templates.filter((t) => {
    if (!t.isActive || t.requestType !== type) return false;
    const { min, max } = templateBounds(t);
    if (min !== null && amount < min) return false;
    if (max !== null && amount > max) return false;
    return true;
  });
  if (matches.length === 0) return null;
  const sorted = [...matches].sort((a, b) => {
    const boundsA = templateBounds(a);
    const boundsB = templateBounds(b);
    const countA = (boundsA.min !== null ? 1 : 0) + (boundsA.max !== null ? 1 : 0);
    const countB = (boundsB.min !== null ? 1 : 0) + (boundsB.max !== null ? 1 : 0);
    const byBounds = countB - countA;
    if (byBounds !== 0) return byBounds;
    const widthA = (boundsA.max ?? Number.POSITIVE_INFINITY) - (boundsA.min ?? 0);
    const widthB = (boundsB.max ?? Number.POSITIVE_INFINITY) - (boundsB.min ?? 0);
    return widthA - widthB;
  });
  return sorted[0] ?? null;
}

interface FormState {
  type: RequestType;
  title: string;
  description: string;
  amount: string;
  currency: string;
  quantity: string;
  deadline: string;
  department: string;
  projectId: string;
}

function SparklesIcon() {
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
        d="M8 3.25 9.15 6.6 12.5 7.75 9.15 8.9 8 12.25 6.85 8.9 3.5 7.75 6.85 6.6 8 3.25Z"
      />
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M14.25 11.75 14.85 13.4 16.5 14 14.85 14.6 14.25 16.25 13.65 14.6 12 14l1.65-.6.6-1.65Z"
      />
    </svg>
  );
}

function InfoIcon() {
  return (
    <svg
      className="mt-0.5 h-4 w-4 shrink-0"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
    >
      <circle cx="10" cy="10" r="7.25" />
      <path strokeLinecap="round" d="M10 9v4M10 6.75h.01" />
    </svg>
  );
}

export default function NewRequest() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();
  const [prompt, setPrompt] = useState("");
  const [analyzing, setAnalyzing] = useState(false);
  const [result, setResult] = useState<IntakeResult | null>(null);
  const [intakeError, setIntakeError] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>({
    type: "MATERIAL",
    title: "",
    description: "",
    amount: "",
    currency: "INR",
    quantity: "",
    deadline: "",
    department: user?.department ?? "",
    projectId: "",
  });
  const [saving, setSaving] = useState<"submit" | "draft" | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [projects, setProjects] = useState<ProjectOption[]>([]);
  const [dupWarning, setDupWarning] = useState<{
    id: string;
    warnings: DuplicateRequestWarning[];
  } | null>(null);
  const [templates, setTemplates] = useState<ApprovalTemplate[]>([]);
  const [fieldResponses, setFieldResponses] = useState<Record<string, string>>({});
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    let active = true;
    listProjects()
      .then((res) => {
        if (active) setProjects(res.projects);
      })
      .catch(() => {
        if (active) setProjects([]);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    listTemplates()
      .then((res) => {
        if (active) setTemplates(res.templates);
      })
      .catch(() => {
        if (active) setTemplates([]);
      });
    return () => {
      active = false;
    };
  }, []);

  const matchedTemplate = useMemo(() => {
    if (form.amount.trim() === "") return null;
    const amount = Number(form.amount);
    if (!Number.isFinite(amount) || amount <= 0) return null;
    return pickMatchedTemplate(templates, form.type, amount);
  }, [templates, form.type, form.amount]);

  const matchedFields = matchedTemplate?.formFields ?? [];

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  function setFieldResponse(key: string, value: string) {
    setFieldResponses((prev) => ({ ...prev, [key]: value }));
    setFieldErrors((prev) => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }

  function validateFieldResponses(fields: FormField[]): Record<string, string> {
    const errors: Record<string, string> = {};
    for (const field of fields) {
      const raw = (fieldResponses[field.key] ?? "").trim();
      if (field.required && raw === "") {
        errors[field.key] = `${field.label} is required.`;
        continue;
      }
      if (raw === "") continue;
      if (field.type === "number" && !Number.isFinite(Number(raw))) {
        errors[field.key] = `${field.label} must be a number.`;
      } else if (field.type === "select" && !(field.options ?? []).includes(raw)) {
        errors[field.key] = `${field.label} must be one of: ${(field.options ?? []).join(", ")}.`;
      }
    }
    return errors;
  }

  function applyResult(r: IntakeResult) {
    setResult(r);
    setForm((f) => ({
      ...f,
      type: r.type,
      title: r.title || f.title,
      description: r.description || f.description,
      department: r.department && r.department !== "General" ? r.department : f.department,
      amount: r.amount !== null ? String(r.amount) : f.amount,
      currency: r.currency ?? f.currency,
      quantity: r.quantity !== null ? String(r.quantity) : f.quantity,
      deadline:
        r.deadline !== null && /^\d{4}-\d{2}-\d{2}$/.test(r.deadline) ? r.deadline : f.deadline,
    }));
  }

  useEffect(() => {
    const prefill = (location.state as { prefill?: IntakeResult } | null)?.prefill;
    if (prefill) {
      setPrompt(prefill.description);
      applyResult(prefill);
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [location.state, location.pathname, navigate]);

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
      applyResult(r);
    } catch (e) {
      setIntakeError(errorMessage(e));
    } finally {
      setAnalyzing(false);
    }
  }

  function validate(): string | null {
    if (
      form.title.trim().length === 0 ||
      form.description.trim().length === 0 ||
      form.amount.trim().length === 0
    ) {
      return "Title, description and amount are required.";
    }
    const amount = Number(form.amount);
    if (!Number.isFinite(amount) || amount < 0) {
      return "Amount must be a number greater than or equal to 0.";
    }
    if (form.quantity.trim().length > 0) {
      const quantity = Number(form.quantity);
      if (!Number.isInteger(quantity) || quantity < 1) {
        return "Quantity must be a positive whole number.";
      }
    }
    return null;
  }

  function buildPayload() {
    const responses: Record<string, string | number> = {};
    for (const field of matchedFields) {
      const raw = (fieldResponses[field.key] ?? "").trim();
      if (raw === "") continue;
      responses[field.key] = field.type === "number" ? Number(raw) : raw;
    }
    return {
      type: form.type,
      title: form.title.trim(),
      description: form.description.trim(),
      amount: Number(form.amount),
      currency: form.currency,
      department: form.department.trim(),
      projectId: form.projectId.trim() || undefined,
      quantity: form.quantity.trim().length > 0 ? Number(form.quantity) : null,
      deadline: form.deadline.trim().length > 0 ? form.deadline : null,
      ...(matchedFields.length > 0 ? { formResponses: responses } : {}),
    };
  }

  async function submit() {
    setSubmitError(null);
    const validationError = validate();
    if (validationError) {
      setSubmitError(validationError);
      return;
    }
    const responseErrors = validateFieldResponses(matchedFields);
    if (Object.keys(responseErrors).length > 0) {
      setFieldErrors(responseErrors);
      setSubmitError("Please complete the template questions marked in red.");
      return;
    }
    setSaving("submit");
    try {
      const res = await createRequest(buildPayload());
      toast.success("Request submitted");
      if (res.duplicateWarnings && res.duplicateWarnings.length > 0) {
        setDupWarning({ id: res.request.id, warnings: res.duplicateWarnings });
      } else {
        navigate(`/requests/${res.request.id}`);
      }
    } catch (e) {
      const message = errorMessage(e);
      setSubmitError(message);
      toast.error(message);
    } finally {
      setSaving(null);
    }
  }

  async function saveDraft() {
    setSubmitError(null);
    const validationError = validate();
    if (validationError) {
      setSubmitError(validationError);
      return;
    }
    setSaving("draft");
    try {
      await createRequest({ ...buildPayload(), status: "DRAFT" });
      toast.success("Draft saved");
      navigate("/requests");
    } catch (e) {
      const message = errorMessage(e);
      setSubmitError(message);
      toast.error(message);
    } finally {
      setSaving(null);
    }
  }

  const confidencePct = result ? Math.round(result.confidence * 100) : 0;

  return (
    <div className="space-y-6">
      <div className="mb-8 flex items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-control bg-accent-soft text-accent-strong">
          <SparklesIcon />
        </div>
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.02em] text-ink">New Request</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Describe it in plain language — AI fills in the form for you
          </p>
        </div>
      </div>

      <Card className="p-4 sm:p-6">
        <h2 className="mb-5 text-[15px] font-semibold text-ink">AI Intake</h2>
        <div className="space-y-6">
          <Textarea
            rows={4}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Describe what you need in plain language, e.g. 'Engineering team needs 5 laptops around ₹1,00,000 each before Dec 20'"
          />
          <div className="flex items-center gap-3">
            <Button onClick={() => void runIntake()} disabled={analyzing}>
              {analyzing ? "Analyzing..." : "Analyze with AI"}
            </Button>
          </div>
          {intakeError && <ErrorBanner message={intakeError} />}
          {result && (
            <div className="rounded-control border border-border bg-surface-sunken p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium text-ink">
                  Confidence:{" "}
                  <span className="font-semibold tabular-nums text-accent-strong">
                    {confidencePct}%
                  </span>
                </p>
                <p className="text-xs font-medium text-accent-strong">
                  Form pre-filled — review and submit
                </p>
              </div>
              <div className="mt-2.5 h-1.5 overflow-hidden rounded-pill bg-border">
                <div
                  className="h-full rounded-pill bg-accent transition-all duration-300"
                  style={{ width: `${confidencePct}%` }}
                />
              </div>
              {result.matched.length > 0 && (
                <div className="mt-4 flex flex-wrap gap-3">
                  {result.matched.map((m) => (
                    <span
                      key={m}
                      className="rounded-pill bg-accent-soft px-2.5 py-1 text-xs font-medium text-accent-strong"
                    >
                      {m}
                    </span>
                  ))}
                </div>
              )}
              <dl className="mt-4 grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 sm:grid-cols-5">
                <div>
                  <dt className="text-xs uppercase tracking-wide text-ink-faint">Type</dt>
                  <dd className="mt-1 text-sm font-medium text-ink">{result.type}</dd>
                </div>
                <div>
                  <dt className="text-xs uppercase tracking-wide text-ink-faint">Amount</dt>
                  <dd className="mt-1 text-sm font-medium tabular-nums text-ink">
                    {result.amount !== null
                      ? `${result.amount} ${result.currency ?? ""}`.trim()
                      : "—"}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs uppercase tracking-wide text-ink-faint">
                    Department
                  </dt>
                  <dd className="mt-1 text-sm font-medium text-ink">
                    {result.department || "—"}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs uppercase tracking-wide text-ink-faint">Quantity</dt>
                  <dd className="mt-1 text-sm font-medium text-ink">
                    {result.quantity ?? "—"}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs uppercase tracking-wide text-ink-faint">Deadline</dt>
                  <dd className="mt-1 text-sm font-medium text-ink">
                    {result.deadline ?? "—"}
                  </dd>
                </div>
              </dl>
              {result.type === "TRAVEL" && (
                <div className="mt-4 flex items-start gap-2.5 rounded-control border border-info/15 bg-info-soft px-4 py-3 text-sm text-info-strong">
                  <InfoIcon />
                  <span>
                    Travel requests need trip details — use the{" "}
                    <Link
                      to="/travel"
                      className="font-medium underline underline-offset-2 hover:text-info-strong/80"
                    >
                      Travel page
                    </Link>
                    .
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      </Card>

      <Card className="p-4 sm:p-6">
        <h2 className="mb-5 text-[15px] font-semibold text-ink">Details</h2>
        <div className="space-y-6">
          <div className="space-y-5">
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
          </div>
          <div className="grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2">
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
            <Field label="Quantity">
              <Input
                type="number"
                min="1"
                step="1"
                value={form.quantity}
                onChange={(e) => set("quantity", e.target.value)}
                placeholder="e.g. 5"
              />
            </Field>
            <Field label="Deadline">
              <Input
                type="date"
                value={form.deadline}
                onChange={(e) => set("deadline", e.target.value)}
              />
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
                list="project-options"
              />
              <datalist id="project-options">
                {projects.map((p) => (
                  <option key={p.projectId} value={p.projectId}>
                    {p.name}
                  </option>
                ))}
              </datalist>
            </Field>
          </div>

          {matchedFields.length > 0 && (
            <div className="space-y-5 border-t border-border pt-6">
              <div>
                <h3 className="text-[15px] font-semibold text-ink">
                  Additional details
                </h3>
                <p className="mt-1 text-sm text-ink-muted">
                  Questions from the "{matchedTemplate?.name}" approval template.
                </p>
              </div>
              <div className="grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2">
                {matchedFields.map((field) => (
                  <div
                    key={field.key}
                    className={field.type === "text" ? "sm:col-span-2" : ""}
                  >
                    <span className="mb-2 block text-[13px] font-medium text-ink-muted">
                      {field.label}
                      {field.required && <span className="text-danger"> *</span>}
                    </span>
                    {field.type === "select" ? (
                      <Select
                        value={fieldResponses[field.key] ?? ""}
                        onChange={(e) => setFieldResponse(field.key, e.target.value)}
                      >
                        <option value="">Select...</option>
                        {(field.options ?? []).map((option) => (
                          <option key={option} value={option}>
                            {option}
                          </option>
                        ))}
                      </Select>
                    ) : (
                      <Input
                        type={
                          field.type === "number"
                            ? "number"
                            : field.type === "date"
                              ? "date"
                              : "text"
                        }
                        value={fieldResponses[field.key] ?? ""}
                        onChange={(e) => setFieldResponse(field.key, e.target.value)}
                        placeholder={field.type === "number" ? "0" : undefined}
                      />
                    )}
                    {fieldErrors[field.key] && (
                      <span className="mt-2 block text-xs text-danger">
                        {fieldErrors[field.key]}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {submitError && <ErrorBanner message={submitError} />}

          {dupWarning && (
            <div className="rounded-control border border-warning/20 bg-warning-soft p-4">
              <div className="flex items-start justify-between gap-3">
                <p className="text-sm font-medium text-warning-strong">
                  Possible duplicate request detected
                </p>
                <button
                  type="button"
                  onClick={() => setDupWarning(null)}
                  aria-label="Dismiss duplicate warning"
                  className="shrink-0 rounded-control p-1 text-warning-strong transition-colors hover:bg-warning/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-warning"
                >
                  <svg
                    className="h-4 w-4"
                    viewBox="0 0 20 20"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={1.8}
                  >
                    <path strokeLinecap="round" d="m5.5 5.5 9 9m0-9-9 9" />
                  </svg>
                </button>
              </div>
              <ul className="mt-2 space-y-1.5">
                {dupWarning.warnings.map((w) => (
                  <li key={w.id} className="text-sm text-warning-strong">
                    "{w.title}" — {formatMoney(w.amount, w.currency)} by{" "}
                    {w.createdByName}, {formatDate(w.createdAt)}
                  </li>
                ))}
              </ul>
              <Link
                to={`/requests/${dupWarning.id}`}
                className="mt-3 inline-block text-sm font-medium text-warning-strong underline underline-offset-2 hover:text-warning-strong/80"
              >
                View submitted request
              </Link>
            </div>
          )}

          {form.type === "TRAVEL" ? (
            <div className="flex items-start gap-2.5 rounded-control border border-info/15 bg-info-soft px-4 py-3 text-sm text-info-strong">
              <InfoIcon />
              <span>
                Travel requests need trip details — use the{" "}
                <Link
                  to="/travel"
                  className="font-medium underline underline-offset-2 hover:text-info-strong/80"
                >
                  Travel page
                </Link>{" "}
                to submit this request.
              </span>
            </div>
          ) : (
            <div className="mt-8 flex flex-col-reverse gap-3 border-t border-border pt-5 sm:flex-row sm:justify-end">
              <Button
                variant="secondary"
                className="w-full sm:w-auto"
                onClick={() => void saveDraft()}
                disabled={saving !== null}
              >
                {saving === "draft" ? "Saving draft..." : "Save as draft"}
              </Button>
              <Button
                className="w-full sm:w-auto"
                onClick={() => void submit()}
                disabled={saving !== null}
              >
                {saving === "submit" ? "Submitting..." : "Submit for approval"}
              </Button>
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}