import { describe, expect, it } from "vitest";

import { foldUsage, usageCutoff } from "./usage-fold";

describe("AI usage retention (DPIA C7)", () => {
  it("keeps whole months of detail: 13 by default, never fewer", () => {
    const now = new Date("2026-11-11T09:00:00Z");
    expect(usageCutoff(now, 13).toISOString()).toBe("2025-10-01T00:00:00.000Z");
    expect(usageCutoff(now, 24).toISOString()).toBe("2024-11-01T00:00:00.000Z");
    expect(usageCutoff(now, 3).toISOString()).toBe("2025-10-01T00:00:00.000Z");
  });

  it("folds detail into monthly totals per capability, provider and outcome; no user id", () => {
    const row = (createdAt: string, capability = "coach.brief", outcome = "ok") => ({
      capability,
      provider: "bedrock",
      outcome,
      inputTokens: 100,
      outputTokens: 40,
      createdAt: new Date(createdAt),
      userId: "usr_secret",
    });
    const totals = foldUsage([
      row("2025-01-03T10:00:00Z"),
      row("2025-01-28T23:59:00Z"),
      row("2025-01-10T10:00:00Z", "coach.brief", "error"),
      row("2025-02-01T00:00:00Z"),
      row("2025-01-05T10:00:00Z", "family.week"),
    ]);
    expect(totals).toContainEqual({
      month: "2025-01",
      capability: "coach.brief",
      provider: "bedrock",
      outcome: "ok",
      calls: 2,
      inputTokens: 200,
      outputTokens: 80,
    });
    expect(totals).toHaveLength(4);
    expect(JSON.stringify(totals)).not.toContain("usr_");
  });
});

describe("credits per question (C2)", () => {
  it("a one-shot call and the first step of a question are one credit each; later steps are free", async () => {
    const { countsAsCredit, CREDIT_ROWS } = await import("./usage-fold");
    expect(countsAsCredit(null)).toBe(true);
    expect(countsAsCredit(undefined)).toBe(true);
    expect(countsAsCredit(1)).toBe(true);
    for (const step of [2, 3, 4, 5, 6]) expect(countsAsCredit(step)).toBe(false);
    expect(CREDIT_ROWS).toEqual({ $or: [{ step: null }, { step: 1 }] });
  });
});
