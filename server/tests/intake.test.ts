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
    const now = new Date();
    const todayMid = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const jan15 = new Date(now.getFullYear(), 0, 15);
    const expectedYear = jan15.getTime() < todayMid.getTime() ? now.getFullYear() + 1 : now.getFullYear();
    expect(r.deadline).toBe(`${expectedYear}-01-15`);
    expect(r.matched).toContain("by Jan 15");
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

  it("parses the mouse sales sentence end to end", async () => {
    const r = await svc.parse("i need 10000 worth of 20 mouses for thr sales department by Dec 25th.");
    expect(r.type).toBe("MATERIAL");
    expect(r.department).toBe("Sales");
    expect(r.amount).toBe(10000);
    expect(r.currency).toBe("INR");
    expect(r.quantity).toBe(20);
    expect(r.deadline).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(r.matched).toContain("by Dec 25th");
  });

  it("parses day-before-month deadlines with ordinals", async () => {
    const r = await svc.parse("renew the contract by 25th Dec");
    expect(r.deadline).toMatch(/^\d{4}-12-25$/);
    expect(r.matched).toContain("by 25th Dec");
  });

  it("parses deadlines with an explicit year", async () => {
    const r = await svc.parse("submit the report by Dec 25, 2027");
    expect(r.deadline).toBe("2027-12-25");
  });

  it("parses full month names with ordinal days", async () => {
    const r = await svc.parse("finish the audit before march 3rd");
    expect(r.deadline).toMatch(/^\d{4}-03-03$/);
  });

  it("defaults to the first day of the month when no day is given", async () => {
    const r = await svc.parse("plan the rollout by Dec");
    expect(r.deadline).toMatch(/^\d{4}-12-01$/);
  });

  it("returns null for out-of-range months and days", async () => {
    const a = await svc.parse("wrap it up by Jan 45");
    const b = await svc.parse("wrap it up by Smarch 3");
    expect(a.deadline).toBeNull();
    expect(b.deadline).toBeNull();
  });

  it("rolls the year forward when the deadline date is already past", async () => {
    const now = new Date();
    const todayMid = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const back = new Date(todayMid);
    back.setDate(back.getDate() - 10);
    const monthNames = [
      "January", "February", "March", "April", "May", "June",
      "July", "August", "September", "October", "November", "December",
    ];
    const r = await svc.parse(`renew the permit by ${monthNames[back.getMonth()]} ${back.getDate()}`);
    const candidate = new Date(now.getFullYear(), back.getMonth(), back.getDate());
    const expectedYear = candidate.getTime() < todayMid.getTime() ? now.getFullYear() + 1 : now.getFullYear();
    const mm = String(back.getMonth() + 1).padStart(2, "0");
    const dd = String(back.getDate()).padStart(2, "0");
    expect(r.deadline).toBe(`${expectedYear}-${mm}-${dd}`);
  });
});