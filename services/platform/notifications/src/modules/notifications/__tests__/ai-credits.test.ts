import { beforeAll, describe, expect, it } from "vitest";
import { notifications } from "~encore/clients";

import { makeWorld, type World } from "../../../../../../academorix/money/commerce/src/__tests__/test-world";
import { authAs, grant, idem } from "#lib/testing";
import type { AiCreditAlertV1 } from "../../../../../ai/src/infra/topics";
import {
  aiCreditAlertCopy,
  aiCreditAlertIntent,
  onAiCreditAlert,
} from "../listeners/ai-credits.listener";

/*
 * The AI credit alerts (ADR 0038 §9): `ai.ai-credit-alert` → account.ai_credits_low (80%) /
 * account.ai_credits_used_up (100%) for each owner / admin. In-app and email, never push (even
 * for a member with a push device); once per (month, threshold) even on redelivery; the copy
 * carries numbers and the reset date only, never a member's or a child's name.
 */

let W: World;
beforeAll(async () => {
  W = await makeWorld("ntaic");
});

const RESETS = "2026-12-01T00:00:00.000Z";
const alert = (over: Partial<AiCreditAlertV1>): AiCreditAlertV1 => ({
  version: 1,
  tenantId: W.tenantId,
  month: "2026-11",
  threshold: 80,
  used: 800,
  limit: 1_000,
  resetsAt: RESETS,
  recipientUserIds: [],
  occurredAt: new Date().toISOString(),
  ...over,
});

const sent = (rs: { duplicate: boolean }[]) => rs.filter((r) => !r.duplicate).length;

describe("AI credit alerts", () => {
  it("80% and 100% reach each recipient once, in-app (+ email), never by push", async () => {
    const owner = authAs({
      tenantID: W.tenantId,
      grants: [grant("owner", W.rootPath)],
      name: "Huda Saleh",
    });
    await notifications.registerPushDevice(
      { idempotencyKey: idem(), platform: "ios", token: "ExponentPushToken[aicreditsalert01]" },
      { authData: owner },
    );
    const low = alert({ recipientUserIds: [owner.userID, owner.userID] });
    const first = await onAiCreditAlert(low);
    expect(sent(first)).toBe(1); // one recipient, listed twice
    for (const r of first) {
      expect(r.decisions.find((d) => d.channel === "in_app")?.action).toBe("send");
      // A push device is registered, and still no push.
      expect(r.decisions.find((d) => d.channel === "push")?.action ?? "skip").toBe("skip");
    }
    expect(sent(await onAiCreditAlert(low))).toBe(0); // redelivery: nothing new
    const full = alert({ threshold: 100, used: 1_000, recipientUserIds: [owner.userID] });
    expect(sent(await onAiCreditAlert(full))).toBe(1);
    expect(sent(await onAiCreditAlert(full))).toBe(0);
  });

  it("the intent is account / in-app + email, keyed by month and threshold, numbers only", () => {
    const i = aiCreditAlertIntent(alert({ threshold: 100, used: 1_000 }), "usr_x");
    expect(i).toMatchObject({
      category: "account",
      kind: "ai_credits_used_up",
      channels: ["in_app", "email"],
      dedupeKey: "ai_credits:2026-11:100",
      data: { month: "2026-11", used: 1_000, limit: 1_000, resetsAt: RESETS },
    });
    expect(aiCreditAlertIntent(alert({}), "usr_x").kind).toBe("ai_credits_low");
  });

  it("the copy is numbers and the reset date only", () => {
    const low = aiCreditAlertCopy({ threshold: 80, used: 812, limit: 1_000, resetsAt: RESETS });
    expect(low.body).toBe(
      "Your academy has used 812 of this month's 1,000 AI credits. They reset on 1 December.",
    );
    const full = aiCreditAlertCopy({ threshold: 100, used: 1_000, limit: 1_000, resetsAt: RESETS });
    expect(full.title).toBe("This month's AI credits are used up");
    expect(full.body).toContain("paused until 1 December");
    for (const c of [low, full]) expect(`${c.title} ${c.body}`).not.toMatch(/usr_|ath_|Huda/);
  });

  it("an unknown version is ignored", async () => {
    expect(await onAiCreditAlert({ ...alert({}), version: 2 as never })).toEqual([]);
  });
});

describe("Video Analytics alerts (pool video, owner decision 2026-11-12)", () => {
  it("are their own kinds and dedupe key, so a credit alert never hides a video alert", async () => {
    const owner = authAs({ tenantID: W.tenantId, grants: [grant("owner", W.rootPath)] });
    const v = (threshold: number, used: number) =>
      alert({ pool: "video", threshold, used, limit: 6, recipientUserIds: [owner.userID] });
    const i = aiCreditAlertIntent(v(80, 5), "usr_x");
    expect(i).toMatchObject({
      category: "account",
      kind: "ai_video_low",
      channels: ["in_app", "email"],
      dedupeKey: "ai_video:2026-11:80",
      data: { month: "2026-11", used: 5, limit: 6, resetsAt: RESETS },
    });
    expect(aiCreditAlertIntent(v(100, 6), "usr_x").kind).toBe("ai_video_used_up");
    // A credit alert at 80% this month, then the video one: both reach the owner, once each.
    expect(sent(await onAiCreditAlert(alert({ recipientUserIds: [owner.userID] })))).toBe(1);
    expect(sent(await onAiCreditAlert(v(80, 5)))).toBe(1);
    expect(sent(await onAiCreditAlert(v(80, 5)))).toBe(0);
  });

  it("the copy counts videos and the reset date only", () => {
    const low = aiCreditAlertCopy({
      pool: "video",
      threshold: 80,
      used: 5,
      limit: 6,
      resetsAt: RESETS,
    });
    expect(low.body).toBe(
      "Your academy has used 5 of this month's 6 videos. They reset on 1 December.",
    );
    const full = aiCreditAlertCopy({
      pool: "video",
      threshold: 100,
      used: 1,
      limit: 1,
      resetsAt: RESETS,
    });
    expect(full.title).toBe("This month's Video Analytics videos are used up");
    expect(full.body).toContain("(1 of 1 video)");
    expect(full.body).toContain("until 1 December or until you add a video pack");
  });
});
