import { useCallback, useEffect, useState } from "react";
import {
  createPolicy,
  createProject,
  createTemplate,
  deletePolicy,
  deleteProject,
  errorMessage,
  formatMoney,
  formatDate,
  formatDateTime,
  listAdminProjects,
  listPolicies,
  listRates,
  listTemplates,
  listUsers,
  setTemplateActive,
  setUserRole,
  syncRates,
  updateProject,
  updateRate,
  updateTemplate,
} from "../lib/api";
import type {
  AdminUser,
  ApprovalTemplate,
  BudgetPolicy,
  FormField,
  FormFieldType,
  ProjectBudget,
  RateEntry,
  RequestType,
  Role,
} from "../lib/types";
import { templateOverlapWarnings } from "../lib/template-overlaps";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../components/Toast";
import { PolicyHistoryModal } from "../components/PolicyHistoryModal";
import type { PolicyHistoryTarget } from "../components/PolicyHistoryModal";
import {
  Button,
  Card,
  EmptyState,
  ErrorBanner,
  Field,
  Input,
  PageSpinner,
  Select,
  TypeBadge,
} from "../components/ui";

type TabId = "users" | "templates" | "policies" | "projects" | "rates";

const TABS: { id: TabId; label: string }[] = [
  { id: "users", label: "Users" },
  { id: "templates", label: "Approval templates" },
  { id: "policies", label: "Budget policies" },
  { id: "projects", label: "Projects" },
  { id: "rates", label: "Exchange rates" },
];

function amountRangeLabel(t: ApprovalTemplate): string {
  const min = t.minAmountInr;
  const max = t.maxAmountInr;
  if (min !== null && max !== null) {
    return `${formatMoney(min, "INR")} – ${formatMoney(max, "INR")}`;
  }
  if (min !== null) return `≥ ${formatMoney(min, "INR")}`;
  if (max !== null) return `≤ ${formatMoney(max, "INR")}`;
  return "Any amount";
}

function relativeTime(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  const diffMs = Date.now() - d.getTime();
  const diffMin = Math.round(diffMs / 60_000);
  if (diffMin < 1) return "just now";
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHours = Math.round(diffMin / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.round(diffHours / 24);
  if (diffDays < 7) return `${diffDays}d ago`;
  return formatDate(value);
}

const MAX_FORM_FIELDS = 12;
const FIELD_KEY_PATTERN = /^[a-z][a-z0-9_]{0,39}$/;

interface FieldDraft {
  key: string;
  label: string;
  type: FormFieldType;
  required: boolean;
  options: string;
}

function emptyFieldDraft(): FieldDraft {
  return { key: "", label: "", type: "text", required: false, options: "" };
}

function fieldDraftsFromTemplate(fields: FormField[] | null | undefined): FieldDraft[] {
  return (fields ?? []).map((f) => ({
    key: f.key,
    label: f.label,
    type: f.type,
    required: f.required,
    options: (f.options ?? []).join(", "),
  }));
}

function parseFieldOptions(raw: string): string[] {
  return raw
    .split(",")
    .map((option) => option.trim())
    .filter((option) => option.length > 0);
}

function validateFieldDrafts(fields: FieldDraft[]): (string | null)[] {
  if (fields.length > MAX_FORM_FIELDS) {
    return fields.map(() => `A template can define at most ${MAX_FORM_FIELDS} form fields.`);
  }
  const seenKeys = new Set<string>();
  return fields.map((field) => {
    const key = field.key.trim();
    if (!FIELD_KEY_PATTERN.test(key)) {
      return "Key must start with a lowercase letter and use only lowercase letters, digits and underscores (max 40 characters).";
    }
    if (seenKeys.has(key)) return `Duplicate key "${key}".`;
    seenKeys.add(key);
    const label = field.label.trim();
    if (label.length === 0 || label.length > 80) {
      return "Label is required and must be at most 80 characters.";
    }
    if (field.type === "select") {
      const options = parseFieldOptions(field.options);
      if (options.length === 0) return "Select fields need at least one option.";
      if (options.length > 20) return "A field can have at most 20 options.";
      if (options.some((option) => option.length > 60)) {
        return "Each option must be at most 60 characters.";
      }
    }
    return null;
  });
}

function buildFieldPayload(fields: FieldDraft[]): FormField[] {
  return fields.map((field) => {
    const payload: FormField = {
      key: field.key.trim(),
      label: field.label.trim(),
      type: field.type,
      required: field.required,
    };
    if (field.type === "select") {
      payload.options = parseFieldOptions(field.options);
    }
    return payload;
  });
}

function FormFieldsEditor({
  fields,
  errors,
  onFieldChange,
  onAdd,
  onRemove,
}: {
  fields: FieldDraft[];
  errors: (string | null)[];
  onFieldChange: (index: number, patch: Partial<FieldDraft>) => void;
  onAdd: () => void;
  onRemove: (index: number) => void;
}) {
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="block text-[13px] font-medium text-ink-muted">
            Form fields
          </span>
          <span className="mt-1 block text-xs text-ink-faint">
            Extra questions requesters must answer. Up to {MAX_FORM_FIELDS} fields.
          </span>
        </div>
        <Button
          type="button"
          variant="secondary"
          className="px-3 py-2.5 sm:py-1.5"
          disabled={fields.length >= MAX_FORM_FIELDS}
          onClick={onAdd}
        >
          Add field
        </Button>
      </div>
      {fields.length === 0 ? (
        <p className="mt-3 text-sm text-ink-faint">
          No form fields — requesters will not see extra questions.
        </p>
      ) : (
        <div className="mt-3 space-y-3">
          {fields.map((field, index) => (
            <div
              key={index}
              className="rounded-control border border-border bg-surface-sunken/40 p-4"
            >
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <span className="mb-1.5 block text-xs font-medium text-ink-muted">
                    Key
                  </span>
                  <Input
                    className="py-2.5 sm:py-1.5"
                    value={field.key}
                    placeholder="asset_tag"
                    onChange={(e) =>
                      onFieldChange(index, { key: e.target.value.toLowerCase() })
                    }
                  />
                </div>
                <div>
                  <span className="mb-1.5 block text-xs font-medium text-ink-muted">
                    Label
                  </span>
                  <Input
                    className="py-2.5 sm:py-1.5"
                    value={field.label}
                    placeholder="Asset tag"
                    onChange={(e) => onFieldChange(index, { label: e.target.value })}
                  />
                </div>
                <div>
                  <span className="mb-1.5 block text-xs font-medium text-ink-muted">
                    Type
                  </span>
                  <Select
                    className="py-2.5 sm:py-1.5"
                    value={field.type}
                    onChange={(e) =>
                      onFieldChange(index, { type: e.target.value as FormFieldType })
                    }
                  >
                    <option value="text">Text</option>
                    <option value="number">Number</option>
                    <option value="select">Select</option>
                    <option value="date">Date</option>
                  </Select>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-end gap-x-4 gap-y-3">
                <label className="flex items-center gap-2 pb-2.5 text-sm text-ink sm:pb-2">
                  <input
                    type="checkbox"
                    checked={field.required}
                    onChange={(e) =>
                      onFieldChange(index, { required: e.target.checked })
                    }
                    className="h-4 w-4 shrink-0 rounded-sm accent-accent"
                  />
                  Required
                </label>
                {field.type === "select" && (
                  <div className="min-w-[220px] flex-1">
                    <span className="mb-1.5 block text-xs font-medium text-ink-muted">
                      Options (comma separated)
                    </span>
                    <Input
                      className="py-2.5 sm:py-1.5"
                      value={field.options}
                      placeholder="Courier, Pickup"
                      onChange={(e) => onFieldChange(index, { options: e.target.value })}
                    />
                  </div>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  className="px-3 py-2.5 text-danger hover:bg-danger-soft sm:py-1.5"
                  onClick={() => onRemove(index)}
                >
                  Remove
                </Button>
              </div>
              {errors[index] && (
                <p className="mt-2 text-xs text-danger">{errors[index]}</p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function AdminIcon() {
  return (
    <svg
      className="h-5 w-5"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
    >
      <path strokeLinecap="round" d="M3 6.25h8.5M15.5 6.25H17M3 13.75h1.5M8.5 13.75H17" />
      <circle cx="13.5" cy="6.25" r="2" />
      <circle cx="6.5" cy="13.75" r="2" />
    </svg>
  );
}

export default function Admin() {
  const { user } = useAuth();
  const toast = useToast();
  const [tab, setTab] = useState<TabId>("users");
  const [historyTarget, setHistoryTarget] = useState<PolicyHistoryTarget | null>(
    null
  );

  const [users, setUsers] = useState<AdminUser[]>([]);
  const [usersError, setUsersError] = useState<string | null>(null);
  const [templates, setTemplates] = useState<ApprovalTemplate[]>([]);
  const [templatesError, setTemplatesError] = useState<string | null>(null);
  const [templateWarnings, setTemplateWarnings] = useState<string[]>([]);
  const [templateWarningsDismissed, setTemplateWarningsDismissed] = useState(false);
  const [policies, setPolicies] = useState<BudgetPolicy[]>([]);
  const [policiesError, setPoliciesError] = useState<string | null>(null);
  const [projects, setProjects] = useState<ProjectBudget[]>([]);
  const [projectsError, setProjectsError] = useState<string | null>(null);
  const [rates, setRates] = useState<RateEntry[]>([]);
  const [ratesError, setRatesError] = useState<string | null>(null);
  const [rateEdits, setRateEdits] = useState<Record<string, string>>({});
  const [rateBusy, setRateBusy] = useState<string | null>(null);
  const [syncingRates, setSyncingRates] = useState(false);
  const [syncNote, setSyncNote] = useState<{
    kind: "success" | "error";
    message: string;
  } | null>(null);
  const [initialLoading, setInitialLoading] = useState(true);

  const [tplName, setTplName] = useState("");
  const [tplType, setTplType] = useState<RequestType>("MATERIAL");
  const [tplApprovers, setTplApprovers] = useState<string[]>([]);
  const [tplMin, setTplMin] = useState("");
  const [tplMax, setTplMax] = useState("");
  const [tplError, setTplError] = useState<string | null>(null);
  const [tplSaving, setTplSaving] = useState(false);
  const [tplFields, setTplFields] = useState<FieldDraft[]>([]);
  const [tplFieldErrors, setTplFieldErrors] = useState<(string | null)[]>([]);
  const [fieldsTemplateId, setFieldsTemplateId] = useState<string | null>(null);
  const [fieldsDraft, setFieldsDraft] = useState<FieldDraft[]>([]);
  const [fieldsDraftErrors, setFieldsDraftErrors] = useState<(string | null)[]>([]);
  const [fieldsSaveError, setFieldsSaveError] = useState<string | null>(null);
  const [fieldsSaving, setFieldsSaving] = useState(false);

  const [polDepartment, setPolDepartment] = useState("");
  const [polCategory, setPolCategory] = useState("");
  const [polLimit, setPolLimit] = useState("");
  const [polError, setPolError] = useState<string | null>(null);
  const [polSaving, setPolSaving] = useState(false);

  const [projId, setProjId] = useState("");
  const [projName, setProjName] = useState("");
  const [projLimit, setProjLimit] = useState("");
  const [projError, setProjError] = useState<string | null>(null);
  const [projSaving, setProjSaving] = useState(false);
  const [editingProject, setEditingProject] = useState<string | null>(null);
  const [editProjName, setEditProjName] = useState("");
  const [editProjLimit, setEditProjLimit] = useState("");

  const loadUsers = useCallback(async () => {
    try {
      const res = await listUsers();
      setUsers(res.users);
      setUsersError(null);
    } catch (e) {
      setUsersError(errorMessage(e));
    }
  }, []);

  const loadTemplates = useCallback(async () => {
    try {
      const res = await listTemplates();
      setTemplates(res.templates);
      setTemplatesError(null);
      setTemplateWarnings(
        templateOverlapWarnings(
          res.templates.map((t) => ({
            id: t.id,
            name: t.name,
            type: t.requestType,
            minAmountInr: t.minAmountInr,
            maxAmountInr: t.maxAmountInr,
            isActive: t.isActive,
          }))
        )
      );
      setTemplateWarningsDismissed(false);
    } catch (e) {
      setTemplatesError(errorMessage(e));
    }
  }, []);

  const loadPolicies = useCallback(async () => {
    try {
      const res = await listPolicies();
      setPolicies(res.policies);
      setPoliciesError(null);
    } catch (e) {
      setPoliciesError(errorMessage(e));
    }
  }, []);

  const loadProjects = useCallback(async () => {
    try {
      const res = await listAdminProjects();
      setProjects(res.projects);
      setProjectsError(null);
    } catch (e) {
      setProjectsError(errorMessage(e));
    }
  }, []);

  const loadRates = useCallback(async () => {
    try {
      const res = await listRates();
      setRates(res.rates);
      setRatesError(null);
      setRateEdits(
        Object.fromEntries(res.rates.map((r) => [r.currency, String(r.rateToInr)]))
      );
    } catch (e) {
      setRatesError(errorMessage(e));
    }
  }, []);

  useEffect(() => {
    void (async () => {
      await Promise.all([
        loadUsers(),
        loadTemplates(),
        loadPolicies(),
        loadProjects(),
        loadRates(),
      ]);
      setInitialLoading(false);
    })();
  }, [loadUsers, loadTemplates, loadPolicies, loadProjects, loadRates]);

  async function changeRole(u: AdminUser, role: string) {
    setUsersError(null);
    try {
      await setUserRole(u.id, role as Role);
      await loadUsers();
    } catch (e) {
      setUsersError(errorMessage(e));
    }
  }

  async function toggleTemplate(t: ApprovalTemplate) {
    setTemplatesError(null);
    try {
      await setTemplateActive(t.id, !t.isActive);
      await loadTemplates();
    } catch (e) {
      setTemplatesError(errorMessage(e));
    }
  }

  async function submitTemplate() {
    setTplError(null);
    if (!tplName.trim()) {
      setTplError("Template name is required.");
      return;
    }
    if (tplApprovers.length === 0) {
      setTplError("Select at least one approver.");
      return;
    }
    const min = tplMin.trim() === "" ? null : Number(tplMin);
    const max = tplMax.trim() === "" ? null : Number(tplMax);
    if (min !== null && (!Number.isFinite(min) || min < 0)) {
      setTplError("Min amount must be a number greater than or equal to 0.");
      return;
    }
    if (max !== null && (!Number.isFinite(max) || max < 0)) {
      setTplError("Max amount must be a number greater than or equal to 0.");
      return;
    }
    if (min !== null && max !== null && min > max) {
      setTplError("Min amount must be less than or equal to max amount.");
      return;
    }
    const fieldErrors = validateFieldDrafts(tplFields);
    if (fieldErrors.some((error) => error !== null)) {
      setTplFieldErrors(fieldErrors);
      setTplError("Fix the form field errors before creating the template.");
      return;
    }
    setTplSaving(true);
    try {
      const res = (await createTemplate(
        tplName.trim(),
        tplType,
        tplApprovers,
        min,
        max,
        buildFieldPayload(tplFields)
      )) as { template: ApprovalTemplate; warnings?: string[] };
      setTplName("");
      setTplApprovers([]);
      setTplMin("");
      setTplMax("");
      setTplFields([]);
      setTplFieldErrors([]);
      await loadTemplates();
      if (Array.isArray(res.warnings)) {
        setTemplateWarnings(res.warnings);
        setTemplateWarningsDismissed(false);
      }
      toast.success("Template created");
    } catch (e) {
      setTplError(errorMessage(e));
    } finally {
      setTplSaving(false);
    }
  }

  function changeTplField(index: number, patch: Partial<FieldDraft>) {
    setTplFields((prev) => prev.map((f, i) => (i === index ? { ...f, ...patch } : f)));
    setTplFieldErrors((prev) => prev.map((e, i) => (i === index ? null : e)));
  }

  function addTplField() {
    setTplFields((prev) =>
      prev.length >= MAX_FORM_FIELDS ? prev : [...prev, emptyFieldDraft()]
    );
  }

  function removeTplField(index: number) {
    setTplFields((prev) => prev.filter((_, i) => i !== index));
    setTplFieldErrors([]);
  }

  function startEditFields(t: ApprovalTemplate) {
    setFieldsTemplateId(t.id);
    setFieldsDraft(fieldDraftsFromTemplate(t.formFields));
    setFieldsDraftErrors([]);
    setFieldsSaveError(null);
  }

  function cancelEditFields() {
    setFieldsTemplateId(null);
    setFieldsDraft([]);
    setFieldsDraftErrors([]);
    setFieldsSaveError(null);
  }

  function changeFieldsDraft(index: number, patch: Partial<FieldDraft>) {
    setFieldsDraft((prev) => prev.map((f, i) => (i === index ? { ...f, ...patch } : f)));
    setFieldsDraftErrors((prev) => prev.map((e, i) => (i === index ? null : e)));
  }

  function addFieldsDraft() {
    setFieldsDraft((prev) =>
      prev.length >= MAX_FORM_FIELDS ? prev : [...prev, emptyFieldDraft()]
    );
  }

  function removeFieldsDraft(index: number) {
    setFieldsDraft((prev) => prev.filter((_, i) => i !== index));
    setFieldsDraftErrors([]);
  }

  async function saveEditFields() {
    if (!fieldsTemplateId) return;
    const errors = validateFieldDrafts(fieldsDraft);
    if (errors.some((error) => error !== null)) {
      setFieldsDraftErrors(errors);
      setFieldsSaveError("Fix the form field errors before saving.");
      return;
    }
    setFieldsSaveError(null);
    setFieldsSaving(true);
    try {
      await updateTemplate(fieldsTemplateId, {
        formFields: buildFieldPayload(fieldsDraft),
      });
      await loadTemplates();
      cancelEditFields();
      toast.success("Form fields updated");
    } catch (e) {
      setFieldsSaveError(errorMessage(e));
    } finally {
      setFieldsSaving(false);
    }
  }

  async function submitPolicy() {
    setPolError(null);
    if (!polDepartment.trim()) {
      setPolError("Department is required.");
      return;
    }
    const limit = Number(polLimit);
    if (!polLimit.trim() || Number.isNaN(limit) || limit <= 0) {
      setPolError("Monthly limit must be a positive number.");
      return;
    }
    setPolSaving(true);
    try {
      const category = polCategory === "" ? null : (polCategory as RequestType);
      await createPolicy(polDepartment.trim(), category, limit);
      setPolDepartment("");
      setPolCategory("");
      setPolLimit("");
      await loadPolicies();
    } catch (e) {
      setPolError(errorMessage(e));
    } finally {
      setPolSaving(false);
    }
  }

  async function removePolicy(p: BudgetPolicy) {
    if (!window.confirm(`Delete the budget policy for ${p.department}?`)) return;
    setPoliciesError(null);
    try {
      await deletePolicy(p.id);
      await loadPolicies();
      toast.success("Policy deleted");
    } catch (e) {
      setPoliciesError(errorMessage(e));
    }
  }

  async function submitProject() {
    setProjError(null);
    if (!projId.trim() || projId.trim().length < 2 || projId.trim().length > 60) {
      setProjError("Project ID is required (2-60 characters).");
      return;
    }
    if (!projName.trim()) {
      setProjError("Project name is required.");
      return;
    }
    const limit = Number(projLimit);
    if (!projLimit.trim() || Number.isNaN(limit) || limit <= 0) {
      setProjError("Monthly limit must be a positive number.");
      return;
    }
    setProjSaving(true);
    try {
      await createProject(projId.trim(), projName.trim(), limit);
      setProjId("");
      setProjName("");
      setProjLimit("");
      await loadProjects();
      toast.success("Project created");
    } catch (e) {
      setProjError(errorMessage(e));
    } finally {
      setProjSaving(false);
    }
  }

  function startEditProject(p: ProjectBudget) {
    setEditingProject(p.projectId);
    setEditProjName(p.name);
    setEditProjLimit(String(p.monthlyLimitInr));
    setProjectsError(null);
  }

  function cancelEditProject() {
    setEditingProject(null);
    setProjectsError(null);
  }

  async function saveEditProject(p: ProjectBudget) {
    if (!editProjName.trim()) {
      setProjectsError("Project name is required.");
      return;
    }
    const limit = Number(editProjLimit);
    if (!editProjLimit.trim() || Number.isNaN(limit) || limit <= 0) {
      setProjectsError("Monthly limit must be a positive number.");
      return;
    }
    setProjectsError(null);
    try {
      await updateProject(p.projectId, {
        name: editProjName.trim(),
        monthlyLimitInr: limit,
      });
      setEditingProject(null);
      await loadProjects();
      toast.success("Project updated");
    } catch (e) {
      setProjectsError(errorMessage(e));
    }
  }

  async function removeProject(p: ProjectBudget) {
    if (!window.confirm(`Delete project ${p.name}?`)) return;
    setProjectsError(null);
    try {
      await deleteProject(p.projectId);
      await loadProjects();
      toast.success("Project deleted");
    } catch (e) {
      setProjectsError(errorMessage(e));
    }
  }

  async function saveRate(currency: string) {
    const raw = rateEdits[currency] ?? "";
    const rate = Number(raw);
    if (!raw.trim() || !Number.isFinite(rate) || rate <= 0) {
      setRatesError("Rate must be a positive number.");
      return;
    }
    setRateBusy(currency);
    setRatesError(null);
    try {
      await updateRate(currency, rate);
      await loadRates();
      toast.success(`${currency} rate updated`);
    } catch (e) {
      setRatesError(errorMessage(e));
    } finally {
      setRateBusy(null);
    }
  }

  async function runSyncRates() {
    setSyncingRates(true);
    setRatesError(null);
    try {
      const res = await syncRates();
      if (res.failed) {
        setSyncNote({
          kind: "error",
          message: "Live rate sync failed. Please try again later.",
        });
        toast.error("Live rate sync failed");
      } else {
        const message = `Updated ${res.updated.length} rates, skipped ${res.skipped.length} manual`;
        setSyncNote({ kind: "success", message });
        toast.success(message);
      }
      await loadRates();
    } catch (e) {
      setRatesError(errorMessage(e));
    } finally {
      setSyncingRates(false);
    }
  }

  const approverCandidates = users.filter((u) => u.role === "APPROVER" || u.role === "ADMIN");

  return (
    <div className="space-y-6">
      <div className="mb-8 flex items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-control bg-accent-soft text-accent-strong">
          <AdminIcon />
        </div>
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.02em] text-ink">
            Admin
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            Manage users, approval templates, budget policies, projects and exchange rates
          </p>
        </div>
      </div>

      <div className="overflow-x-auto">
        <div className="inline-flex w-max gap-1.5 rounded-card border border-border bg-surface p-1 shadow-control">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`shrink-0 whitespace-nowrap rounded-control px-4 py-2.5 text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
              tab === t.id
                ? "bg-accent text-white shadow-control"
                : "text-ink-muted hover:bg-surface-sunken hover:text-ink"
            }`}
          >
            {t.label}
          </button>
        ))}
        </div>
      </div>

      {initialLoading ? (
        <PageSpinner />
      ) : tab === "users" ? (
        <div className="space-y-6">
          {usersError && <ErrorBanner message={usersError} />}
          <Card>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-y border-border bg-surface-sunken text-left text-xs font-medium uppercase tracking-wide text-ink-faint">
                    <th className="px-5 py-3 font-medium">Name</th>
                    <th className="px-5 py-3 font-medium">Email</th>
                    <th className="px-5 py-3 font-medium">Department</th>
                    <th className="px-5 py-3 font-medium">Role</th>
                    <th className="px-5 py-3 font-medium">Created</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {users.map((u) => (
                    <tr
                      key={u.id}
                      className="transition-colors hover:bg-surface-sunken/60"
                    >
                      <td className="px-5 py-4 font-medium text-ink">{u.name}</td>
                      <td className="px-5 py-4 text-ink-muted">{u.email}</td>
                      <td className="px-5 py-4 text-ink-muted">
                        {u.department ?? "—"}
                      </td>
                      <td className="px-5 py-4">
                        <Select
                          className="w-36 py-2.5 sm:py-1.5"
                          value={u.role}
                          disabled={user?.id === u.id}
                          onChange={(e) => void changeRole(u, e.target.value)}
                        >
                          <option value="REQUESTER">REQUESTER</option>
                          <option value="APPROVER">APPROVER</option>
                          <option value="ADMIN">ADMIN</option>
                        </Select>
                      </td>
                      <td className="px-5 py-4 text-ink-muted">
                        {formatDate(u.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      ) : tab === "templates" ? (
        <div className="space-y-6">
          {templatesError && <ErrorBanner message={templatesError} />}
          {!templateWarningsDismissed && templateWarnings.length > 0 && (
            <div className="flex items-start gap-3 rounded-control border border-warning/20 bg-warning-soft px-4 py-3 text-sm text-warning-strong">
              <svg
                className="mt-0.5 h-4 w-4 shrink-0"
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
              <div className="min-w-0 flex-1">
                <p className="font-medium">Template overlap warnings</p>
                <ul className="mt-1.5 space-y-1">
                  {templateWarnings.map((warning, i) => (
                    <li key={`${i}:${warning}`}>{warning}</li>
                  ))}
                </ul>
              </div>
              <button
                type="button"
                aria-label="Dismiss overlap warnings"
                onClick={() => setTemplateWarningsDismissed(true)}
                className="shrink-0 opacity-70 transition-opacity hover:opacity-100"
              >
                <svg
                  className="h-4 w-4"
                  viewBox="0 0 20 20"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.8}
                >
                  <path strokeLinecap="round" d="m5.5 5.5 9 9M14.5 5.5l-9 9" />
                </svg>
              </button>
            </div>
          )}
          {templates.length === 0 ? (
            <EmptyState
              title="No templates"
              message="Create an approval template to get started."
            />
          ) : (
            templates.map((t) => (
              <Card key={t.id} className="p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[15px] font-semibold tracking-[-0.01em] text-ink">
                      {t.name}
                    </span>
                    <TypeBadge type={t.requestType} />
                    <span
                      className={`inline-flex items-center rounded-pill px-2.5 py-1 text-xs font-medium ${
                        t.isActive
                          ? "bg-success-soft text-success-strong"
                          : "bg-surface-sunken text-ink-muted"
                      }`}
                    >
                      {t.isActive ? "Active" : "Inactive"}
                    </span>
                    <span className="inline-flex items-center rounded-pill bg-surface-sunken px-2.5 py-1 text-xs font-medium text-ink-muted">
                      {amountRangeLabel(t)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() =>
                        setHistoryTarget({
                          entityType: "ApprovalTemplate",
                          entityId: t.id,
                          title: t.name,
                        })
                      }
                    >
                      History
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() =>
                        fieldsTemplateId === t.id ? cancelEditFields() : startEditFields(t)
                      }
                    >
                      {fieldsTemplateId === t.id ? "Close fields" : "Edit fields"}
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => void toggleTemplate(t)}
                    >
                      {t.isActive ? "Deactivate" : "Activate"}
                    </Button>
                  </div>
                </div>
                <ol className="mt-4 space-y-2.5">
                  {[...t.steps]
                    .sort((a, b) => a.stepOrder - b.stepOrder)
                    .map((s) => (
                      <li
                        key={s.id}
                        className="flex items-center gap-2.5 text-sm text-ink-muted"
                      >
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent-soft text-[11px] font-semibold text-accent-strong">
                          {s.stepOrder}
                        </span>
                        <span>
                          <span className="font-medium text-ink">
                            {s.approver.name}
                          </span>{" "}
                          ({s.approver.email})
                        </span>
                      </li>
                    ))}
                </ol>
                {fieldsTemplateId === t.id && (
                  <div className="mt-5 border-t border-border pt-5">
                    <FormFieldsEditor
                      fields={fieldsDraft}
                      errors={fieldsDraftErrors}
                      onFieldChange={changeFieldsDraft}
                      onAdd={addFieldsDraft}
                      onRemove={removeFieldsDraft}
                    />
                    {fieldsSaveError && (
                      <div className="mt-3">
                        <ErrorBanner message={fieldsSaveError} />
                      </div>
                    )}
                    <div className="mt-4 flex justify-end gap-2">
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={fieldsSaving}
                        onClick={cancelEditFields}
                      >
                        Cancel
                      </Button>
                      <Button
                        type="button"
                        disabled={fieldsSaving}
                        onClick={() => void saveEditFields()}
                      >
                        {fieldsSaving ? "Saving…" : "Save fields"}
                      </Button>
                    </div>
                  </div>
                )}
              </Card>
            ))
          )}

          <Card className="p-4 sm:p-6">
            <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-ink">
              New template
            </h2>
            <div className="mt-5 space-y-5">
              <Field label="Name">
                <Input
                  value={tplName}
                  onChange={(e) => setTplName(e.target.value)}
                  placeholder="e.g. Material approvals"
                />
              </Field>
              <Field label="Request type">
                <Select
                  value={tplType}
                  onChange={(e) => setTplType(e.target.value as RequestType)}
                >
                  <option value="MATERIAL">MATERIAL</option>
                  <option value="SERVICE">SERVICE</option>
                  <option value="TRAVEL">TRAVEL</option>
                  <option value="MISC">MISC</option>
                </Select>
              </Field>
              <div className="grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2">
                <Field label="Min amount (INR)" hint="Optional lower bound">
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    value={tplMin}
                    onChange={(e) => setTplMin(e.target.value)}
                    placeholder="Any"
                  />
                </Field>
                <Field label="Max amount (INR)" hint="Optional upper bound">
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    value={tplMax}
                    onChange={(e) => setTplMax(e.target.value)}
                    placeholder="Any"
                  />
                </Field>
              </div>
              <div>
                <span className="mb-2.5 block text-[13px] font-medium text-ink-muted">
                  Approvers
                </span>
                <div className="space-y-1">
                  {approverCandidates.length === 0 && (
<p className="text-sm text-ink-muted">
                      No approvers available. Promote a user to APPROVER first.
                    </p>
                  )}
                  {approverCandidates.map((u) => (
                    <label
                      key={u.id}
                      className="flex items-center gap-2.5 rounded-control px-2.5 py-2 text-sm text-ink transition-colors hover:bg-surface-sunken"
                    >
                      <input
                        type="checkbox"
                        checked={tplApprovers.includes(u.id)}
                        onChange={(e) =>
                          setTplApprovers((ids) =>
                            e.target.checked
                              ? [...ids, u.id]
                              : ids.filter((id) => id !== u.id)
                          )
                        }
                        className="h-5 w-5 shrink-0 rounded-sm accent-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                      />
                      <span className="font-medium text-ink">
                        {u.name}{" "}
                        <span className="font-normal text-ink-faint">
                          ({u.email})
                        </span>
                      </span>
                    </label>
                  ))}
                </div>
              </div>
              <FormFieldsEditor
                fields={tplFields}
                errors={tplFieldErrors}
                onFieldChange={changeTplField}
                onAdd={addTplField}
                onRemove={removeTplField}
              />
              {tplError && <ErrorBanner message={tplError} />}
              <Button
                type="button"
                disabled={tplSaving}
                onClick={() => void submitTemplate()}
              >
                {tplSaving ? "Creating…" : "Create template"}
              </Button>
            </div>
          </Card>
        </div>
      ) : tab === "projects" ? (
        <div className="space-y-6">
          {projectsError && <ErrorBanner message={projectsError} />}
          <Card>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-y border-border bg-surface-sunken text-left text-xs font-medium uppercase tracking-wide text-ink-faint">
                    <th className="px-5 py-3 font-medium">Project ID</th>
                    <th className="px-5 py-3 font-medium">Name</th>
                    <th className="px-5 py-3 text-right font-medium">
                      Monthly limit
                    </th>
                    <th className="px-5 py-3 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {projects.length === 0 && (
                    <tr>
                      <td
                        colSpan={4}
                        className="px-5 py-8 text-center text-sm text-ink-muted"
                      >
                        No projects yet.
                      </td>
                    </tr>
                  )}
                  {projects.map((p) =>
                    editingProject === p.projectId ? (
                      <tr key={p.projectId} className="bg-surface-sunken/40">
                        <td className="px-5 py-4 font-mono text-xs text-ink-muted">
                          {p.projectId}
                        </td>
                        <td className="px-5 py-3">
                          <Input
                            className="py-2.5 sm:py-1.5"
                            value={editProjName}
                            onChange={(e) => setEditProjName(e.target.value)}
                          />
                        </td>
                        <td className="px-5 py-3">
                          <Input
                            className="py-2.5 sm:py-1.5"
                            type="number"
                            min="0"
                            step="0.01"
                            value={editProjLimit}
                            onChange={(e) => setEditProjLimit(e.target.value)}
                          />
                        </td>
                        <td className="px-5 py-3 text-right">
                          <div className="flex justify-end gap-2">
                            <Button
                              type="button"
                              variant="secondary"
                              className="px-3 py-2.5 sm:py-1.5"
                              onClick={() => void saveEditProject(p)}
                            >
                              Save
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              className="px-3 py-2.5 sm:py-1.5"
                              onClick={cancelEditProject}
                            >
                              Cancel
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ) : (
                      <tr
                        key={p.projectId}
                        className="transition-colors hover:bg-surface-sunken/60"
                      >
                        <td className="px-5 py-4 font-mono text-xs text-ink-muted">
                          {p.projectId}
                        </td>
                        <td className="px-5 py-4 font-medium text-ink">{p.name}</td>
                        <td className="px-5 py-4 text-right font-medium text-ink tabular-nums">
                          {formatMoney(p.monthlyLimitInr, "INR")}
                        </td>
                        <td className="px-5 py-4 text-right">
                          <div className="flex justify-end gap-1">
                            <Button
                              type="button"
                              variant="ghost"
                              className="px-3 py-2.5 sm:py-1.5"
                              onClick={() => startEditProject(p)}
                            >
                              Edit
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              className="px-3 py-2.5 text-danger hover:bg-danger-soft sm:py-1.5"
                              onClick={() => void removeProject(p)}
                            >
                              Delete
                            </Button>
                          </div>
                        </td>
                      </tr>
                    )
                  )}
                </tbody>
              </table>
            </div>
          </Card>

          <Card className="p-4 sm:p-6">
            <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-ink">
              New project
            </h2>
            <div className="mt-5 grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2">
              <Field label="Project ID">
                <Input
                  value={projId}
                  onChange={(e) => setProjId(e.target.value)}
                  placeholder="e.g. PRJ-ATLAS"
                />
              </Field>
              <Field label="Project name">
                <Input
                  value={projName}
                  onChange={(e) => setProjName(e.target.value)}
                  placeholder="e.g. Phoenix"
                />
              </Field>
              <Field label="Monthly limit (INR)">
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  value={projLimit}
                  onChange={(e) => setProjLimit(e.target.value)}
                  placeholder="0.00"
                />
              </Field>
            </div>
            {projError && (
              <div className="mt-3">
                <ErrorBanner message={projError} />
              </div>
            )}
            <Button
              type="button"
              className="mt-8"
              disabled={projSaving}
              onClick={() => void submitProject()}
            >
              {projSaving ? "Saving…" : "Create project"}
            </Button>
          </Card>
        </div>
      ) : tab === "rates" ? (
        <div className="space-y-6">
          {ratesError && <ErrorBanner message={ratesError} />}
          {syncNote && (
            <div
              className={`rounded-control border px-4 py-3 text-sm ${
                syncNote.kind === "success"
                  ? "border-success/20 bg-success-soft text-success-strong"
                  : "border-danger/15 bg-danger-soft text-danger-strong"
              }`}
            >
              {syncNote.message}
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-ink">
                Exchange rates
              </h2>
              <p className="mt-1 text-sm text-ink-muted">
                Manually edited rates are skipped during live sync.
              </p>
            </div>
            <Button
              type="button"
              variant="secondary"
              disabled={syncingRates}
              onClick={() => void runSyncRates()}
            >
              {syncingRates ? "Syncing…" : "Sync live rates"}
            </Button>
          </div>
          <Card>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-y border-border bg-surface-sunken text-left text-xs font-medium uppercase tracking-wide text-ink-faint">
                    <th className="px-5 py-3 font-medium">Currency</th>
                    <th className="px-5 py-3 font-medium">Rate to INR</th>
                    <th className="px-5 py-3 font-medium">Updated</th>
                    <th className="px-5 py-3 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {rates.length === 0 && (
                    <tr>
                      <td
                        colSpan={4}
                        className="px-5 py-8 text-center text-sm text-ink-muted"
                      >
                        No exchange rates configured.
                      </td>
                    </tr>
                  )}
                  {rates.map((r) => (
                    <tr
                      key={r.currency}
                      className="transition-colors hover:bg-surface-sunken/60"
                    >
                      <td className="px-5 py-4 font-medium text-ink">
                        <div className="flex items-center gap-2">
                          {r.currency}
                          {r.source === "api" && (
                            <span className="inline-flex items-center rounded-pill bg-info-soft px-2.5 py-1 text-xs font-medium text-info-strong">
                              API
                            </span>
                          )}
                          {r.source === "manual" && (
                            <span
                              className="inline-flex cursor-help items-center rounded-pill bg-surface-sunken px-2.5 py-1 text-xs font-medium text-ink-muted"
                              title="Manually edited — live sync skips manual rates"
                            >
                              Manual
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-5 py-3">
                        <Input
                          className="w-44 py-2.5 sm:py-1.5"
                          type="number"
                          min="0"
                          step="any"
                          value={rateEdits[r.currency] ?? ""}
                          onChange={(e) =>
                            setRateEdits((prev) => ({
                              ...prev,
                              [r.currency]: e.target.value,
                            }))
                          }
                        />
                      </td>
                      <td className="px-5 py-4 text-ink-muted">
                        {r.lastSyncedAt ? (
                          <span title={formatDateTime(r.lastSyncedAt)}>
                            {relativeTime(r.lastSyncedAt)}
                          </span>
                        ) : (
                          formatDate(r.updatedAt)
                        )}
                      </td>
                      <td className="px-5 py-4 text-right">
                        <Button
                          type="button"
                          variant="secondary"
                          className="px-3 py-2.5 sm:py-1.5"
                          disabled={rateBusy === r.currency}
                          onClick={() => void saveRate(r.currency)}
                        >
                          {rateBusy === r.currency ? "Saving…" : "Save"}
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      ) : (
        <div className="space-y-6">
          {policiesError && <ErrorBanner message={policiesError} />}
          <Card>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-y border-border bg-surface-sunken text-left text-xs font-medium uppercase tracking-wide text-ink-faint">
                    <th className="px-5 py-3 font-medium">Department</th>
                    <th className="px-5 py-3 font-medium">Category</th>
                    <th className="px-5 py-3 text-right font-medium">Monthly limit</th>
                    <th className="px-5 py-3 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {policies.map((p) => (
                    <tr
                      key={p.id}
                      className="transition-colors hover:bg-surface-sunken/60"
                    >
                      <td className="px-5 py-4 font-medium text-ink">
                        {p.department}
                      </td>
                      <td className="px-5 py-4 text-ink-muted">
                        {p.category ?? "Any"}
                      </td>
                      <td className="px-5 py-4 text-right font-medium text-ink tabular-nums">
                        {formatMoney(p.monthlyLimitInr, "INR")}
                      </td>
                      <td className="px-5 py-4 text-right">
                        <div className="flex justify-end gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            className="px-3 py-2.5 sm:py-1.5"
                            onClick={() =>
                              setHistoryTarget({
                                entityType: "BudgetPolicy",
                                entityId: p.id,
                                title: p.category
                                  ? `${p.department} · ${p.category}`
                                  : p.department,
                              })
                            }
                          >
                            History
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            className="px-3 py-2.5 text-danger hover:bg-danger-soft sm:py-1.5"
                            onClick={() => void removePolicy(p)}
                          >
                            Delete
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card className="p-4 sm:p-6">
            <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-ink">
              New policy
            </h2>
            <div className="mt-5 grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-3">
              <Field label="Department">
                <Input
                  value={polDepartment}
                  onChange={(e) => setPolDepartment(e.target.value)}
                  placeholder="Engineering"
                />
              </Field>
              <Field label="Category">
                <Select
                  value={polCategory}
                  onChange={(e) => setPolCategory(e.target.value)}
                >
                  <option value="">Any category</option>
                  <option value="MATERIAL">MATERIAL</option>
                  <option value="SERVICE">SERVICE</option>
                  <option value="TRAVEL">TRAVEL</option>
                  <option value="MISC">MISC</option>
                </Select>
              </Field>
              <Field label="Monthly limit (INR)">
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  value={polLimit}
                  onChange={(e) => setPolLimit(e.target.value)}
                  placeholder="0.00"
                />
              </Field>
            </div>
            {polError && (
              <div className="mt-3">
                <ErrorBanner message={polError} />
              </div>
            )}
            <Button
              type="button"
              className="mt-8"
              disabled={polSaving}
              onClick={() => void submitPolicy()}
            >
              {polSaving ? "Saving…" : "Create policy"}
            </Button>
          </Card>
        </div>
      )}

      <PolicyHistoryModal
        target={historyTarget}
        onClose={() => setHistoryTarget(null)}
      />
    </div>
  );
}
