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

export interface ApprovalStep {
  id: string;
  stepOrder: number;
  status: StepStatus;
  comment: string | null;
  decidedAt: string | null;
  approver: ApproverRef;
  template: { id: string; name: string } | null;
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
}

export interface Reimbursement {
  id: string;
  amount: number;
  currency: string;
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
  travelRequest?: TravelRequest | null;
  receipts?: Receipt[];
  myStepOrder?: number | null;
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

export interface ApprovalTemplate {
  id: string;
  name: string;
  requestType: RequestType;
  isActive: boolean;
  minAmountUsd: number | null;
  maxAmountUsd: number | null;
  createdAt: string;
  steps: TemplateStep[];
}

export interface BudgetPolicy {
  id: string;
  department: string;
  category: RequestType | null;
  monthlyLimitUsd: number;
  isActive: boolean;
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
  monthlyLimitUsd: number;
  isActive: boolean;
}

export interface RateEntry {
  currency: string;
  rateToUsd: number;
  updatedAt: string;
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
  companyPaidUsd: number;
  employeePaidUsd: number;
}

export interface SpendReport {
  companyPaidUsd: number;
  employeePaidUsd: number;
  approvedAwaitingUsd: number;
  pendingUsd: number;
  travel: {
    estimatedUsd: number;
    actualUsd: number;
    variancePct: number | null;
  };
  months: SpendReportMonth[];
}