import { describe, it, expect } from "vitest";
import {
  maskPassport,
  maskRequestPassport,
  maskRequestsPassport,
  stripFilePaths,
} from "../src/lib/redact.js";

const owner = { id: "user-1", role: "REQUESTER" };
const admin = { id: "admin-1", role: "ADMIN" };
const other = { id: "user-2", role: "APPROVER" };

function makeRequest() {
  return {
    createdById: "user-1",
    travelRequest: { passportNumber: "M4521879" },
  };
}

describe("maskPassport", () => {
  it("returns null for null or undefined", () => {
    expect(maskPassport(null)).toBeNull();
    expect(maskPassport(undefined)).toBeNull();
  });

  it("masks one and two character values completely", () => {
    expect(maskPassport("A")).toBe("*");
    expect(maskPassport("AB")).toBe("**");
  });

  it("keeps the first and last character for longer values", () => {
    expect(maskPassport("M4521879")).toBe("M*****79");
    expect(maskPassport("P1234567")).toBe("P*****67");
  });

  it("has no middle characters to hide in three character values", () => {
    expect(maskPassport("ABC")).toBe("ABC");
  });

  it("does not mutate the input", () => {
    const value = "M4521879";
    maskPassport(value);
    expect(value).toBe("M4521879");
  });
});

describe("maskRequestPassport", () => {
  it("shows the full passport to the owner", () => {
    const request = makeRequest();
    expect(maskRequestPassport(request, owner).travelRequest.passportNumber).toBe("M4521879");
  });

  it("shows the full passport to an admin", () => {
    const request = makeRequest();
    expect(maskRequestPassport(request, admin).travelRequest.passportNumber).toBe("M4521879");
  });

  it("masks the passport for other users", () => {
    const request = makeRequest();
    expect(maskRequestPassport(request, other).travelRequest.passportNumber).toBe("M*****79");
  });

  it("does not mutate the original request", () => {
    const request = makeRequest();
    maskRequestPassport(request, other);
    expect(request.travelRequest.passportNumber).toBe("M4521879");
  });

  it("handles requests without a travel record", () => {
    const request = { createdById: "user-1", travelRequest: null };
    expect(maskRequestPassport(request, other)).toEqual(request);
  });

  it("handles missing passport numbers", () => {
    const request = { createdById: "user-1", travelRequest: { passportNumber: null } };
    const masked = maskRequestPassport(request, other);
    expect(masked.travelRequest.passportNumber).toBeNull();
  });
});

describe("maskRequestsPassport", () => {
  it("masks each request independently based on ownership", () => {
    const requests = [
      makeRequest(),
      { createdById: "user-2", travelRequest: { passportNumber: "P1234567" } },
    ];
    const masked = maskRequestsPassport(requests, owner);
    expect(masked[0].travelRequest.passportNumber).toBe("M4521879");
    expect(masked[1].travelRequest.passportNumber).toBe("P*****67");
  });

  it("does not mutate the input array", () => {
    const requests = [makeRequest()];
    maskRequestsPassport(requests, other);
    expect(requests[0].travelRequest.passportNumber).toBe("M4521879");
  });
});

describe("stripFilePaths", () => {
  it("removes filePath keys from nested objects", () => {
    const value = { receipts: [{ id: "r1", filePath: "demo/r1.pdf", amount: 10 }] };
    expect(stripFilePaths(value)).toEqual({ receipts: [{ id: "r1", amount: 10 }] });
  });

  it("handles arrays at the top level", () => {
    const value = [
      { filePath: "a.pdf", id: 1 },
      { filePath: "b.pdf", id: 2 },
    ];
    expect(stripFilePaths(value)).toEqual([{ id: 1 }, { id: 2 }]);
  });

  it("preserves Date instances", () => {
    const date = new Date("2026-01-01T00:00:00.000Z");
    const result = stripFilePaths({ date, nested: { date } });
    expect(result.date).toBe(date);
    expect(result.nested.date).toBe(date);
  });

  it("preserves class instances as-is", () => {
    class Wrapper {
      constructor(public inner: unknown) {}
    }
    const wrapper = new Wrapper({ filePath: "x" });
    const result = stripFilePaths({ wrapper });
    expect(result.wrapper).toBe(wrapper);
  });

  it("passes primitives and null through", () => {
    expect(stripFilePaths(5)).toBe(5);
    expect(stripFilePaths(null)).toBeNull();
  });

  it("does not mutate the input", () => {
    const value = { filePath: "x", id: 1 };
    stripFilePaths(value);
    expect(value).toEqual({ filePath: "x", id: 1 });
  });
});