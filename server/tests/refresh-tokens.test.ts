import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../src/lib/prisma.js", () => ({
  prisma: {
    refreshToken: {
      create: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
  },
}));

import {
  generateRefreshToken,
  hashToken,
  issueRefreshToken,
  rotateRefreshToken,
  revokeRefreshToken,
  revokeAllForUser,
  REFRESH_TOKEN_TTL_MS,
} from "../src/lib/refreshTokens.js";
import { prisma } from "../src/lib/prisma.js";
import { AppError } from "../src/lib/errors.js";

beforeEach(() => {
  vi.mocked(prisma.refreshToken.create).mockReset().mockResolvedValue({} as never);
  vi.mocked(prisma.refreshToken.findUnique).mockReset();
  vi.mocked(prisma.refreshToken.update).mockReset().mockResolvedValue({} as never);
  vi.mocked(prisma.refreshToken.updateMany).mockReset().mockResolvedValue({ count: 1 } as never);
});

async function expectInvalidRefreshToken(promise: Promise<unknown>): Promise<void> {
  try {
    await promise;
  } catch (e) {
    expect(e).toBeInstanceOf(AppError);
    expect((e as AppError).status).toBe(401);
    expect((e as AppError).message).toBe("Invalid or expired refresh token");
    return;
  }
  throw new Error("expected rotateRefreshToken to throw");
}

function tokenRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "token-1",
    userId: "user-1",
    tokenHash: hashToken("raw-token"),
    expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
    revokedAt: null,
    createdAt: new Date(),
    ...overrides,
  };
}

describe("hashToken", () => {
  it("is deterministic for the same input", () => {
    expect(hashToken("raw-token")).toBe(hashToken("raw-token"));
  });

  it("produces a 64-character hex digest that differs for different inputs", () => {
    expect(hashToken("test")).toBe("9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08");
    expect(hashToken("a")).not.toBe(hashToken("b"));
    expect(hashToken("raw-token")).toMatch(/^[a-f0-9]{64}$/);
  });
});

describe("generateRefreshToken", () => {
  it("returns a 64-character hex string", () => {
    const token = generateRefreshToken();
    expect(token).toMatch(/^[a-f0-9]{64}$/);
  });

  it("returns unique tokens", () => {
    expect(generateRefreshToken()).not.toBe(generateRefreshToken());
  });
});

describe("REFRESH_TOKEN_TTL_MS", () => {
  it("is seven days in milliseconds", () => {
    expect(REFRESH_TOKEN_TTL_MS).toBe(7 * 24 * 60 * 60 * 1000);
  });
});

describe("issueRefreshToken", () => {
  it("stores only the hash with an expiry seven days out and returns the raw token", async () => {
    const before = Date.now();
    const raw = await issueRefreshToken("user-1");
    const after = Date.now();

    expect(raw).toMatch(/^[a-f0-9]{64}$/);
    expect(prisma.refreshToken.create).toHaveBeenCalledTimes(1);
    const call = vi.mocked(prisma.refreshToken.create).mock.calls[0]![0] as {
      data: { userId: string; tokenHash: string; expiresAt: Date };
    };
    expect(call.data.userId).toBe("user-1");
    expect(call.data.tokenHash).toBe(hashToken(raw));
    expect(call.data.tokenHash).not.toBe(raw);
    expect(call.data.expiresAt.getTime()).toBeGreaterThanOrEqual(before + REFRESH_TOKEN_TTL_MS);
    expect(call.data.expiresAt.getTime()).toBeLessThanOrEqual(after + REFRESH_TOKEN_TTL_MS);
  });
});

describe("rotateRefreshToken", () => {
  it("revokes the old row and issues a new token for the same user", async () => {
    vi.mocked(prisma.refreshToken.findUnique).mockResolvedValue(tokenRow() as never);

    const result = await rotateRefreshToken("raw-token");

    expect(prisma.refreshToken.findUnique).toHaveBeenCalledWith({ where: { tokenHash: hashToken("raw-token") } });
    expect(prisma.refreshToken.update).toHaveBeenCalledTimes(1);
    expect(prisma.refreshToken.update).toHaveBeenCalledWith({
      where: { id: "token-1" },
      data: { revokedAt: expect.any(Date) },
    });
    expect(prisma.refreshToken.create).toHaveBeenCalledTimes(1);
    expect(result.refreshToken).toMatch(/^[a-f0-9]{64}$/);
    expect(result.refreshToken).not.toBe("raw-token");
    expect(result.userId).toBe("user-1");
    const createCall = vi.mocked(prisma.refreshToken.create).mock.calls[0]![0] as {
      data: { userId: string; tokenHash: string };
    };
    expect(createCall.data.userId).toBe("user-1");
    expect(createCall.data.tokenHash).toBe(hashToken(result.refreshToken));
  });

  it("rejects an unknown token", async () => {
    vi.mocked(prisma.refreshToken.findUnique).mockResolvedValue(null as never);
    await expectInvalidRefreshToken(rotateRefreshToken("unknown-token"));
    expect(prisma.refreshToken.update).not.toHaveBeenCalled();
    expect(prisma.refreshToken.create).not.toHaveBeenCalled();
  });

  it("rejects an expired token", async () => {
    vi.mocked(prisma.refreshToken.findUnique).mockResolvedValue(
      tokenRow({ expiresAt: new Date(Date.now() - 1000) }) as never
    );
    await expectInvalidRefreshToken(rotateRefreshToken("raw-token"));
    expect(prisma.refreshToken.update).not.toHaveBeenCalled();
    expect(prisma.refreshToken.create).not.toHaveBeenCalled();
  });

  it("rejects a revoked token", async () => {
    vi.mocked(prisma.refreshToken.findUnique).mockResolvedValue(
      tokenRow({ revokedAt: new Date() }) as never
    );
    await expectInvalidRefreshToken(rotateRefreshToken("raw-token"));
    expect(prisma.refreshToken.update).not.toHaveBeenCalled();
    expect(prisma.refreshToken.create).not.toHaveBeenCalled();
  });
});

describe("revokeRefreshToken", () => {
  it("revokes the token identified by its hash", async () => {
    await revokeRefreshToken("raw-token");
    expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { tokenHash: hashToken("raw-token"), revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
  });

  it("is idempotent when no unrevoked row matches", async () => {
    vi.mocked(prisma.refreshToken.updateMany).mockResolvedValue({ count: 0 } as never);
    await expect(revokeRefreshToken("unknown-token")).resolves.toBeUndefined();
  });
});

describe("revokeAllForUser", () => {
  it("revokes all unrevoked tokens for the user", async () => {
    await revokeAllForUser("user-1");
    expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { userId: "user-1", revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
  });
});
