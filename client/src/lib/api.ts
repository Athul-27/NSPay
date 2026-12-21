import type {
  AdminUser,
  ApprovalTemplate,
  BudgetPolicy,
  DuplicatePair,
  DuplicateRequestWarning,
  DuplicateWarning,
  IntakeResult,
  ListParams,
  Notification,
  ProjectBudget,
  PurchaseRequest,
  RateEntry,
  Receipt,
  ReceiptCategory,
  Reimbursement,
  RequestStatus,
  Role,
  SpendReport,
  User,
} from "./types";

const TOKEN_KEY = "hackathon_token";

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export class ApiError extends Error {
  status: number;
  details: unknown;

  constructor(status: number, message: string, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.details = details;
  }
}

async function request<T>(
  path: string,
  init: { method?: string; body?: unknown; form?: FormData } = {}
): Promise<T> {
  const headers: Record<string, string> = {};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  let res: Response;
  try {
    res = await fetch(path, {
      method: init.method ?? (init.form || init.body !== undefined ? "POST" : "GET"),
      headers: init.form ? headers : { ...headers, "Content-Type": "application/json" },
      body: init.form ?? (init.body !== undefined ? JSON.stringify(init.body) : undefined),
    });
  } catch {
    throw new ApiError(0, "Network error - is the API server running on port 4000?");
  }

  if (res.status === 401 && !path.startsWith("/api/auth")) {
    setToken(null);
    if (!window.location.pathname.startsWith("/login")) {
      window.location.href = "/login";
    }
    throw new ApiError(401, "Session expired, please log in again");
  }

  if (res.status === 204) return undefined as T;

  const data = (await res.json().catch(() => null)) as { error?: string; details?: unknown } | null;

  if (!res.ok) {
    throw new ApiError(res.status, data?.error ?? `Request failed (${res.status})`, data?.details);
  }
  return data as T;
}

export async function downloadFile(path: string, filename?: string): Promise<void> {
  const headers: Record<string, string> = {};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(path, { headers });
  if (!res.ok) {
    const data = (await res.json().catch(() => null)) as
      | { message?: string; error?: string }
      | null;
    throw new Error(data?.message ?? data?.error ?? `Download failed (${res.status})`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename ?? (path.split("/").pop() || "receipt");
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function toQuery(params?: ListParams): string {
  if (!params) return "";
  const sp = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") sp.set(key, String(value));
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : "";
}

export interface AuthResponse {
  token: string;
  user: User;
}

export function login(email: string, password: string): Promise<AuthResponse> {
  return request<AuthResponse>("/api/auth/login", { body: { email, password } });
}

export function register(
  name: string,
  email: string,
  password: string,
  department?: string
): Promise<AuthResponse> {
  return request<AuthResponse>("/api/auth/register", {
    body: { name, email, password, department: department || undefined },
  });
}

export function me(): Promise<{ user: User }> {
  return request<{ user: User }>("/api/auth/me");
}

export function listRequests(params?: ListParams): Promise<{ requests: PurchaseRequest[] }> {
  return request<{ requests: PurchaseRequest[] }>(`/api/requests${toQuery(params)}`);
}

export function getRequest(id: string): Promise<{ request: PurchaseRequest }> {
  return request<{ request: PurchaseRequest }>(`/api/requests/${id}`);
}

export interface CreateRequestInput {
  type: "MATERIAL" | "SERVICE" | "TRAVEL" | "MISC";
  title: string;
  description: string;
  amount: number;
  currency: string;
  quantity?: number | null;
  deadline?: string | null;
  projectId?: string | null;
  department: string;
  status?: "DRAFT";
}

export function createRequest(
  body: CreateRequestInput
): Promise<{ request: PurchaseRequest; duplicateWarnings?: DuplicateRequestWarning[] }> {
  return request<{ request: PurchaseRequest; duplicateWarnings?: DuplicateRequestWarning[] }>(
    "/api/requests",
    { body }
  );
}

export interface DecisionResponse {
  requestId: string;
  status: RequestStatus | "PENDING";
  nextStepOrder?: number | null;
}

export function approveRequest(id: string, comment?: string): Promise<DecisionResponse> {
  return request<DecisionResponse>(`/api/requests/${id}/approve`, {
    body: comment ? { comment } : {},
  });
}

export function rejectRequest(id: string, comment?: string): Promise<DecisionResponse> {
  return request<DecisionResponse>(`/api/requests/${id}/reject`, {
    body: comment ? { comment } : {},
  });
}

export async function updateRequestStatus(
  id: string,
  status: "DRAFT" | "SUBMITTED" | "PAID"
): Promise<{ request: PurchaseRequest }> {
  return request<{ request: PurchaseRequest }>(`/api/requests/${id}/status`, {
    method: "PATCH",
    body: { status },
  });
}

export interface UpdateRequestInput {
  title?: string;
  description?: string;
  amount?: number;
  currency?: string;
  quantity?: number | null;
  deadline?: string | null;
  projectId?: string | null;
}

export function updateRequest(
  id: string,
  body: UpdateRequestInput
): Promise<{ request: PurchaseRequest }> {
  return request<{ request: PurchaseRequest }>(`/api/requests/${id}`, {
    method: "PATCH",
    body,
  });
}

export function cancelRequest(id: string): Promise<{ request: PurchaseRequest }> {
  return request<{ request: PurchaseRequest }>(`/api/requests/${id}/cancel`, { body: {} });
}

export interface ReceiptUploadInput {
  vendor: string;
  amount: number;
  currency: string;
  date: string;
  category: ReceiptCategory;
}

export interface ReceiptUploadWarning {
  vendor: string;
  amount: number;
  date: string;
  scope: "reimbursement" | "request";
  scopeId: string;
}

export interface RequestReceiptUploadResponse {
  receipts: Receipt[];
  duplicateWarnings: ReceiptUploadWarning[];
}

export function uploadRequestReceipts(
  id: string,
  receipts: ReceiptUploadInput[],
  files: File[]
): Promise<RequestReceiptUploadResponse> {
  const form = new FormData();
  form.set("receipts", JSON.stringify(receipts));
  for (const file of files) form.append("files", file);
  return request<RequestReceiptUploadResponse>(`/api/requests/${id}/receipts`, { form });
}

export function pendingApprovals(): Promise<{ requests: PurchaseRequest[] }> {
  return request<{ requests: PurchaseRequest[] }>("/api/approvals/pending");
}

export function intake(description: string): Promise<{ result: IntakeResult }> {
  return request<{ result: IntakeResult }>("/api/intake", { body: { description } });
}

export interface CreateTravelInput extends CreateRequestInput {
  type: "TRAVEL";
  origin: string;
  destination: string;
  domestic: boolean;
  departDate: string;
  returnDate: string;
  travelers: number;
  estimatedCost?: number;
  passportNumber?: string | null;
  visaRequired?: boolean;
}

export function createTravel(
  body: CreateTravelInput
): Promise<{ request: PurchaseRequest; duplicateWarnings?: DuplicateRequestWarning[] }> {
  return request<{ request: PurchaseRequest; duplicateWarnings?: DuplicateRequestWarning[] }>(
    "/api/travel",
    { body }
  );
}

export function listTravel(): Promise<{ requests: PurchaseRequest[] }> {
  return request<{ requests: PurchaseRequest[] }>("/api/travel");
}

export interface ProjectOption {
  projectId: string;
  name: string;
  monthlyLimitUsd: number;
}

export function listProjects(): Promise<{ projects: ProjectOption[] }> {
  return request<{ projects: ProjectOption[] }>("/api/projects");
}

export function createReimbursement(form: FormData): Promise<{
  reimbursement: Reimbursement;
  duplicateWarnings: DuplicateWarning[];
}> {
  return request<{ reimbursement: Reimbursement; duplicateWarnings: DuplicateWarning[] }>(
    "/api/reimbursements",
    { form }
  );
}

export function listReimbursements(): Promise<{ reimbursements: Reimbursement[] }> {
  return request<{ reimbursements: Reimbursement[] }>("/api/reimbursements");
}

export function listDuplicateReceipts(): Promise<{ duplicates: DuplicatePair[] }> {
  return request<{ duplicates: DuplicatePair[] }>("/api/reimbursements/duplicates");
}

export function approveReimbursement(
  id: string,
  comment?: string
): Promise<{ reimbursement: Reimbursement }> {
  return request<{ reimbursement: Reimbursement }>(`/api/reimbursements/${id}/approve`, {
    body: comment ? { comment } : {},
  });
}

export function rejectReimbursement(
  id: string,
  comment?: string
): Promise<{ reimbursement: Reimbursement }> {
  return request<{ reimbursement: Reimbursement }>(`/api/reimbursements/${id}/reject`, {
    body: comment ? { comment } : {},
  });
}

export interface RollupMonth {
  month: string;
  usd: number;
}

export interface RollupProject {
  projectId: string;
  totalUsd: number;
  count: number;
  currentMonthUsd: number;
  months: RollupMonth[];
}

export interface RollupResponse {
  projects: RollupProject[];
  totalUsd: number;
  currentMonthUsd: number;
}

export interface RollupParams {
  department?: string;
  projectId?: string;
  status?: RequestStatus;
  from?: string;
  to?: string;
}

export function getRollup(params?: RollupParams): Promise<RollupResponse> {
  return request<RollupResponse>(`/api/dashboard/rollup${toQuery(params)}`);
}

export interface ReportParams {
  department?: string;
  projectId?: string;
  from?: string;
  to?: string;
}

export function getReport(params?: ReportParams): Promise<SpendReport> {
  return request<SpendReport>(`/api/dashboard/report${toQuery(params)}`);
}

export function listNotifications(
  limit = 50
): Promise<{ notifications: Notification[]; unreadCount: number }> {
  return request<{ notifications: Notification[]; unreadCount: number }>(
    `/api/notifications?limit=${limit}`
  );
}

export function markNotificationRead(id: string): Promise<{ ok: boolean }> {
  return request<{ ok: boolean }>(`/api/notifications/${id}/read`, { body: {} });
}

export function markAllNotificationsRead(): Promise<{ ok: boolean }> {
  return request<{ ok: boolean }>("/api/notifications/read-all", { body: {} });
}

export function exportRequests(
  format: "xlsx" | "pdf",
  params?: ListParams
): Promise<void> {
  return downloadFile(
    `/api/export/requests.${format}${toQuery(params)}`,
    `purchase-requests.${format}`
  );
}

export function listUsers(): Promise<{ users: AdminUser[] }> {
  return request<{ users: AdminUser[] }>("/api/admin/users");
}

export function setUserRole(id: string, role: Role): Promise<{ user: User }> {
  return request<{ user: User }>(`/api/admin/users/${id}/role`, { method: "PATCH", body: { role } });
}

export function listTemplates(): Promise<{ templates: ApprovalTemplate[] }> {
  return request<{ templates: ApprovalTemplate[] }>("/api/admin/templates");
}

export function createTemplate(
  name: string,
  requestType: "MATERIAL" | "SERVICE" | "TRAVEL" | "MISC",
  approverIds: string[],
  minAmountUsd?: number | null,
  maxAmountUsd?: number | null
): Promise<{ template: ApprovalTemplate }> {
  return request<{ template: ApprovalTemplate }>("/api/admin/templates", {
    body: { name, requestType, approverIds, minAmountUsd: minAmountUsd ?? null, maxAmountUsd: maxAmountUsd ?? null },
  });
}

export function setTemplateActive(
  id: string,
  isActive: boolean
): Promise<{ template: ApprovalTemplate }> {
  return request<{ template: ApprovalTemplate }>(`/api/admin/templates/${id}`, {
    body: { isActive },
  });
}

export function listPolicies(): Promise<{ policies: BudgetPolicy[] }> {
  return request<{ policies: BudgetPolicy[] }>("/api/admin/policies");
}

export function createPolicy(
  department: string,
  category: "MATERIAL" | "SERVICE" | "TRAVEL" | "MISC" | null,
  monthlyLimitUsd: number
): Promise<{ policy: BudgetPolicy }> {
  return request<{ policy: BudgetPolicy }>("/api/admin/policies", {
    body: { department, category, monthlyLimitUsd },
  });
}

export function deletePolicy(id: string): Promise<{ ok: boolean }> {
  return request<{ ok: boolean }>(`/api/admin/policies/${id}`, { method: "DELETE" });
}

export function listAdminProjects(): Promise<{ projects: ProjectBudget[] }> {
  return request<{ projects: ProjectBudget[] }>("/api/admin/projects");
}

export function createProject(
  projectId: string,
  name: string,
  monthlyLimitUsd: number
): Promise<{ project: ProjectBudget }> {
  return request<{ project: ProjectBudget }>("/api/admin/projects", {
    body: { projectId, name, monthlyLimitUsd },
  });
}

export function updateProject(
  projectId: string,
  body: { name: string; monthlyLimitUsd: number }
): Promise<{ project: ProjectBudget }> {
  return request<{ project: ProjectBudget }>(`/api/admin/projects/${projectId}`, {
    method: "PUT",
    body,
  });
}

export function deleteProject(projectId: string): Promise<{ ok: boolean }> {
  return request<{ ok: boolean }>(`/api/admin/projects/${projectId}`, { method: "DELETE" });
}

export function listRates(): Promise<{ rates: RateEntry[] }> {
  return request<{ rates: RateEntry[] }>("/api/admin/rates");
}

export function updateRate(currency: string, rateToUsd: number): Promise<{ rate: RateEntry }> {
  return request<{ rate: RateEntry }>(`/api/admin/rates/${currency}`, {
    method: "PUT",
    body: { rateToUsd },
  });
}

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error) return err.message;
  return "Something went wrong";
}

export function formatMoney(amount: number, currency: string): string {
  return `${amount.toLocaleString(undefined, { maximumFractionDigits: 2 })} ${currency}`;
}

export function formatDate(value: string): string {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleDateString(undefined, { dateStyle: "medium" });
}

export function formatDateTime(value: string): string {
  const d = new Date(value);
  return Number.isNaN(d.getTime())
    ? value
    : d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}