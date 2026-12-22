import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { useNavigate } from "react-router-dom";
import {
  ApiError,
  chatWithAssistant,
  createRequest,
  errorMessage,
  formatMoney,
  intake,
} from "../lib/api";
import type { ChatApiMessage, IntakeResult } from "../lib/types";
import { Badge, Button, ErrorBanner, Input, Spinner } from "./ui";
import { useToast } from "./Toast";
import { useAuth } from "../context/AuthContext";

type Phase = "idle" | "parsing" | "thinking" | "confirming" | "submitting";
type Mode = "chat" | "intake";

interface ChatMessage {
  id: string;
  role: "user" | "bot";
  text?: string;
  card?: IntakeResult;
  stale?: boolean;
  tone?: "error" | "success" | "system";
  requestId?: string;
  requestTitle?: string;
  awaitingConfirm?: boolean;
}

const SUGGESTIONS = [
  "5 laptops for Engineering around ₹4,00,000 by Feb 20",
  "12 seats of design software subscription for 240 EUR",
  "Consulting retainer for Marketing, ₹4,00,000",
];

const INTAKE_MARKER_RE = /\[START_INTAKE\]/i;
const FILE_REQUEST_RE =
  /\b(file|raise|submit|create|start|place|make|begin)\s+(?:a|an|the|my|new|another|one)?\s*(?:purchase\s+|procurement\s+|buying\s+)?(?:request|requisition|order|procurement|po)\b/i;
const INTAKE_PROMPT =
  "Sure — describe what you need (what to request, quantity, budget, and deadline) and I'll draft the request for your review.";
const ASSISTANT_UNAVAILABLE =
  "The AI assistant is unavailable right now — you can still file a request with the File a request button, or retry.";
const ASSISTANT_RATE_LIMITED =
  "You're sending messages too quickly — wait a moment, then try again.";

function systemMessage(text: string): ChatMessage {
  return { id: crypto.randomUUID(), role: "bot", tone: "system", text };
}

const CHAT_SIZE_KEY = "pf-chat-size";
const CHAT_DEFAULT_WIDTH = 360;
const CHAT_DEFAULT_HEIGHT = 560;
const CHAT_MIN_WIDTH = 300;
const CHAT_MIN_HEIGHT = 380;

interface ChatSize {
  width: number;
  height: number;
}

function clampChatSize(width: number, height: number): ChatSize {
  const minWidth = Math.min(CHAT_MIN_WIDTH, window.innerWidth - 32);
  const minHeight = Math.min(CHAT_MIN_HEIGHT, window.innerHeight - 104);
  const maxWidth = Math.max(minWidth, window.innerWidth - 32);
  const maxHeight = Math.max(minHeight, window.innerHeight - 104);
  return {
    width: Math.round(Math.min(Math.max(width, minWidth), maxWidth)),
    height: Math.round(Math.min(Math.max(height, minHeight), maxHeight)),
  };
}

function loadChatSize(): ChatSize {
  try {
    const raw = localStorage.getItem(CHAT_SIZE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { width?: unknown; height?: unknown };
      if (typeof parsed.width === "number" && typeof parsed.height === "number") {
        return clampChatSize(parsed.width, parsed.height);
      }
    }
  } catch {
  }
  return clampChatSize(CHAT_DEFAULT_WIDTH, CHAT_DEFAULT_HEIGHT);
}

function chatErrorMessage(err: unknown): string {
  if (err instanceof ApiError && err.status === 429) return ASSISTANT_RATE_LIMITED;
  return ASSISTANT_UNAVAILABLE;
}

function toApiHistory(list: ChatMessage[]): ChatApiMessage[] {
  const relevant = list.filter(
    (m) => m.text && !m.card && !m.requestId && !m.awaitingConfirm && !m.tone
  );
  return relevant.slice(-10).map((m) => {
    const role: ChatApiMessage["role"] = m.role === "user" ? "user" : "assistant";
    return { role, content: (m.text ?? "").slice(0, 4000) };
  });
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  item(index: number): SpeechRecognitionAlternativeLike;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionResultListLike {
  length: number;
  item(index: number): SpeechRecognitionResultLike;
  [index: number]: SpeechRecognitionResultLike;
}

interface SpeechRecognitionResultEventLike extends Event {
  resultIndex: number;
  results: SpeechRecognitionResultListLike;
}

interface SpeechRecognitionErrorEventLike extends Event {
  error: string;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionResultEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

function getSpeechRecognitionCtor(): (new () => SpeechRecognitionLike) | undefined {
  if (typeof window === "undefined") return undefined;
  const w = window as unknown as Record<string, unknown>;
  const ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  return typeof ctor === "function" ? (ctor as new () => SpeechRecognitionLike) : undefined;
}

function greetingMessage(firstName: string): ChatMessage {
  return {
    id: crypto.randomUUID(),
    role: "bot",
    text: `Hi ${firstName}! Tell me what you need in plain language and I'll fill in the request.`,
  };
}

export function ChatAssistant() {
  const { user } = useAuth();
  const { success: toastSuccess } = useToast();
  const navigate = useNavigate();

  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [draftText, setDraftText] = useState("");
  const [pending, setPending] = useState<IntakeResult | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [mode, setMode] = useState<Mode>("chat");

  const listRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const baseInputRef = useRef("");
  const finalTranscriptRef = useRef("");
  const [isListening, setIsListening] = useState(false);
  const [chatSize, setChatSize] = useState<ChatSize>(() => loadChatSize());
  const speechSupported = getSpeechRecognitionCtor() !== undefined;
  const firstName = user?.name.trim().split(/\s+/)[0] || "there";
  const inputDisabled =
    phase === "parsing" || phase === "submitting" || phase === "thinking";

  useEffect(() => {
    if (!open) return;
    setMessages((prev) => (prev.length === 0 ? [greetingMessage(firstName)] : prev));
  }, [open, firstName]);

  useEffect(() => {
    if (!open) return;
    function handleEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, [open]);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, phase, open]);

  useEffect(() => {
    try {
      localStorage.setItem(CHAT_SIZE_KEY, JSON.stringify(chatSize));
    } catch {
    }
  }, [chatSize]);

  useEffect(() => {
    function handleWindowResize() {
      setChatSize((prev) => clampChatSize(prev.width, prev.height));
    }
    window.addEventListener("resize", handleWindowResize);
    return () => window.removeEventListener("resize", handleWindowResize);
  }, []);

  function startResize(event: ReactPointerEvent<HTMLElement>, axis: "x" | "y" | "xy") {
    event.preventDefault();
    const startX = event.clientX;
    const startY = event.clientY;
    const startWidth = chatSize.width;
    const startHeight = chatSize.height;
    document.body.style.userSelect = "none";
    function handleMove(ev: globalThis.PointerEvent) {
      const width =
        axis === "y" ? startWidth : startWidth + (startX - ev.clientX);
      const height =
        axis === "x" ? startHeight : startHeight + (startY - ev.clientY);
      setChatSize(clampChatSize(Math.round(width), Math.round(height)));
    }
    function handleUp() {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
      window.removeEventListener("pointercancel", handleUp);
      document.body.style.userSelect = "";
    }
    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
    window.addEventListener("pointercancel", handleUp);
  }

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.abort();
      } catch {
      }
      recognitionRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (open && !inputDisabled) return;
    if (!recognitionRef.current) return;
    try {
      recognitionRef.current.stop();
    } catch {
    }
    recognitionRef.current = null;
    setIsListening(false);
  }, [open, inputDisabled]);

  function stopListening() {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
      }
      recognitionRef.current = null;
    }
    setIsListening(false);
  }

  function toggleListening() {
    if (isListening) {
      stopListening();
      return;
    }
    if (inputDisabled) return;
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;
    baseInputRef.current = input;
    finalTranscriptRef.current = "";
    const recognition = new Ctor();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = typeof navigator !== "undefined" && navigator.language ? navigator.language : "en-US";
    recognition.onresult = (event) => {
      const interimParts: string[] = [];
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        const transcript = result[0]?.transcript ?? "";
        if (!transcript) continue;
        if (result.isFinal) {
          finalTranscriptRef.current = [finalTranscriptRef.current, transcript.trim()].filter(Boolean).join(" ");
        } else {
          interimParts.push(transcript.trim());
        }
      }
      const parts = [baseInputRef.current.trim(), finalTranscriptRef.current, interimParts.join(" ")].filter(Boolean);
      setInput(parts.join(" "));
    };
    recognition.onerror = () => {
      recognitionRef.current = null;
      setIsListening(false);
    };
    recognition.onend = () => {
      recognitionRef.current = null;
      setIsListening(false);
    };
    recognitionRef.current = recognition;
    try {
      recognition.start();
      setIsListening(true);
    } catch {
      recognitionRef.current = null;
      setIsListening(false);
    }
  }

  async function handleSend(raw?: string, forceIntake = false) {
    const text = (raw ?? input).trim();
    if (!text || phase === "parsing" || phase === "submitting" || phase === "thinking") return;
    if (raw === undefined) setInput("");
    if (forceIntake || mode === "intake") {
      await runIntakeSend(text);
      return;
    }
    if (FILE_REQUEST_RE.test(text)) {
      beginIntake(text);
      return;
    }
    await runChatSend(text);
  }

  function beginIntake(userText?: string) {
    setMode("intake");
    setMessages((prev) => [
      ...prev,
      ...(userText
        ? [{ id: crypto.randomUUID(), role: "user" as const, text: userText }]
        : []),
      { id: crypto.randomUUID(), role: "bot", text: INTAKE_PROMPT },
    ]);
  }

  function handleFileRequest() {
    if (phase !== "idle") return;
    beginIntake();
  }

  async function runIntakeSend(text: string, skipUserMessage = false) {
    const combined = pending ? `${draftText} ${text}`.trim() : text;
    setPhase("parsing");
    setMessages((prev) => [
      ...prev.map((m) => (m.awaitingConfirm ? { ...m, stale: true } : m)),
      ...(skipUserMessage ? [] : [{ id: crypto.randomUUID(), role: "user" as const, text }]),
    ]);
    try {
      const { result } = await intake(combined);
      setDraftText(combined);
      setPending(result);
      setPhase("idle");
      setMessages((prev) => [
        ...prev.map((m) => (m.card ? { ...m, stale: true } : m)),
        { id: crypto.randomUUID(), role: "bot", card: result },
      ]);
    } catch (e) {
      setPhase("idle");
      setMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: "bot",
          tone: "error",
          text: `${errorMessage(e)} Try rephrasing.`,
        },
      ]);
    }
  }

  async function runChatSend(text: string) {
    const history = toApiHistory([
      ...messages,
      { id: crypto.randomUUID(), role: "user", text },
    ]);
    setPhase("thinking");
    setMessages((prev) => [...prev, { id: crypto.randomUUID(), role: "user", text }]);
    try {
      const reply = await chatWithAssistant(history);
      const hasMarker = INTAKE_MARKER_RE.test(reply);
      const body = reply.replace(/\[START_INTAKE\]/gi, "").trim();
      setPhase("idle");
      if (hasMarker) {
        setMode("intake");
        setMessages((prev) => [
          ...prev,
          { id: crypto.randomUUID(), role: "bot", text: body || INTAKE_PROMPT },
        ]);
        setPending(null);
        setDraftText("");
        await runIntakeSend(text, true);
      } else if (!body) {
        setMessages((prev) => [...prev, systemMessage(ASSISTANT_UNAVAILABLE)]);
      } else {
        setMessages((prev) => [...prev, { id: crypto.randomUUID(), role: "bot", text: body }]);
      }
    } catch (e) {
      setPhase("idle");
      setMessages((prev) => [...prev, systemMessage(chatErrorMessage(e))]);
    }
  }

  function handleCardSubmit(m: ChatMessage) {
    const r = m.card;
    if (!r || m.stale || phase !== "idle") return;
    if (r.amount === null || r.type === "TRAVEL") return;
    const amount = r.amount;
    setPhase("confirming");
    setMessages((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        role: "bot",
        text: `Submit "${r.title}" — ${formatMoney(amount, r.currency ?? "INR")} for ${r.department}? Approval routing starts right away.`,
        card: r,
        awaitingConfirm: true,
      },
    ]);
  }

  function handleKeepEditing(m: ChatMessage) {
    setMessages((prev) => prev.map((x) => (x.id === m.id ? { ...x, stale: true } : x)));
    setPhase("idle");
  }

  async function handleSubmitConfirm(m: ChatMessage) {
    const r = m.card;
    if (!r || phase !== "confirming" || r.amount === null || r.type === "TRAVEL") return;
    setPhase("submitting");
    try {
      const { request } = await createRequest({
        type: r.type,
        title: r.title,
        description: r.description,
        amount: r.amount,
        currency: r.currency ?? "INR",
        quantity: r.quantity,
        deadline: r.deadline && /^\d{4}-\d{2}-\d{2}$/.test(r.deadline) ? r.deadline : null,
        department:
          r.department && r.department !== "General" && r.department.trim().length >= 2
            ? r.department
            : (user?.department ?? "General"),
      });
      toastSuccess("Request submitted");
      setPending(null);
      setDraftText("");
      setPhase("idle");
      setMode("chat");
      setMessages([
        greetingMessage(firstName),
        {
          id: crypto.randomUUID(),
          role: "bot",
          tone: "success",
          text: `Submitted! "${request.title}" is now pending approval.`,
          requestId: request.id,
          requestTitle: request.title,
        },
      ]);
    } catch (e) {
      setPhase("idle");
      setMessages((prev) => [
        ...prev.map((x) => (x.id === m.id ? { ...x, stale: true } : x)),
        { id: crypto.randomUUID(), role: "bot", tone: "error", text: errorMessage(e) },
      ]);
    }
  }

  function handleReview(m: ChatMessage) {
    if (!m.card) return;
    navigate("/requests/new", { state: { prefill: m.card } });
    setOpen(false);
  }

  function handleDiscard(m: ChatMessage) {
    setPending(null);
    setDraftText("");
    setPhase("idle");
    setMode("chat");
    setMessages((prev) => [
      ...prev.map((x) => (x.id === m.id || x.awaitingConfirm ? { ...x, stale: true } : x)),
      { id: crypto.randomUUID(), role: "bot", text: "Draft discarded. What else do you need?" },
    ]);
  }

  function handleViewRequest(m: ChatMessage) {
    if (!m.requestId) return;
    navigate(`/requests/${m.requestId}`);
    setOpen(false);
  }

  function handleOpenTravel() {
    navigate("/travel");
    setOpen(false);
  }

  function renderCardMessage(m: ChatMessage) {
    const r = m.card;
    if (!r) return null;
    const confidence = Math.round(r.confidence * 100);
    const isTravel = r.type === "TRAVEL";
    const missingAmount = r.amount === null;
    const busy = phase === "submitting" || phase === "parsing";
    return (
      <div className="w-full rounded-control border border-border bg-surface-sunken p-4">
        <div className="flex items-center justify-between gap-2">
          <Badge value={r.type} className="px-2! py-0.5! text-[11px]!" />
          <span className="text-[11px] font-medium text-ink-faint">{confidence}% match</span>
        </div>
        <p className="mt-2.5 text-sm font-semibold leading-snug text-ink">{r.title}</p>
        <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2.5">
          <div>
            <dt className="text-[11px] font-medium text-ink-faint">Amount</dt>
            <dd className="mt-0.5 text-sm text-ink">
              {r.amount !== null ? formatMoney(r.amount, r.currency ?? "INR") : "—"}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] font-medium text-ink-faint">Quantity</dt>
            <dd className="mt-0.5 text-sm text-ink">{r.quantity !== null ? r.quantity : "—"}</dd>
          </div>
          <div>
            <dt className="text-[11px] font-medium text-ink-faint">Department</dt>
            <dd className="mt-0.5 text-sm text-ink">{r.department || "—"}</dd>
          </div>
          <div>
            <dt className="text-[11px] font-medium text-ink-faint">Deadline</dt>
            <dd className="mt-0.5 text-sm text-ink">{r.deadline ?? "—"}</dd>
          </div>
        </dl>
        <div className="mt-3 h-1.5 w-full rounded-pill bg-border">
          <div className="h-full rounded-pill bg-accent" style={{ width: `${confidence}%` }} />
        </div>
        {r.matched.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {r.matched.slice(0, 6).map((token, i) => (
              <span
                key={`${token}-${i}`}
                className="rounded-pill bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent-strong"
              >
                {token}
              </span>
            ))}
          </div>
        )}
        {missingAmount && (
          <p className="mt-3 text-xs text-ink-muted">
            No amount found — tell me the budget (e.g. 'around 4k')
          </p>
        )}
        {isTravel && (
          <div className="mt-3 rounded-control border border-info/15 bg-info-soft px-3 py-2.5 text-xs text-info-strong">
            <p>Travel requests need trip details — use the Travel page.</p>
            <Button
              type="button"
              variant="secondary"
              className="mt-2 px-2.5! py-1.5! text-xs!"
              onClick={handleOpenTravel}
            >
              Open Travel page
            </Button>
          </div>
        )}
        {!m.stale && (
          <div className="mt-3.5 flex flex-wrap gap-2">
            <Button
              type="button"
              className="px-2.5! py-1.5! text-xs!"
              disabled={missingAmount || isTravel || busy}
              onClick={() => handleCardSubmit(m)}
            >
              Submit request
            </Button>
            <Button
              type="button"
              variant="secondary"
              className="px-2.5! py-1.5! text-xs!"
              disabled={busy}
              onClick={() => handleReview(m)}
            >
              Review in form
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="px-2.5! py-1.5! text-xs!"
              disabled={busy}
              onClick={() => handleDiscard(m)}
            >
              Discard
            </Button>
          </div>
        )}
      </div>
    );
  }

  const showSuggestions =
    messages.length === 1 && messages[0].role === "bot" && !pending && phase === "idle";

  return (
    <>
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open NSPay assistant"
          className="fixed bottom-6 right-6 z-40 flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br from-accent to-accent-strong text-white shadow-control transition-transform duration-150 hover:scale-105"
        >
          <svg
            className="h-6 w-6"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.7}
            aria-hidden="true"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"
            />
          </svg>
        </button>
      )}
      {open && (
        <aside
          role="dialog"
          aria-label="NSPay assistant"
          style={{ width: chatSize.width, height: chatSize.height }}
          className="animate-fade-up fixed bottom-5 right-4 z-50 flex flex-col overflow-hidden rounded-card border border-border bg-surface shadow-modal sm:right-6"
        >
          <div
            aria-hidden="true"
            onPointerDown={(e) => startResize(e, "y")}
            style={{ touchAction: "none" }}
            className="absolute inset-x-0 top-0 z-10 h-1.5 cursor-ns-resize transition-colors hover:bg-accent/40"
          />
          <div
            aria-hidden="true"
            onPointerDown={(e) => startResize(e, "x")}
            style={{ touchAction: "none" }}
            className="absolute inset-y-0 left-0 z-10 w-1.5 cursor-ew-resize transition-colors hover:bg-accent/40"
          />
          <div
            aria-hidden="true"
            onPointerDown={(e) => startResize(e, "xy")}
            style={{ touchAction: "none" }}
            className="absolute left-0 top-0 z-20 flex h-4 w-4 cursor-nwse-resize items-center justify-center text-ink-faint/60 transition-colors hover:text-accent"
          >
            <svg className="h-2.5 w-2.5" viewBox="0 0 10 10" fill="currentColor" aria-hidden="true">
              <circle cx="2" cy="8" r="1.1" />
              <circle cx="5" cy="5" r="1.1" />
              <circle cx="8" cy="2" r="1.1" />
            </svg>
          </div>
          <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-control bg-gradient-to-br from-accent to-accent-strong text-white shadow-control">
                <svg
                  className="h-4.5 w-4.5"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.7}
                  aria-hidden="true"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"
                  />
                </svg>
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-semibold tracking-[-0.01em] text-ink">
                  NSPay Assistant
                </h2>
                <p className="mt-0.5 truncate text-xs text-ink-muted">
                  Describe what you need — I'll fill the request
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close assistant"
              className="rounded-sm p-1.5 text-ink-faint transition-colors hover:bg-surface-sunken hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <svg
                className="h-4 w-4"
                viewBox="0 0 20 20"
                fill="none"
                stroke="currentColor"
                strokeWidth={1.8}
                aria-hidden="true"
              >
                <path strokeLinecap="round" d="m5 5 10 10M15 5 5 15" />
              </svg>
            </button>
          </div>
          <div ref={listRef} aria-live="polite" className="flex-1 space-y-3 overflow-y-auto p-4">
            {messages.map((m) => {
              if (m.role === "user") {
                return (
                  <div
                    key={m.id}
                    className="ml-auto max-w-[85%] rounded-2xl rounded-br-sm bg-accent px-3.5 py-2 text-sm text-white"
                  >
                    {m.text}
                  </div>
                );
              }
              if (m.awaitingConfirm) {
                return (
                  <div
                    key={m.id}
                    className="mr-auto max-w-[85%] rounded-2xl rounded-bl-sm border border-border bg-surface-sunken px-3.5 py-2 text-sm text-ink"
                  >
                    {m.text}
                    {!m.stale && (
                      <div className="mt-2.5 flex flex-wrap gap-2">
                        <Button
                          type="button"
                          className="px-2.5! py-1.5! text-xs!"
                          disabled={phase === "submitting"}
                          onClick={() => void handleSubmitConfirm(m)}
                        >
                          {phase === "submitting" ? (
                            <>
                              <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                              Submitting…
                            </>
                          ) : (
                            "Yes, submit"
                          )}
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          className="px-2.5! py-1.5! text-xs!"
                          disabled={phase === "submitting"}
                          onClick={() => handleKeepEditing(m)}
                        >
                          Keep editing
                        </Button>
                      </div>
                    )}
                  </div>
                );
              }
              if (m.card) {
                return <div key={m.id}>{renderCardMessage(m)}</div>;
              }
              if (m.tone === "system") {
                return (
                  <div
                    key={m.id}
                    className="mx-auto w-fit max-w-[92%] rounded-2xl border border-info/20 bg-info-soft px-3.5 py-2 text-center text-xs leading-relaxed text-info-strong"
                  >
                    {m.text}
                  </div>
                );
              }
              if (m.tone === "error") {
                return <ErrorBanner key={m.id} message={m.text ?? ""} />;
              }
              return (
                <div
                  key={m.id}
                  className={`mr-auto max-w-[85%] rounded-2xl rounded-bl-sm border px-3.5 py-2 text-sm ${
                    m.tone === "success"
                      ? "border-success/20 bg-success-soft text-success-strong"
                      : "border-border bg-surface-sunken text-ink"
                  }`}
                >
                  {m.text}
                  {m.requestId && (
                    <div className="mt-2.5">
                      <Button
                        type="button"
                        variant="secondary"
                        className="px-2.5! py-1.5! text-xs!"
                        onClick={() => handleViewRequest(m)}
                      >
                        View request
                      </Button>
                    </div>
                  )}
                </div>
              );
            })}
            {phase === "parsing" && (
              <div className="mr-auto flex w-fit items-center gap-2 rounded-2xl rounded-bl-sm border border-border bg-surface-sunken px-3.5 py-2 text-sm text-ink">
                <Spinner className="py-0! [&>div]:h-4! [&>div]:w-4!" />
                <span>Analyzing…</span>
              </div>
            )}
            {phase === "thinking" && (
              <div
                aria-label="Assistant is typing"
                className="mr-auto flex w-fit items-center gap-1 rounded-2xl rounded-bl-sm border border-border bg-surface-sunken px-4 py-3"
              >
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-ink-faint [animation-delay:-0.3s]" />
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-ink-faint [animation-delay:-0.15s]" />
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-ink-faint" />
              </div>
            )}
            {showSuggestions && (
              <div className="flex flex-wrap gap-2 pt-1">
                {SUGGESTIONS.map((s) => (
                  <Button
                    key={s}
                    type="button"
                    variant="secondary"
                    className="px-2.5! py-1.5! text-xs!"
                    onClick={() => void handleSend(s, true)}
                  >
                    {s}
                  </Button>
                ))}
              </div>
            )}
          </div>
          <div className="border-t border-border p-3">
            <Button
              type="button"
              variant="secondary"
              className="mb-2 w-full px-2.5! py-1.5! text-xs!"
              disabled={phase !== "idle"}
              onClick={handleFileRequest}
            >
              File a request
            </Button>
            <div className="flex items-center gap-2">
              <Input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void handleSend();
                  }
                }}
                placeholder="Describe what you need…"
                aria-label="Message NSPay assistant"
                autoFocus
                disabled={inputDisabled}
                className="px-3.5! py-2!"
              />
              {speechSupported && (
                <Button
                  type="button"
                  variant={isListening ? "primary" : "secondary"}
                  aria-label={isListening ? "Stop voice input" : "Start voice input"}
                  aria-pressed={isListening}
                  className="shrink-0 px-2.5! py-2!"
                  disabled={inputDisabled}
                  onClick={toggleListening}
                >
                  {isListening && <span className="h-2 w-2 animate-pulse rounded-full bg-white" />}
                  <svg
                    className={`h-4 w-4 ${isListening ? "animate-pulse" : ""}`}
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={1.8}
                    aria-hidden="true"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M12 18.75a6 6 0 0 0 6-6v-1.5m-6 7.5a6 6 0 0 1-6-6v-1.5m6 7.5v3.75m-3.75 0h7.5M12 15.75a3 3 0 0 1-3-3V6a3 3 0 1 1 6 0v6.75a3 3 0 0 1-3 3Z"
                    />
                  </svg>
                </Button>
              )}
              <Button
                type="button"
                aria-label="Send message"
                className="px-2.5! py-2!"
                disabled={inputDisabled}
                onClick={() => void handleSend()}
              >
                <svg
                  className="h-4 w-4"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.8}
                  aria-hidden="true"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M22 2 11 13M22 2 15 22l-4-9-9-4 20-7z"
                  />
                </svg>
              </Button>
            </div>
          </div>
        </aside>
      )}
    </>
  );
}