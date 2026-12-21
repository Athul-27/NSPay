import { createHash, randomBytes } from "node:crypto";
import { prisma } from "./prisma.js";
import { AppError } from "./errors.js";

export const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function generateRefreshToken(): string {
  return randomBytes(32).toString("hex");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function issueRefreshToken(userId: string): Promise<string> {
  const token = generateRefreshToken();
  await prisma.refreshToken.create({
    data: {
      userId,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
    },
  });
  return token;
}

export async function rotateRefreshToken(rawToken: string): Promise<{ refreshToken: string; userId: string }> {
  const existing = await prisma.refreshToken.findUnique({ where: { tokenHash: hashToken(rawToken) } });
  if (!existing || existing.revokedAt != null || new Date(existing.expiresAt).getTime() <= Date.now()) {
    throw new AppError(401, "Invalid or expired refresh token");
  }
  await prisma.refreshToken.update({ where: { id: existing.id }, data: { revokedAt: new Date() } });
  const refreshToken = await issueRefreshToken(existing.userId);
  return { refreshToken, userId: existing.userId };
}

export async function revokeRefreshToken(rawToken: string): Promise<void> {
  await prisma.refreshToken.updateMany({
    where: { tokenHash: hashToken(rawToken), revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function revokeAllForUser(userId: string): Promise<void> {
  await prisma.refreshToken.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}
