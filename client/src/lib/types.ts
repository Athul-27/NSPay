export type Role = "REQUESTER" | "APPROVER" | "ADMIN";
export type RequestType = "MATERIAL" | "SERVICE" | "TRAVEL" | "MISC";
export type RequestStatus = "DRAFT" | "PENDING" | "APPROVED" | "REJECTED" | "PAID" | "CANCELLED";
export type ReceiptCategory = "FLIGHT" | "HOTEL" | "FOOD" | "LOCAL_TRANSPORT" | "OTHER";
export type StepStatus = "PENDING" | "APPROVED" | "REJECTED" | "SKIPPED";
export type ReimbStatus = "SUBMITTED" | "APPROVED" | "REJECTED" | "PAID";

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  department: string | null;
}

export interface AdminUser extends User {
  createdAt: string;
}

export interface UserSummary {
  id: string;
  name: string;
  email?: string;
  department?: string | null;
}

export interface ApproverRef {
  id: string;
  name: string;
}

export interface StepDecision {
  id: string | null;
  stepId: string | null;
  approverId: string | null;
  approverName: string | null;
  decision: string;
  comment: string | null;
  decidedAt: string | null;
}

export interface ApprovalStep {
  id: string;
  stepOrder: number;
  status: StepStatus;
  comment: string | null;
  decidedAt: string | null;
  dueAt?: string | null;
  overdue?: boolean;
  quorum?: number;
  approvalsCount?: number;
  decisions?: StepDecision[];
  approver: ApproverRef;
  template: { id: string; name: string } | null;
}

export type OcrStatus = "pending" | "done" | "failed";

export interface OcrParsed {
  amount?: number | null;
  currency?: string | null;
  date?: string | null;
  vendor?: string | null;
}

export interface OcrData {
  rawText?: string;
  parsed?: OcrParsed | null;
  engine?: string;
  confidence?: number | null;
  error?: string;
}

export interface Receipt {
  id: string;
  vendor: string;
  amount: number;
  currency: string;
  date: string;
  category: ReceiptCategory;
  reimbursementId: string | null;
  requestId: string | null;
  ocrStatus?: string | null;
  ocrData?: OcrData | null;
}

export interface Reimbursement {
  id: string;
  amount: number;
  currency: string;
  amountInr?: number | null;
  fxRateToInr?: number | null;
  status: ReimbStatus;
  submittedAt: string;
  requester: ApproverRef;
  travelRequest: {
    id: string;
    request: { id: string; title: string; status: RequestStatus };
  };
  receipts: Receipt[];
}

export interface DuplicatePair {
  a: Receipt & { reimbursement?: { id: string; requesterId: string } };
  b: Receipt & { reimbursement?: { id: string; requesterId: string } };
}

export interface DuplicateWarning {
  receipt: string;
  duplicateOf: { vendor: string; amount: number; date: string };
}

export interface AnomalyWarning {
  code: string;
  severity: "info" | "warn";
  message: string;
}

export interface TravelRequest {
  id: string;
  requestId: string;
  origin: string;
  destination: string;
  domestic: boolean;
  departDate: string;
  returnDate: string;
  travelers: number;
  estimatedCost: number | null;
  currency: string;
  estimatedCostInr?: number | null;
  fxRateToInr?: number | null;
  passportNumber: string | null;
  visaRequired: boolean;
  reimbursements?: Reimbursement[];
}

export interface PurchaseRequest {
  id: string;
  type: RequestType;
  title: string;
  description: string;
  amount: number;
  currency: string;
  amountInr?: number | null;
  fxRateToInr?: number | null;
  quantity?: number | null;
  deadline?: string | null;
  projectId: string | null;
  department: string;
  status: RequestStatus;
  budgetWarning: string | null;
  createdAt: string;
  updatedAt: string;
  createdBy: UserSummary;
  approvalSteps: ApprovalStep[];
  formResponses?: Record<string, unknown> | null;
  travelRequest?: TravelRequest | null;
  receipts?: Receipt[];
  myStepOrder?: number | null;
  dueAt?: string | null;
  overdue?: boolean;
}

export interface Notification {
  id: string;
  userId: string;
  type: string;
  title: string;
  message: string;
  read: boolean;
  createdAt: string;
}

export type ChatApiRole = "user" | "assistant";

export interface ChatApiMessage {
  role: ChatApiRole;
  content: string;
}

export interface IntakeResult {
  type: RequestType;
  title: string;
  description: string;
  department: string;
  amount: number | null;
  currency: string | null;
  quantity: number | null;
  deadline: string | null;
  travel: { origin: string | null; destination: string | null; domestic: boolean | null };
  confidence: number;
  matched: string[];
}

export interface TemplateStep {
  id: string;
  stepOrder: number;
  approver: { id: string; name: string; email: string };
}

export type FormFieldType = "text" | "number" | "select" | "date";

export interface FormField {
  key: string;
  label: string;
  type: FormFieldType;
  required: boolean;
  options?: string[];
}

export interface ApprovalTemplate {
  id: string;
  name: string;
  requestType: RequestType;
  isActive: boolean;
  quorum?: number;
  minAmountInr: number | null;
  maxAmountInr: number | null;
  createdAt: string;
  steps: TemplateStep[];
  formFields?: FormField[] | null;
}

export interface BudgetPolicy {
  id: string;
  department: string;
  category: RequestType | null;
  monthlyLimitInr: number;
  isActive: boolean;
}

export type PolicyEntityType = "ApprovalTemplate" | "BudgetPolicy";

export interface PolicyVersion {
  id: string;
  entityType: PolicyEntityType;
  entityId: string;
  snapshot: Record<string, unknown>;
  changedAt: string;
  changedBy: { id: string; name: string; email: string } | null;
}

export interface ListParams {
  type?: RequestType;
  status?: RequestStatus;
  department?: string;
  currency?: string;
  from?: string;
  to?: string;
  q?: string;
}

export interface ProjectBudget {
  projectId: string;
  name: string;
  monthlyLimitInr: number;
  isActive: boolean;
}

export interface RateEntry {
  currency: string;
  rateToInr: number;
  updatedAt: string;
  lastSyncedAt: string | null;
  source: "manual" | "api" | null;
}

export interface DuplicateRequestWarning {
  id: string;
  title: string;
  amount: number;
  currency: string;
  createdAt: string;
  createdByName: string;
}

export interface SpendReportMonth {
  month: string;
  companyPaidInr: number;
  employeePaidInr: number;
}

export interface SpendReport {
  companyPaidInr: number;
  employeePaidInr: number;
  approvedAwaitingInr: number;
  pendingInr: number;
  travel: {
    estimatedInr: number;
    actualInr: number;
    variancePct: number | null;
  };
  months: SpendReportMonth[];
}

export interface BudgetVerdict {
  allowed: boolean;
  warning: string | null;
  monthlySpendInr: number;
  additionInr: number;
  limitInr: number | null;
}