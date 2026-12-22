import { Router } from "express";
import { z } from "zod";
import { AppError } from "../lib/errors.js";
import { requireAuth } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { buildSystemPrompt, chatCompletion, LlmError, type ChatMessage } from "../services/llm.js";

const router = Router();

const windows = new Map<string, { count: number; resetAt: number }>();

function rateLimit(req: import("express").Request, _res: import("express").Response, next: import("express").NextFunction): void {
  const userId = req.user?.id ?? "unknown";
  const now = Date.now();
  const entry = windows.get(userId);
  if (!entry || now > entry.resetAt) {
    windows.set(userId, { count: 1, resetAt: now + 15 * 60_000 });
    return next();
  }
  entry.count += 1;
  if (entry.count > 20) return next(new AppError(429, "Too many chat requests, try again later"));
  next();
}

const chatSchema = z.object({
  body: z.object({
    messages: z
      .array(
        z.object({
          role: z.enum(["user", "assistant"]),
          content: z.string().min(1).max(4000),
        })
      )
      .min(1)
      .max(20)
      .refine((messages) => messages[messages.length - 1]?.role === "user", {
        message: "The last message must have role 'user'",
      }),
  }),
});

const LLM_ERROR_MESSAGES: Record<LlmError["code"], string> = {
  unreachable: "LLM service is unreachable",
  timeout: "LLM service timed out",
  api: "LLM service returned an error",
  config: "LLM service is not configured",
};

router.post("/", requireAuth, rateLimit, validate(chatSchema), async (req, res, next) => {
  try {
    const { messages } = (req.validated as { body: { messages: ChatMessage[] } }).body;
    const systemPrompt = await buildSystemPrompt(req.user!);
    try {
      const reply = await chatCompletion(messages, systemPrompt);
      res.json({ reply: reply.trim().slice(0, 8000) });
    } catch (err) {
      if (err instanceof LlmError) throw new AppError(502, LLM_ERROR_MESSAGES[err.code]);
      throw err;
    }
  } catch (err) {
    next(err);
  }
});

export default router;