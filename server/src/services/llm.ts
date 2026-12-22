import { prisma } from "../lib/prisma.js";
import type { AuthUser } from "../middleware/auth.js";

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export type LlmErrorCode = "unreachable" | "timeout" | "api" | "config";

export class LlmError extends Error {
  constructor(public code: LlmErrorCode, message: string) {
    super(message);
    this.name = "LlmError";
  }
}

const DEFAULT_BASE_URL = "http://10.140.242.89/v1";
const DEFAULT_MODEL = "qwen3";
const TIMEOUT_MS = 30_000;

function requireConfig(name: "LLM_BASE_URL" | "LLM_MODEL", fallback: string): string {
  const raw = process.env[name];
  if (raw === undefined) return fallback;
  const value = raw.trim();
  if (!value) throw new LlmError("config", `${name} is not configured`);
  return value;
}

export async function chatCompletion(messages: ChatMessage[], systemPrompt: string): Promise<string> {
  const baseURL = requireConfig("LLM_BASE_URL", DEFAULT_BASE_URL);
  const model = requireConfig("LLM_MODEL", DEFAULT_MODEL);
  const apiKey = (process.env.LLM_API_KEY ?? "").trim();

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(`${baseURL.replace(/\/+$/, "")}/chat/completions`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model,
        messages: [{ role: "system", content: systemPrompt }, ...messages],
        temperature: 0.3,
      }),
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new LlmError("api", `LLM endpoint returned HTTP ${response.status}`);
    }
    const data = (await response.json()) as { choices?: Array<{ message?: { content?: unknown } }> };
    const content = data?.choices?.[0]?.message?.content;
    if (typeof content !== "string") {
      throw new LlmError("api", "LLM endpoint returned an unexpected response shape");
    }
    return content;
  } catch (err) {
    if (err instanceof LlmError) throw err;
    if (controller.signal.aborted || (err instanceof Error && err.name === "AbortError")) {
      throw new LlmError("timeout", "LLM endpoint timed out");
    }
    throw new LlmError("unreachable", "LLM endpoint is unreachable");
  } finally {
    clearTimeout(timer);
  }
}

export async function buildSystemPrompt(user: AuthUser): Promise<string> {
  const lines: string[] = [
    "You are the assistant for an internal procurement system. Answer briefly and helpfully about purchase requests, approvals, receipts, and budgets.",
    "Company rules:",
    "- Request categories: MATERIAL, SERVICE, TRAVEL, MISC.",
    "- Request statuses: DRAFT, PENDING, APPROVED, REJECTED, PAID, CANCELLED.",
    "- Requests pass through ordered approval steps; approvers can approve, reject, or skip a step.",
    "- Departments have monthly budget limits in INR. Requests projected above the limit are blocked; above 80% of the limit they receive a warning.",
    "- Amounts are normalized to INR (amountInr) with FX conversion for foreign currencies.",
    "",
    "Handling new requests:",
    "- When the user asks to create, file, raise, or submit a purchase or travel request, or provides request details such as item, quantity, amount, department, or deadline, reply with at most one short confirming sentence followed by the marker [START_INTAKE] on its own line.",
    "- The UI switches to a structured capture form on that marker and parses the user's message into a draft card automatically, so never build markdown tables of request fields and never ask field-by-field confirmation questions for new requests.",
    "- For questions about existing requests, budgets, approvals, or receipts, answer normally from the context below.",
    "",
    `Current user: ${user.name} (role: ${user.role}).`,
  ];

  let extra: string[] = [];
  try {
    const recent = await prisma.purchaseRequest.findMany({
      where: { createdById: user.id },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: { title: true, status: true, amountInr: true, createdAt: true },
    });
    if (recent.length > 0) {
      extra.push("", "Their recent requests:");
      for (const r of recent) {
        const date = new Date(r.createdAt).toISOString().slice(0, 10);
        extra.push(`- ${r.title} | ${r.status} | INR ${Number(r.amountInr ?? 0)} | ${date}`);
      }
    }
    if (user.role === "APPROVER" || user.role === "ADMIN") {
      const pending = await prisma.approvalStep.count({ where: { approverId: user.id, status: "PENDING" } });
      extra.push(`Pending approvals assigned to this user: ${pending}.`);
    }
    const policies = await prisma.budgetPolicy.findMany({
      where: { isActive: true },
      orderBy: { department: "asc" },
      select: { department: true, category: true, monthlyLimitInr: true },
    });
    if (policies.length > 0) {
      extra.push("", "Budget policies (monthly limits in INR):");
      for (const p of policies) {
        const scope = p.category ? `${p.department} / ${p.category}` : p.department;
        extra.push(`- ${scope}: INR ${Number(p.monthlyLimitInr)}`);
      }
    }
  } catch {
    extra = [];
  }

  return [...lines, ...extra].join("\n");
}