import type {
  AdminUser,
  AnomalyWarning,
  ApprovalTemplate,
  BudgetPolicy,
  ChatApiMessage,
  DuplicatePair,
  DuplicateRequestWarning,
  DuplicateWarning,
  FormField,
  IntakeResult,
  ListParams,
  Notification,
  OcrData,
  PolicyEntityType,
  PolicyVersion,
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
const REFRESH_TOKEN_KEY = "hackathon_refresh_token";

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export function getRefreshToken(): string | null {
  return localStorage.getItem(REFRESH_TOKEN_KEY);
}

export function setRefreshToken(token: string | null): void {
  if (token) localStorage.setItem(REFRESH_TOKEN_KEY, token);
  else localStorage.removeItem(REFRESH_TOKEN_KEY);
}

export function clearTokens(): void {
  setToken(null);
  setRefreshToken(null);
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

function isAuthEndpoint(path: string): boolean {
  return (
    path.startsWith("/api/auth/login") ||
    path.startsWith("/api/auth/register") ||
    path.startsWith("/api/auth/refresh")
  );
}

let refreshPromise: Promise<boolean> | null = null;

function refreshSession(): Promise<boolean> {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async (): Promise<boolean> => {
    try {
      const refreshToken = getRefreshToken();
      if (!refreshToken) return false;
      const res = await fetch("/api/auth/refresh", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken }),
      });
      if (!res.ok) return false;
      const data = (await res.json().catch(() => null)) as
        | { token?: string; refreshToken?: string }
        | null;
      if (!data?.token || !data.refreshToken) return false;
      setToken(data.token);
      setRefreshToken(data.refreshToken);
      return true;
    } catch {
      return false;
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
}

async function fetchWithAuth(
  path: string,
  init: { method?: string; body?: unknown; form?: FormData; signal?: AbortSignal } = {}
): Promise<Response> {
  const headers: Record<string, string> = {};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  try {
    return await fetch(path, {
      method: init.method ?? (init.form || init.body !== undefined ? "POST" : "GET"),
      headers: init.form ? headers : { ...headers, "Content-Type": "application/json" },
      body: init.form ?? (init.body !== undefined ? JSON.stringify(init.body) : undefined),
      signal: init.signal,
    });
  } catch {
    throw new ApiError(0, "Network error - is the API server running on port 4000?");
  }
}

async function parseResponse<T>(res: Response): Promise<T> {
  if (res.status === 204) return undefined as T;

  const data = (await res.json().catch(() => null)) as { error?: string; details?: unknown } | null;

  if (!res.ok) {
    throw new ApiError(res.status, data?.error ?? `Request failed (${res.status})`, data?.details);
  }
  return data as T;
}

async function request<T>(
  path: string,
  init: { method?: string; body?: unknown; form?: FormData; signal?: AbortSignal } = {},
  retried = false
): Promise<T> {
  const res = await fetchWithAuth(path, init);

  if (res.status === 401 && !retried && !isAuthEndpoint(path) && getRefreshToken()) {
    if (await refreshSession()) {
      return request<T>(path, init, true);
    }
  }

  if (res.status === 401 && !isAuthEndpoint(path)) {
    clearTokens();
    if (!window.location.pathname.startsWith("/login")) {
      window.location.href = "/login";
    }
    throw new ApiError(401, "Session expired, please log in again");
  }

  return parseResponse<T>(res);
}

export async function downloadFile(path: string, filename?: string): Promise<void> {
  const makeHeaders = (): Record<string, string> => {
    const headers: Record<string, string> = {};
    const token = getToken();
    if (token) headers.Authorization = `Bearer ${token}`;
    return headers;
  };
  let res = await fetch(path, { headers: makeHeaders() });
  if (res.status === 401 && getRefreshToken() && (await refreshSession())) {
    res = await fetch(path, { headers: makeHeaders() });
  }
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
  refreshToken: string;
  user: User;
}

export async function logout(): Promise<void> {
  const refreshToken = getRefreshToken();
  const token = getToken();
  if (!refreshToken || !token) return;
  try {
    await fetch("/api/auth/logout", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken }),
    });
  } catch {
  }
}

export async function logoutAll(): Promise<void> {
  const token = getToken();
  if (!token) return;
  try {
    await fetch("/api/auth/logout-all", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
  }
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

export function getRequest(
  id: string
): Promise<{ request: PurchaseRequest; anomalies?: AnomalyWarning[] }> {
  return request<{ request: PurchaseRequest; anomalies?: AnomalyWarning[] }>(
    `/api/requests/${id}`
  );
}

export interface AuditEntry {
  id: string;
  actorId: string | null;
  actorEmail: string;
  action: string;
  entityType: string;
  entityId: string;
  details: Record<string, unknown> | null;
  createdAt: string;
}

export function getRequestAudit(id: string): Promise<{ audit: AuditEntry[] }> {
  return request<{ audit: AuditEntry[] }>(`/api/requests/${id}/audit`);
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
  formResponses?: Record<string, unknown> | null;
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
  quorumPending?: boolean;
  quorum?: number;
  approvalsCount?: number;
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

export type BulkDecision = "APPROVE" | "REJECT";

export interface BulkDecideResult {
  requestId: string;
  ok: boolean;
  error?: string;
}

export interface BulkDecideResponse {
  results: BulkDecideResult[];
}

export function bulkDecide(
  requestIds: string[],
  decision: BulkDecision,
  comment?: string
): Promise<BulkDecideResponse> {
  return request<BulkDecideResponse>("/api/approvals/bulk-decide", {
    body: {
      requestIds,
      decision,
      ...(comment ? { comment } : {}),
    },
  });
}

export interface RequestComment {
  id: string;
  body: string;
  createdAt: string;
  author: { id: string; name: string; email: string } | null;
}

export function getComments(id: string): Promise<{ comments: RequestComment[] }> {
  return request<{ comments: RequestComment[] }>(`/api/requests/${id}/comments`);
}

export function addComment(id: string, body: string): Promise<{ comment: RequestComment }> {
  return request<{ comment: RequestComment }>(`/api/requests/${id}/comments`, {
    body: { body },
  });
}

export function intake(description: string): Promise<{ result: IntakeResult }> {
  return request<{ result: IntakeResult }>("/api/intake", { body: { description } });
}

export async function chatWithAssistant(
  messages: ChatApiMessage[],
  timeoutMs = 30000
): Promise<string> {
  const payload = messages.slice(-20).map((m) => ({
    role: m.role,
    content: m.content.slice(0, 4000),
  }));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const data = await request<{ reply?: string }>("/api/chat", {
      body: { messages: payload },
      signal: controller.signal,
    });
    return typeof data?.reply === "string" ? data.reply : "";
  } finally {
    clearTimeout(timer);
  }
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
  monthlyLimitInr: number;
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

export interface OcrStatusResponse {
  ocrStatus: string | null;
  ocr: OcrData | null;
}

export interface OcrProcessingResponse {
  status: "processing";
}

export function runReceiptOcr(
  id: string
): Promise<OcrStatusResponse | OcrProcessingResponse> {
  return request<OcrStatusResponse | OcrProcessingResponse>(`/api/receipts/${id}/ocr`, {
    method: "POST",
  });
}

export function getReceiptOcr(id: string): Promise<OcrStatusResponse> {
  return request<OcrStatusResponse>(`/api/receipts/${id}/ocr`);
}

export function applyReceiptOcr(id: string): Promise<{ receipt: Receipt }> {
  return request<{ receipt: Receipt }>(`/api/receipts/${id}/ocr/apply`, {
    method: "POST",
    body: {},
  });
}

export interface RollupMonth {
  month: string;
  inr: number;
}

export interface RollupProject {
  projectId: string;
  totalInr: number;
  count: number;
  currentMonthInr: number;
  months: RollupMonth[];
}

export interface RollupResponse {
  projects: RollupProject[];
  totalInr: number;
  currentMonthInr: number;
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
  minAmountInr?: number | null,
  maxAmountInr?: number | null,
  formFields?: FormField[]
): Promise<{ template: ApprovalTemplate }> {
  return request<{ template: ApprovalTemplate }>("/api/admin/templates", {
    body: {
      name,
      requestType,
      approverIds,
      ...(minAmountInr !== null && minAmountInr !== undefined ? { minAmountInr } : {}),
      ...(maxAmountInr !== null && maxAmountInr !== undefined ? { maxAmountInr } : {}),
      ...(formFields !== undefined ? { formFields } : {}),
    },
  });
}

export function updateTemplate(
  id: string,
  body: { formFields: FormField[] }
): Promise<{ template: ApprovalTemplate; warnings?: string[] }> {
  return request<{ template: ApprovalTemplate; warnings?: string[] }>(
    `/api/admin/templates/${id}`,
    { method: "PATCH", body }
  );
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
  monthlyLimitInr: number
): Promise<{ policy: BudgetPolicy }> {
  return request<{ policy: BudgetPolicy }>("/api/admin/policies", {
    body: { department, category, monthlyLimitInr },
  });
}

export function deletePolicy(id: string): Promise<{ ok: boolean }> {
  return request<{ ok: boolean }>(`/api/admin/policies/${id}`, { method: "DELETE" });
}

export function getPolicyVersions(
  entityType: PolicyEntityType,
  entityId: string
): Promise<{ versions: PolicyVersion[] }> {
  const sp = new URLSearchParams({ entityType, entityId });
  return request<{ versions: PolicyVersion[] }>(
    `/api/admin/policy-versions?${sp.toString()}`
  );
}

export function listAdminProjects(): Promise<{ projects: ProjectBudget[] }> {
  return request<{ projects: ProjectBudget[] }>("/api/admin/projects");
}

export function createProject(
  projectId: string,
  name: string,
  monthlyLimitInr: number
): Promise<{ project: ProjectBudget }> {
  return request<{ project: ProjectBudget }>("/api/admin/projects", {
    body: { projectId, name, monthlyLimitInr },
  });
}

export function updateProject(
  projectId: string,
  body: { name: string; monthlyLimitInr: number }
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

export function updateRate(currency: string, rateToInr: number): Promise<{ rate: RateEntry }> {
  return request<{ rate: RateEntry }>(`/api/admin/rates/${currency}`, {
    method: "PUT",
    body: { rateToInr },
  });
}

export interface RatesSyncResult {
  updated: string[];
  skipped: string[];
  failed?: boolean;
}

export function syncRates(): Promise<RatesSyncResult> {
  return request<RatesSyncResult>("/api/admin/rates/sync", { body: {} });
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