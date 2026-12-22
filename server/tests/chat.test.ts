import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import express from "express";
import request from "supertest";

vi.mock("../src/lib/prisma.js", () => ({
  prisma: {
    purchaseRequest: {
      findMany: vi.fn(),
    },
    approvalStep: {
      count: vi.fn(),
    },
    budgetPolicy: {
      findMany: vi.fn(),
    },
  },
}));

import chatRoutes from "../src/routes/chat.js";
import { prisma } from "../src/lib/prisma.js";
import { signToken } from "../src/middleware/auth.js";
import { errorHandler } from "../src/middleware/error.js";

const app = express();
app.use(express.json());
app.use("/api/chat", chatRoutes);
app.use(errorHandler);

function token(id: string, role: "REQUESTER" | "APPROVER" | "ADMIN" = "REQUESTER") {
  return signToken({ id, role, name: "Rex", email: `${id}@nspay.dev` });
}

function post(body: object, tok: string) {
  return request(app).post("/api/chat").set("Authorization", `Bearer ${tok}`).send(body);
}

function fetchOk(content: string) {
  return vi.fn().mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => ({ choices: [{ message: { content } }] }),
  });
}

function lastFetchPayload(mock: ReturnType<typeof fetchOk>) {
  const call = mock.mock.calls[0] as unknown as [string, { body: string; headers: Record<string, string> }];
  return { url: call[0], init: call[1], payload: JSON.parse(call[1].body) as { model: string; temperature: number; messages: Array<{ role: string; content: string }> } };
}

beforeEach(() => {
  vi.mocked(prisma.purchaseRequest.findMany).mockReset().mockResolvedValue([]);
  vi.mocked(prisma.approvalStep.count).mockReset().mockResolvedValue(0);
  vi.mocked(prisma.budgetPolicy.findMany).mockReset().mockResolvedValue([]);
  process.env.LLM_BASE_URL = "http://llm.test/v1";
  process.env.LLM_MODEL = "qwen3";
  delete process.env.LLM_API_KEY;
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.LLM_BASE_URL;
  delete process.env.LLM_MODEL;
  delete process.env.LLM_API_KEY;
});

describe("POST /api/chat auth", () => {
  it("returns 401 without a token", async () => {
    const res = await request(app).post("/api/chat").send({ messages: [{ role: "user", content: "hi" }] });
    expect(res.status).toBe(401);
  });
});

describe("POST /api/chat happy path", () => {
  it("returns the trimmed reply and calls the configured endpoint", async () => {
    const fetchMock = fetchOk("  Hello there  ");
    vi.stubGlobal("fetch", fetchMock);

    const res = await post({ messages: [{ role: "user", content: "hi" }] }, token("chat-happy"));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ reply: "Hello there" });
    const { url, payload } = lastFetchPayload(fetchMock);
    expect(url).toBe("http://llm.test/v1/chat/completions");
    expect(payload.model).toBe("qwen3");
    expect(payload.temperature).toBe(0.3);
    expect(payload.messages[0].role).toBe("system");
    expect(payload.messages[1]).toEqual({ role: "user", content: "hi" });
  });

  it("injects a system prompt with the user name and recent request context", async () => {
    vi.mocked(prisma.purchaseRequest.findMany).mockResolvedValue([
      { title: "Laptop purchase", status: "PENDING", amountInr: 85000, createdAt: new Date("2026-12-20T00:00:00.000Z") },
    ] as never);
    vi.mocked(prisma.budgetPolicy.findMany).mockResolvedValue([
      { department: "Engineering", category: null, monthlyLimitInr: 500000 },
    ] as never);
    const fetchMock = fetchOk("ok");
    vi.stubGlobal("fetch", fetchMock);

    const res = await post({ messages: [{ role: "user", content: "hi" }] }, token("chat-prompt"));

    expect(res.status).toBe(200);
    const { payload } = lastFetchPayload(fetchMock);
    const system = payload.messages[0].content;
    expect(system).toContain("Rex");
    expect(system).toContain("REQUESTER");
    expect(system).toContain("Laptop purchase");
    expect(system).toContain("PENDING");
    expect(system).toContain("85000");
    expect(system).toContain("2026-12-20");
    expect(system).toContain("Engineering");
    expect(system).toContain("500000");
    expect(system).toContain("[START_INTAKE]");
  });

  it("sends every active budget policy to the model without truncation", async () => {
    vi.mocked(prisma.budgetPolicy.findMany).mockResolvedValue([
      { department: "Engineering", category: null, monthlyLimitInr: 8000000 },
      { department: "Finance", category: null, monthlyLimitInr: 1200000 },
      { department: "HR", category: null, monthlyLimitInr: 1200000 },
      { department: "Marketing", category: null, monthlyLimitInr: 1600000 },
      { department: "Operations", category: null, monthlyLimitInr: 2500000 },
      { department: "Sales", category: null, monthlyLimitInr: 2000000 },
    ] as never);
    const fetchMock = fetchOk("ok");
    vi.stubGlobal("fetch", fetchMock);

    const res = await post({ messages: [{ role: "user", content: "hi" }] }, token("chat-policies"));

    expect(res.status).toBe(200);
    expect(vi.mocked(prisma.budgetPolicy.findMany)).toHaveBeenCalledWith(
      expect.not.objectContaining({ take: expect.anything() })
    );
    const { payload } = lastFetchPayload(fetchMock);
    const system = payload.messages[0].content;
    expect(system).toContain("Sales");
    expect(system).toContain("2000000");
  });

  it("includes pending approval count for approvers and admins", async () => {
    vi.mocked(prisma.approvalStep.count).mockResolvedValue(3);
    const fetchMock = fetchOk("ok");
    vi.stubGlobal("fetch", fetchMock);

    const res = await post({ messages: [{ role: "user", content: "hi" }] }, token("chat-approver", "APPROVER"));

    expect(res.status).toBe(200);
    const { payload } = lastFetchPayload(fetchMock);
    expect(payload.messages[0].content).toContain("Pending approvals assigned to this user: 3.");
    expect(vi.mocked(prisma.approvalStep.count)).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ approverId: "chat-approver", status: "PENDING" }) })
    );
  });

  it("degrades to basics when the database fails", async () => {
    vi.mocked(prisma.purchaseRequest.findMany).mockRejectedValue(new Error("db down"));
    const fetchMock = fetchOk("ok");
    vi.stubGlobal("fetch", fetchMock);

    const res = await post({ messages: [{ role: "user", content: "hi" }] }, token("chat-degrade"));

    expect(res.status).toBe(200);
    const { payload } = lastFetchPayload(fetchMock);
    const system = payload.messages[0].content;
    expect(system).toContain("Rex");
    expect(system).not.toContain("recent requests");
  });

  it("omits the Authorization header when LLM_API_KEY is empty", async () => {
    const fetchMock = fetchOk("ok");
    vi.stubGlobal("fetch", fetchMock);

    const res = await post({ messages: [{ role: "user", content: "hi" }] }, token("chat-headers"));

    expect(res.status).toBe(200);
    const { init } = lastFetchPayload(fetchMock);
    expect(init.headers.Authorization).toBeUndefined();
  });

  it("sends the Authorization header only to the LLM endpoint when LLM_API_KEY is set", async () => {
    process.env.LLM_API_KEY = "secret-key";
    const fetchMock = fetchOk("ok");
    vi.stubGlobal("fetch", fetchMock);

    const res = await post({ messages: [{ role: "user", content: "hi" }] }, token("chat-key"));

    expect(res.status).toBe(200);
    const { init } = lastFetchPayload(fetchMock);
    expect(init.headers.Authorization).toBe("Bearer secret-key");
    expect(JSON.stringify(res.body)).not.toContain("secret-key");
  });
});

describe("POST /api/chat validation", () => {
  const tok = token("chat-validate");

  it.each([
    ["empty array", { messages: [] }],
    [
      "more than 20 messages",
      { messages: Array.from({ length: 21 }, () => ({ role: "user", content: "hi" })) },
    ],
    ["bad role", { messages: [{ role: "system", content: "hi" }] }],
    ["last message not from user", { messages: [{ role: "user", content: "hi" }, { role: "assistant", content: "yo" }] }],
    ["oversized content", { messages: [{ role: "user", content: "x".repeat(4001) }] }],
    ["empty content", { messages: [{ role: "user", content: "" }] }],
  ])("returns 422 with issues for %s", async (_label, body) => {
    const fetchMock = fetchOk("ok");
    vi.stubGlobal("fetch", fetchMock);

    const res = await post(body, tok);

    expect(res.status).toBe(422);
    expect(Array.isArray(res.body.details)).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("POST /api/chat LLM failures", () => {
  it("returns 502 when fetch rejects", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("connect ECONNREFUSED")));

    const res = await post({ messages: [{ role: "user", content: "hi" }] }, token("chat-unreachable"));

    expect(res.status).toBe(502);
    expect(typeof res.body.error).toBe("string");
    expect(res.body.error).toMatch(/unreachable/i);
  });

  it("returns 502 on a non-2xx response", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: false, status: 503, json: async () => ({}) })
    );

    const res = await post({ messages: [{ role: "user", content: "hi" }] }, token("chat-non2xx"));

    expect(res.status).toBe(502);
    expect(typeof res.body.error).toBe("string");
  });

  it("returns 502 on timeout", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(Object.assign(new Error("aborted"), { name: "AbortError" }))
    );

    const res = await post({ messages: [{ role: "user", content: "hi" }] }, token("chat-timeout"));

    expect(res.status).toBe(502);
    expect(res.body.error).toMatch(/timed out/i);
  });

  it("returns 502 when the response shape is unexpected", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({}) }));

    const res = await post({ messages: [{ role: "user", content: "hi" }] }, token("chat-shape"));

    expect(res.status).toBe(502);
  });

  it("returns 502 when LLM_BASE_URL is set but empty", async () => {
    process.env.LLM_BASE_URL = "";
    const fetchMock = fetchOk("ok");
    vi.stubGlobal("fetch", fetchMock);

    const res = await post({ messages: [{ role: "user", content: "hi" }] }, token("chat-config-url"));

    expect(res.status).toBe(502);
    expect(res.body.error).toMatch(/not configured/i);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns 502 when LLM_MODEL is set but empty", async () => {
    process.env.LLM_MODEL = "";
    const fetchMock = fetchOk("ok");
    vi.stubGlobal("fetch", fetchMock);

    const res = await post({ messages: [{ role: "user", content: "hi" }] }, token("chat-config-model"));

    expect(res.status).toBe(502);
    expect(res.body.error).toMatch(/not configured/i);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("POST /api/chat rate limit", () => {
  it("returns 429 after 20 requests per user per window", async () => {
    vi.stubGlobal("fetch", fetchOk("ok"));
    const tok = token("chat-ratelimit");
    const body = { messages: [{ role: "user", content: "hi" }] };

    for (let i = 0; i < 20; i++) {
      const res = await post(body, tok);
      expect(res.status).toBe(200);
    }

    const res = await post(body, tok);
    expect(res.status).toBe(429);
  });
});