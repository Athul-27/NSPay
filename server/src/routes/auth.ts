import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { AppError } from "../lib/errors.js";
import { signToken, requireAuth } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { recordAudit } from "../services/audit.js";
import { issueRefreshToken, rotateRefreshToken, revokeRefreshToken, revokeAllForUser } from "../lib/refreshTokens.js";

const router = Router();

const attempts = new Map<string, { count: number; resetAt: number }>();

function rateLimit(req: import("express").Request, _res: import("express").Response, next: import("express").NextFunction): void {
  const ip = req.ip ?? "unknown";
  const now = Date.now();
  const entry = attempts.get(ip);
  if (!entry || now > entry.resetAt) {
    attempts.set(ip, { count: 1, resetAt: now + 15 * 60_000 });
    return next();
  }
  entry.count += 1;
  if (entry.count > 30) return next(new AppError(429, "Too many attempts, try again later"));
  next();
}

const publicUser = (u: { id: string; name: string; email: string; role: string; department: string | null }) => ({
  id: u.id,
  name: u.name,
  email: u.email,
  role: u.role,
  department: u.department,
});

const registerSchema = z.object({
  body: z.object({
    name: z.string().min(2).max(80),
    email: z.string().email(),
    password: z.string().min(8).max(128),
    department: z.string().max(80).optional(),
  }),
});

const loginSchema = z.object({
  body: z.object({
    email: z.string().email(),
    password: z.string().min(1),
  }),
});

const refreshSchema = z.object({
  body: z.object({
    refreshToken: z.string().min(1),
  }),
});

router.post("/register", rateLimit, validate(registerSchema), async (req, res, next) => {
  try {
    const { name, email, password, department } = (req.validated as { body: z.infer<typeof registerSchema>["body"] }).body;
    const existing = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
    if (existing) throw new AppError(409, "Email already registered");
    const passwordHash = await bcrypt.hash(password, 10);
    const user = await prisma.user.create({
      data: { name, email: email.toLowerCase(), passwordHash, department: department ?? null },
    });
    await recordAudit({ id: user.id, email: user.email }, "auth.registered", "Auth", user.id, {
      email: user.email,
      department: user.department,
      role: user.role,
    });
    const authUser = { id: user.id, role: user.role as "REQUESTER", name: user.name, email: user.email };
    const refreshToken = await issueRefreshToken(user.id);
    res.status(201).json({ token: signToken(authUser), refreshToken, user: publicUser(user) });
  } catch (e) {
    next(e);
  }
});

router.post("/login", rateLimit, validate(loginSchema), async (req, res, next) => {
  try {
    const { email, password } = (req.validated as { body: z.infer<typeof loginSchema>["body"] }).body;
    const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
    if (!user) {
      await recordAudit(null, "auth.login.failed", "Auth", email.toLowerCase(), {
        email: email.toLowerCase(),
        reason: "user_not_found",
      });
      throw new AppError(401, "Invalid email or password");
    }
    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) {
      await recordAudit(null, "auth.login.failed", "Auth", email.toLowerCase(), {
        email: email.toLowerCase(),
        reason: "invalid_password",
      });
      throw new AppError(401, "Invalid email or password");
    }
    await recordAudit({ id: user.id, email: user.email }, "auth.login.succeeded", "Auth", user.id, {
      email: user.email,
    });
    const authUser = { id: user.id, role: user.role as "REQUESTER" | "APPROVER" | "ADMIN", name: user.name, email: user.email };
    const refreshToken = await issueRefreshToken(user.id);
    res.json({ token: signToken(authUser), refreshToken, user: publicUser(user) });
  } catch (e) {
    next(e);
  }
});

router.post("/refresh", validate(refreshSchema), async (req, res, next) => {
  try {
    const { refreshToken } = (req.validated as { body: z.infer<typeof refreshSchema>["body"] }).body;
    const rotated = await rotateRefreshToken(refreshToken);
    const user = await prisma.user.findUnique({ where: { id: rotated.userId } });
    if (!user) throw new AppError(404, "User not found");
    const authUser = { id: user.id, role: user.role as "REQUESTER" | "APPROVER" | "ADMIN", name: user.name, email: user.email };
    res.json({ token: signToken(authUser), refreshToken: rotated.refreshToken });
  } catch (e) {
    next(e);
  }
});

router.post("/logout", requireAuth, validate(refreshSchema), async (req, res, next) => {
  try {
    const { refreshToken } = (req.validated as { body: z.infer<typeof refreshSchema>["body"] }).body;
    await revokeRefreshToken(refreshToken);
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});

router.post("/logout-all", requireAuth, async (req, res, next) => {
  try {
    await revokeAllForUser(req.user!.id);
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});

router.get("/me", requireAuth, async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
    if (!user) throw new AppError(404, "User not found");
    res.json({ user: publicUser(user) });
  } catch (e) {
    next(e);
  }
});

export default router;