import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { AppError } from "../lib/errors.js";
import { signToken, requireAuth } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";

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

router.post("/register", rateLimit, validate(registerSchema), async (req, res, next) => {
  try {
    const { name, email, password, department } = (req.validated as { body: z.infer<typeof registerSchema>["body"] }).body;
    const existing = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
    if (existing) throw new AppError(409, "Email already registered");
    const passwordHash = await bcrypt.hash(password, 10);
    const user = await prisma.user.create({
      data: { name, email: email.toLowerCase(), passwordHash, department: department ?? null },
    });
    const authUser = { id: user.id, role: user.role as "REQUESTER", name: user.name, email: user.email };
    res.status(201).json({ token: signToken(authUser), user: publicUser(user) });
  } catch (e) {
    next(e);
  }
});

router.post("/login", rateLimit, validate(loginSchema), async (req, res, next) => {
  try {
    const { email, password } = (req.validated as { body: z.infer<typeof loginSchema>["body"] }).body;
    const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
    if (!user) throw new AppError(401, "Invalid email or password");
    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) throw new AppError(401, "Invalid email or password");
    const authUser = { id: user.id, role: user.role as "REQUESTER" | "APPROVER" | "ADMIN", name: user.name, email: user.email };
    res.json({ token: signToken(authUser), user: publicUser(user) });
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