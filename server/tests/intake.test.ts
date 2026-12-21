import { describe, it, expect } from "vitest";
import { MockIntakeService } from "../src/services/intake.js";

const svc = new MockIntakeService();

describe("MockIntakeService", () => {
  it("parses the flagship demo sentence", async () => {
    const r = await svc.parse("Need 10 laptops for engineering, ~₹5L, by Jan 15");
    expect(r.type).toBe("MATERIAL");
    expect(r.department).toBe("Engineering");
    expect(r.amount).toBe(500000);
    expect(r.currency).toBe("INR");
    expect(r.quantity).toBe(10);
    expect(r.deadline?.toLowerCase()).toContain("jan");
    expect(r.confidence).toBeGreaterThan(0.6);
  });

  it("parses USD amounts with $ symbol", async () => {
    const r = await svc.parse("Buy 2 monitors for the design team, $450 each");
    expect(r.type).toBe("MATERIAL");
    expect(r.currency).toBe("USD");
    expect(r.amount).toBe(450);
  });

  it("detects service requests", async () => {
    const r = await svc.parse("Annual Figma subscription renewal for marketing, 12000 INR");
    expect(r.type).toBe("SERVICE");
    expect(r.department).toBe("Marketing");
    expect(r.currency).toBe("INR");
    expect(r.amount).toBe(12000);
  });

  it("detects travel requests with domestic/international flag", async () => {
    const r = await svc.parse("International trip from Bengaluru to London for the sales conference");
    expect(r.type).toBe("TRAVEL");
    expect(r.travel.domestic).toBe(false);
    expect(r.travel.origin?.toLowerCase()).toContain("bengaluru");
    expect(r.travel.destination?.toLowerCase()).toContain("london");
  });

  it("falls back to MISC and General for vague input", async () => {
    const r = await svc.parse("Something for the team");
    expect(r.type).toBe("MISC");
    expect(r.department).toBe("General");
    expect(r.confidence).toBeLessThan(0.6);
  });

  it("handles k-shorthand amounts", async () => {
    const r = await svc.parse("Training for 5 engineers, budget 50k");
    expect(r.amount).toBe(50000);
    expect(r.currency).toBe("INR");
  });
});