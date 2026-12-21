import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("../src/lib/prisma.js", () => ({
  prisma: {
    auditLog: {
      create: vi.fn(),
    },
  },
}));

import { recordAudit } from "../src/services/audit.js";
import { prisma } from "../src/lib/prisma.js";

const actor = { id: "user-1", email: "ada@nspay.dev" };

beforeEach(() => {
  vi.mocked(prisma.auditLog.create).mockReset();
  vi.mocked(prisma.auditLog.create).mockResolvedValue({} as never);
});

describe("recordAudit", () => {
  it("inserts an entry with actor, action, entity and details", async () => {
    await recordAudit(actor, "request.created", "PurchaseRequest", "req-1", {
      title: "Office chairs",
      status: "PENDING",
    });

    expect(prisma.auditLog.create).toHaveBeenCalledTimes(1);
    expect(prisma.auditLog.create).toHaveBeenCalledWith({
      data: {
        actorId: "user-1",
        actorEmail: "ada@nspay.dev",
        action: "request.created",
        entityType: "PurchaseRequest",
        entityId: "req-1",
        details: { title: "Office chairs", status: "PENDING" },
      },
    });
  });

  it("omits details when not provided", async () => {
    await recordAudit(actor, "approval.approved", "PurchaseRequest", "req-1");

    expect(prisma.auditLog.create).toHaveBeenCalledWith({
      data: {
        actorId: "user-1",
        actorEmail: "ada@nspay.dev",
        action: "approval.approved",
        entityType: "PurchaseRequest",
        entityId: "req-1",
      },
    });
  });

  it("records a null actor with the email from details", async () => {
    await recordAudit(null, "auth.login.failed", "Auth", "ghost@nspay.dev", {
      email: "ghost@nspay.dev",
      reason: "user_not_found",
    });

    expect(prisma.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actorId: null,
        actorEmail: "ghost@nspay.dev",
        action: "auth.login.failed",
        entityType: "Auth",
        entityId: "ghost@nspay.dev",
      }),
    });
  });

  it("falls back to unknown actorEmail for a null actor without an email", async () => {
    await recordAudit(null, "auth.login.failed", "Auth", "unknown");

    expect(prisma.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ actorId: null, actorEmail: "unknown" }),
    });
  });

  it("swallows rejected inserts instead of throwing", async () => {
    vi.mocked(prisma.auditLog.create).mockRejectedValue(new Error("table missing"));

    await expect(
      recordAudit(actor, "request.created", "PurchaseRequest", "req-1")
    ).resolves.toBeUndefined();
  });

  it("swallows synchronous insert errors instead of throwing", async () => {
    vi.mocked(prisma.auditLog.create).mockImplementation(() => {
      throw new Error("boom");
    });

    await expect(
      recordAudit(actor, "request.created", "PurchaseRequest", "req-1")
    ).resolves.toBeUndefined();
  });
});
