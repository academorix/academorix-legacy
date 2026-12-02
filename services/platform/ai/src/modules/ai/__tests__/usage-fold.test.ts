import { describe, expect, it } from "vitest";

import { foldUsage, usageCutoff } from "../functions/usage-fold.function";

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
      channel: "in_app",
      calls: 2,
      inputTokens: 200,
      outputTokens: 80,
      credits: 0,
      costMicros: 0,
    });
    expect(totals).toHaveLength(4);
    expect(JSON.stringify(totals)).not.toContain("usr_");
  });
});

describe("the fold keeps credits and cost (ADR 0038)", () => {
  it("adds up each month's credits and provider cost; the user id is still dropped", () => {
    const row = (createdAt: string, credits: number, costMicros: number, outcome = "ok") => ({
      capability: "assistant.chat",
      provider: "anthropic",
      outcome,
      inputTokens: 10,
      outputTokens: 5,
      credits,
      costMicros,
      createdAt: new Date(createdAt),
      userId: "usr_secret",
    });
    const totals = foldUsage([
      row("2025-03-01T10:00:00Z", 3, 30_800),
      row("2025-03-09T10:00:00Z", 1, 4_200),
      row("2025-03-09T11:00:00Z", 0, 9_000, "error"),
    ]);
    expect(totals).toContainEqual(
      expect.objectContaining({ month: "2025-03", outcome: "ok", credits: 4, costMicros: 35_000 }),
    );
    // An error row costs the member nothing, but its provider cost stays for the operator.
    expect(totals).toContainEqual(
      expect.objectContaining({ outcome: "error", credits: 0, costMicros: 9_000 }),
    );
    expect(JSON.stringify(totals)).not.toContain("usr_");
  });
});

describe("the fold keeps the channel (ACA-2751)", () => {
  it("totals each channel apart; a row from before migration 14 counts as the app's", () => {
    const row = (channel: string | undefined, credits: number) => ({
      capability: "assistant.chat",
      provider: "anthropic",
      outcome: "ok",
      inputTokens: 10,
      outputTokens: 5,
      credits,
      costMicros: credits * 10_000,
      createdAt: new Date("2025-04-02T10:00:00Z"),
      ...(channel === undefined ? {} : { channel }),
      userId: "usr_secret",
    });
    const totals = foldUsage([
      row(undefined, 1),
      row("in_app", 2),
      row("whatsapp", 3),
      row("whatsapp", 4),
      row("brief", 1),
    ]);
    expect(totals).toHaveLength(3);
    expect(totals).toContainEqual(expect.objectContaining({ channel: "in_app", credits: 3 }));
    expect(totals).toContainEqual(expect.objectContaining({ channel: "whatsapp", credits: 7 }));
    expect(totals).toContainEqual(expect.objectContaining({ channel: "brief", credits: 1 }));
    expect(JSON.stringify(totals)).not.toContain("usr_");
  });
});

describe("credits per question (C2)", () => {
  it("a one-shot call and the first step of a question are one credit each; later steps are free", async () => {
    const { countsAsCredit, CREDIT_ROWS } = await import("../functions/usage-fold.function");
    expect(countsAsCredit(null)).toBe(true);
    expect(countsAsCredit(undefined)).toBe(true);
    expect(countsAsCredit(1)).toBe(true);
    for (const step of [2, 3, 4, 5, 6]) expect(countsAsCredit(step)).toBe(false);
    expect(CREDIT_ROWS).toEqual({ $or: [{ step: null }, { step: 1 }] });
  });
});
