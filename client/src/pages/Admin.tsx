import { useCallback, useEffect, useState } from "react";
import {
  createPolicy,
  createTemplate,
  deletePolicy,
  errorMessage,
  formatMoney,
  formatDate,
  listPolicies,
  listTemplates,
  listUsers,
  setTemplateActive,
  setUserRole,
} from "../lib/api";
import type { AdminUser, ApprovalTemplate, BudgetPolicy, RequestType, Role } from "../lib/types";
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
  TypeBadge,
} from "../components/ui";

type TabId = "users" | "templates" | "policies";

const TABS: { id: TabId; label: string }[] = [
  { id: "users", label: "Users" },
  { id: "templates", label: "Approval templates" },
  { id: "policies", label: "Budget policies" },
];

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
  const [tab, setTab] = useState<TabId>("users");

  const [users, setUsers] = useState<AdminUser[]>([]);
  const [usersError, setUsersError] = useState<string | null>(null);
  const [templates, setTemplates] = useState<ApprovalTemplate[]>([]);
  const [templatesError, setTemplatesError] = useState<string | null>(null);
  const [policies, setPolicies] = useState<BudgetPolicy[]>([]);
  const [policiesError, setPoliciesError] = useState<string | null>(null);
  const [initialLoading, setInitialLoading] = useState(true);

  const [tplName, setTplName] = useState("");
  const [tplType, setTplType] = useState<RequestType>("MATERIAL");
  const [tplApprovers, setTplApprovers] = useState<string[]>([]);
  const [tplError, setTplError] = useState<string | null>(null);
  const [tplSaving, setTplSaving] = useState(false);

  const [polDepartment, setPolDepartment] = useState("");
  const [polCategory, setPolCategory] = useState("");
  const [polLimit, setPolLimit] = useState("");
  const [polError, setPolError] = useState<string | null>(null);
  const [polSaving, setPolSaving] = useState(false);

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

  useEffect(() => {
    void (async () => {
      await Promise.all([loadUsers(), loadTemplates(), loadPolicies()]);
      setInitialLoading(false);
    })();
  }, [loadUsers, loadTemplates, loadPolicies]);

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
    setTplSaving(true);
    try {
      await createTemplate(tplName.trim(), tplType, tplApprovers);
      setTplName("");
      setTplApprovers([]);
      await loadTemplates();
    } catch (e) {
      setTplError(errorMessage(e));
    } finally {
      setTplSaving(false);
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
    } catch (e) {
      setPoliciesError(errorMessage(e));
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
            Manage users, approval templates and budget policies
          </p>
        </div>
      </div>

      <div className="inline-flex gap-1.5 rounded-card border border-border bg-surface p-1 shadow-control">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`rounded-control px-4 py-2.5 text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
              tab === t.id
                ? "bg-accent text-white shadow-control"
                : "text-ink-muted hover:bg-surface-sunken hover:text-ink"
            }`}
          >
            {t.label}
          </button>
        ))}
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
                          className="w-36 py-1.5"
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
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => void toggleTemplate(t)}
                  >
                    {t.isActive ? "Deactivate" : "Activate"}
                  </Button>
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
              </Card>
            ))
          )}

          <Card className="p-6">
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
                        className="h-4 w-4 shrink-0 rounded-sm accent-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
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
                        {formatMoney(p.monthlyLimitUsd, "USD")}
                      </td>
                      <td className="px-5 py-4 text-right">
                        <Button
                          type="button"
                          variant="ghost"
                          className="text-danger hover:bg-danger-soft"
                          onClick={() => void removePolicy(p)}
                        >
                          Delete
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card className="p-6">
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
              <Field label="Monthly limit (USD)">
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
    </div>
  );
}
