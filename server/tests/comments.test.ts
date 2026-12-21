import { describe, it, expect, beforeEach, vi } from "vitest";
import express from "express";
import request from "supertest";

vi.mock("../src/lib/prisma.js", () => ({
  prisma: {
    purchaseRequest: {
      findUnique: vi.fn(),
    },
    comment: {
      findMany: vi.fn(),
      create: vi.fn(),
    },
    auditLog: {
      create: vi.fn(),
    },
  },
}));

import commentRoutes from "../src/routes/comments.js";
import { prisma } from "../src/lib/prisma.js";
import { signToken } from "../src/middleware/auth.js";
import { errorHandler } from "../src/middleware/error.js";

const app = express();
app.use(express.json());
app.use("/api/requests", commentRoutes);
app.use(errorHandler);

const ownerToken = signToken({
  id: "requester-1",
  role: "REQUESTER",
  name: "Rex",
  email: "rex@nspay.dev",
});
const outsiderToken = signToken({
  id: "requester-2",
  role: "REQUESTER",
  name: "Ora",
  email: "ora@nspay.dev",
});
const approverToken = signToken({
  id: "approver-1",
  role: "APPROVER",
  name: "Ann",
  email: "ann@nspay.dev",
});
const adminToken = signToken({
  id: "admin-1",
  role: "ADMIN",
  name: "Ada",
  email: "ada@nspay.dev",
});

function requestRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "req-1",
    createdById: "requester-1",
    approvalSteps: [{ approverId: "approver-1" }],
    ...overrides,
  };
}

function commentRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "comment-1",
    requestId: "req-1",
    authorId: "requester-1",
    body: "Please review the totals",
    createdAt: new Date("2026-12-21T10:00:00.000Z"),
    updatedAt: new Date("2026-12-21T10:00:00.000Z"),
    author: { id: "requester-1", name: "Rex", email: "rex@nspay.dev" },
    ...overrides,
  };
}

beforeEach(() => {
  vi.mocked(prisma.purchaseRequest.findUnique).mockReset();
  vi.mocked(prisma.comment.findMany).mockReset();
  vi.mocked(prisma.comment.create).mockReset();
  vi.mocked(prisma.auditLog.create).mockReset();
  vi.mocked(prisma.auditLog.create).mockResolvedValue({} as never);
});

describe("GET /api/requests/:id/comments", () => {
  it("returns 403 for a user who is not the requester, a step approver, or an admin", async () => {
    vi.mocked(prisma.purchaseRequest.findUnique).mockResolvedValue(requestRow() as never);

    const res = await request(app)
      .get("/api/requests/req-1/comments")
      .set("Authorization", `Bearer ${outsiderToken}`);

    expect(res.status).toBe(403);
    expect(res.body.error).toBe("Access denied");
    expect(prisma.comment.findMany).not.toHaveBeenCalled();
  });

  it("returns comments oldest-first with author details for the requester", async () => {
    vi.mocked(prisma.purchaseRequest.findUnique).mockResolvedValue(requestRow() as never);
    vi.mocked(prisma.comment.findMany).mockResolvedValue([
      commentRow(),
      commentRow({
        id: "comment-2",
        body: "Second comment",
        createdAt: new Date("2026-12-21T11:00:00.000Z"),
      }),
    ] as never);

    const res = await request(app)
      .get("/api/requests/req-1/comments")
      .set("Authorization", `Bearer ${ownerToken}`);

    expect(res.status).toBe(200);
    expect(prisma.comment.findMany).toHaveBeenCalledWith({
      where: { requestId: "req-1" },
      include: { author: { select: { id: true, name: true, email: true } } },
      orderBy: { createdAt: "asc" },
    });
    expect(res.body.comments).toHaveLength(2);
    expect(res.body.comments[0]).toEqual({
      id: "comment-1",
      body: "Please review the totals",
      createdAt: "2026-12-21T10:00:00.000Z",
      author: { id: "requester-1", name: "Rex", email: "rex@nspay.dev" },
    });
    expect(res.body.comments[1].id).toBe("comment-2");
  });

  it("allows a step approver and an admin to list comments", async () => {
    vi.mocked(prisma.purchaseRequest.findUnique).mockResolvedValue(requestRow() as never);
    vi.mocked(prisma.comment.findMany).mockResolvedValue([] as never);

    for (const token of [approverToken, adminToken]) {
      const res = await request(app)
        .get("/api/requests/req-1/comments")
        .set("Authorization", `Bearer ${token}`);
      expect(res.status).toBe(200);
      expect(res.body.comments).toEqual([]);
    }
  });

  it("returns 404 when the request does not exist", async () => {
    vi.mocked(prisma.purchaseRequest.findUnique).mockResolvedValue(null as never);

    const res = await request(app)
      .get("/api/requests/missing/comments")
      .set("Authorization", `Bearer ${ownerToken}`);

    expect(res.status).toBe(404);
    expect(prisma.comment.findMany).not.toHaveBeenCalled();
  });
});

describe("POST /api/requests/:id/comments", () => {
  it("creates a comment and records an audit entry", async () => {
    vi.mocked(prisma.purchaseRequest.findUnique).mockResolvedValue(requestRow() as never);
    vi.mocked(prisma.comment.create).mockResolvedValue(commentRow() as never);

    const res = await request(app)
      .post("/api/requests/req-1/comments")
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ body: "Please review the totals" });

    expect(res.status).toBe(201);
    expect(res.body.comment).toEqual({
      id: "comment-1",
      body: "Please review the totals",
      createdAt: "2026-12-21T10:00:00.000Z",
      author: { id: "requester-1", name: "Rex", email: "rex@nspay.dev" },
    });
    expect(prisma.comment.create).toHaveBeenCalledWith({
      data: { requestId: "req-1", authorId: "requester-1", body: "Please review the totals" },
      include: { author: { select: { id: true, name: true, email: true } } },
    });
    expect(prisma.auditLog.create).toHaveBeenCalledTimes(1);
    expect(prisma.auditLog.create).toHaveBeenCalledWith({
      data: {
        actorId: "requester-1",
        actorEmail: "rex@nspay.dev",
        action: "request.commented",
        entityType: "PurchaseRequest",
        entityId: "req-1",
        details: { commentId: "comment-1" },
      },
    });
  });

  it("returns 403 when a non-visible user tries to comment", async () => {
    vi.mocked(prisma.purchaseRequest.findUnique).mockResolvedValue(requestRow() as never);

    const res = await request(app)
      .post("/api/requests/req-1/comments")
      .set("Authorization", `Bearer ${outsiderToken}`)
      .send({ body: "Hello" });

    expect(res.status).toBe(403);
    expect(prisma.comment.create).not.toHaveBeenCalled();
    expect(prisma.auditLog.create).not.toHaveBeenCalled();
  });

  it("returns 422 for an empty body and does not create a comment", async () => {
    const res = await request(app)
      .post("/api/requests/req-1/comments")
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ body: "" });

    expect(res.status).toBe(422);
    expect(res.body.error).toBe("Validation failed");
    expect(prisma.purchaseRequest.findUnique).not.toHaveBeenCalled();
    expect(prisma.comment.create).not.toHaveBeenCalled();
    expect(prisma.auditLog.create).not.toHaveBeenCalled();
  });

  it("returns 422 for a body over 2000 characters", async () => {
    const res = await request(app)
      .post("/api/requests/req-1/comments")
      .set("Authorization", `Bearer ${ownerToken}`)
      .send({ body: "x".repeat(2001) });

    expect(res.status).toBe(422);
    expect(prisma.comment.create).not.toHaveBeenCalled();
  });
});
