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
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Admin</h1>
        <p className="text-sm text-slate-500">
          Manage users, approval templates and budget policies
        </p>
      </div>

      <div className="flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`rounded-lg px-3.5 py-2 text-sm font-medium transition-colors ${
              tab === t.id ? "bg-indigo-600 text-white" : "text-slate-600 hover:bg-slate-100"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {initialLoading ? (
        <PageSpinner />
      ) : tab === "users" ? (
        <div className="space-y-4">
          {usersError && <ErrorBanner message={usersError} />}
          <Card>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
                    <th className="px-4 py-3">Name</th>
                    <th className="px-4 py-3">Email</th>
                    <th className="px-4 py-3">Department</th>
                    <th className="px-4 py-3">Role</th>
                    <th className="px-4 py-3">Created</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td className="px-4 py-3 font-medium text-slate-900">{u.name}</td>
                      <td className="px-4 py-3 text-slate-600">{u.email}</td>
                      <td className="px-4 py-3 text-slate-600">{u.department ?? "—"}</td>
                      <td className="px-4 py-3">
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
                      <td className="px-4 py-3 text-slate-600">{formatDate(u.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      ) : tab === "templates" ? (
        <div className="space-y-4">
          {templatesError && <ErrorBanner message={templatesError} />}
          {templates.length === 0 ? (
            <EmptyState
              title="No templates"
              message="Create an approval template to get started."
            />
          ) : (
            templates.map((t) => (
              <Card key={t.id} className="p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-slate-900">{t.name}</span>
                    <TypeBadge type={t.requestType} />
                    <span
                      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${
                        t.isActive
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-slate-100 text-slate-600"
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
                <ol className="mt-3 space-y-1 text-sm text-slate-600">
                  {[...t.steps]
                    .sort((a, b) => a.stepOrder - b.stepOrder)
                    .map((s) => (
                      <li key={s.id}>
                        Step {s.stepOrder} — {s.approver.name} ({s.approver.email})
                      </li>
                    ))}
                </ol>
              </Card>
            ))
          )}

          <Card className="p-5">
            <h2 className="text-base font-semibold text-slate-900">New template</h2>
            <div className="mt-4 space-y-4">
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
                <span className="mb-2 block text-sm font-medium text-slate-700">Approvers</span>
                <div className="space-y-2">
                  {approverCandidates.length === 0 && (
                    <p className="text-sm text-slate-500">
                      No approvers available. Promote a user to APPROVER first.
                    </p>
                  )}
                  {approverCandidates.map((u) => (
                    <label key={u.id} className="flex items-center gap-2 text-sm text-slate-700">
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
                        className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                      />
                      <span>
                        {u.name} <span className="text-slate-400">({u.email})</span>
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
        <div className="space-y-4">
          {policiesError && <ErrorBanner message={policiesError} />}
          <Card>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
                    <th className="px-4 py-3">Department</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3">Monthly limit</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {policies.map((p) => (
                    <tr key={p.id}>
                      <td className="px-4 py-3 font-medium text-slate-900">{p.department}</td>
                      <td className="px-4 py-3 text-slate-600">{p.category ?? "Any"}</td>
                      <td className="px-4 py-3 text-slate-900">
                        {formatMoney(p.monthlyLimitUsd, "USD")}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Button
                          type="button"
                          variant="ghost"
                          className="text-rose-600 hover:bg-rose-50"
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

          <Card className="p-5">
            <h2 className="text-base font-semibold text-slate-900">New policy</h2>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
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
              className="mt-4"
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
