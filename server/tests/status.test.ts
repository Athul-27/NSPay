import { describe, it, expect } from "vitest";
import { validateStatusTransition, canEditRequest, canCancelRequest } from "../src/services/status.js";
import { AppError } from "../src/lib/errors.js";

const owner = { id: "user-1", role: "REQUESTER" };
const other = { id: "user-2", role: "REQUESTER" };
const admin = { id: "admin-1", role: "ADMIN" };

function expectAppError(fn: () => void, status: number) {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(AppError);
    expect((e as AppError).status).toBe(status);
    return;
  }
  throw new Error("expected validateStatusTransition to throw");
}

describe("validateStatusTransition - DRAFT to SUBMITTED", () => {
  it("allows the owner to submit their own draft", () => {
    expect(() => validateStatusTransition("DRAFT", "SUBMITTED", owner, "user-1")).not.toThrow();
  });

  it("allows an admin to submit any draft", () => {
    expect(() => validateStatusTransition("DRAFT", "SUBMITTED", admin, "user-1")).not.toThrow();
  });

  it("forbids a non-owner requester from submitting", () => {
    expectAppError(() => validateStatusTransition("DRAFT", "SUBMITTED", other, "user-1"), 403);
  });

  it("rejects submitting a request that is not a draft", () => {
    expectAppError(() => validateStatusTransition("PENDING", "SUBMITTED", owner, "user-1"), 400);
    expectAppError(() => validateStatusTransition("APPROVED", "SUBMITTED", owner, "user-1"), 400);
    expectAppError(() => validateStatusTransition("PAID", "SUBMITTED", admin, "user-1"), 400);
  });
});

describe("validateStatusTransition - APPROVED to PAID", () => {
  it("allows an admin to mark an approved request as paid", () => {
    expect(() => validateStatusTransition("APPROVED", "PAID", admin, "user-1")).not.toThrow();
  });

  it("forbids a non-admin from marking as paid", () => {
    expectAppError(() => validateStatusTransition("APPROVED", "PAID", owner, "user-1"), 403);
    expectAppError(() => validateStatusTransition("APPROVED", "PAID", other, "user-1"), 403);
  });

  it("rejects marking non-approved requests as paid", () => {
    expectAppError(() => validateStatusTransition("DRAFT", "PAID", admin, "user-1"), 400);
    expectAppError(() => validateStatusTransition("PENDING", "PAID", admin, "user-1"), 400);
    expectAppError(() => validateStatusTransition("REJECTED", "PAID", admin, "user-1"), 400);
  });
});

describe("validateStatusTransition - unsupported transitions", () => {
  it("rejects any transition to DRAFT", () => {
    expectAppError(() => validateStatusTransition("DRAFT", "DRAFT", owner, "user-1"), 400);
    expectAppError(() => validateStatusTransition("PENDING", "DRAFT", owner, "user-1"), 400);
    expectAppError(() => validateStatusTransition("PAID", "DRAFT", admin, "user-1"), 400);
  });
});

describe("canEditRequest", () => {
  it("allows editing drafts regardless of step states", () => {
    expect(canEditRequest("DRAFT", [])).toBe(true);
    expect(canEditRequest("DRAFT", ["APPROVED"])).toBe(true);
  });

  it("allows editing pending requests only while no step is decided", () => {
    expect(canEditRequest("PENDING", ["PENDING", "PENDING"])).toBe(true);
    expect(canEditRequest("PENDING", ["APPROVED", "PENDING"])).toBe(false);
    expect(canEditRequest("PENDING", ["REJECTED"])).toBe(false);
  });

  it("blocks editing settled or cancelled requests", () => {
    expect(canEditRequest("APPROVED", ["APPROVED"])).toBe(false);
    expect(canEditRequest("REJECTED", ["PENDING"])).toBe(false);
    expect(canEditRequest("PAID", ["APPROVED"])).toBe(false);
    expect(canEditRequest("CANCELLED", ["SKIPPED"])).toBe(false);
  });
});

describe("canCancelRequest", () => {
  it("allows cancelling drafts and pending requests", () => {
    expect(canCancelRequest("DRAFT")).toBe(true);
    expect(canCancelRequest("PENDING")).toBe(true);
  });

  it("blocks cancelling settled requests", () => {
    expect(canCancelRequest("APPROVED")).toBe(false);
    expect(canCancelRequest("REJECTED")).toBe(false);
    expect(canCancelRequest("PAID")).toBe(false);
    expect(canCancelRequest("CANCELLED")).toBe(false);
  });
});