import { describe, expect, it } from "vitest";

import type { FootbarWebhookEvent } from "@academorix/footbar";

import {
  eventTimeVerdict,
  matchWebhookToken,
  runIntake,
  webhookTokensFrom,
  WEBHOOK_DEDUPE_TTL_DAYS,
  WEBHOOK_MAX_CLOCK_SKEW_MS,
  WEBHOOK_MAX_EVENT_AGE_MS,
  WEBHOOK_MISS_RULE,
  WEBHOOK_RATE_RULE,
  WEBHOOK_TOKEN_MIN_LENGTH,
  type IntakeEffects,
} from "../modules/wearables/functions/webhook-auth.function";

/*
 * The Footbar webhook intake's checks (ACA-2952, HIGH; flag `wearables.webhookAuthV2`). Footbar
 * offers no signature, so the "signed" cases of the brief map onto the path token: a valid token,
 * a wrong one, a missing one, a rotation pair, plus the replay window and the dedupe store.
 * Pure: no Encore, no network, no Footbar. The tokens are generated test values, never real ones.
 */

const NEW = "n".repeat(20) + "-new-token-0123456789"; // 40 chars
const OLD = "o".repeat(20) + "-old-token-0123456789";
const NOW = Date.parse("2026-12-01T10:00:00Z");

const body = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    object_type: "session",
    object_id: 90377,
    aspect_type: "create",
    updates: {},
    user_id: 4242,
    event_time: "2026-12-01T09:58:00Z",
    ...over,
  });

/** A dedupe store and queue in memory: `remember` is false for a key seen before. */
function world(): IntakeEffects & { queued: FootbarWebhookEvent[] } {
  const seen = new Set<string>();
  const queued: FootbarWebhookEvent[] = [];
  return {
    queued,
    remember: async (key) => {
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    },
    enqueue: async (e) => {
      queued.push(e);
    },
  };
}

const v2 = { authV2: true, now: NOW };

describe("path token (flag on)", () => {
  it("accepts the configured token and queues the delivery", async () => {
    const w = world();
    const r = await runIntake(NEW, NEW, body(), v2, w);
    expect(r).toMatchObject({ status: 200, outcome: "queued", token: "current" });
    expect(w.queued).toHaveLength(1);
  });

  it("answers a wrong token 404 and touches nothing", async () => {
    const w = world();
    expect(await runIntake(`${NEW}x`, NEW, body(), v2, w)).toEqual({
      status: 404,
      outcome: "not_found",
    });
    expect(await runIntake(NEW.slice(0, -1), NEW, body(), v2, w)).toMatchObject({ status: 404 });
    expect(w.queued).toHaveLength(0);
  });

  it("answers a missing token 404, even against a configured pair", async () => {
    const w = world();
    expect((await runIntake("", `${NEW},${OLD}`, body(), v2, w)).status).toBe(404);
    expect(w.queued).toHaveLength(0);
  });

  it("answers 404 for everything while no token is configured", async () => {
    for (const configured of [null, "", "unset"]) {
      const w = world();
      expect((await runIntake("unset", configured, body(), v2, w)).status).toBe(404);
      expect((await runIntake("", configured, body(), v2, w)).status).toBe(404);
    }
  });

  it("treats a configured token shorter than the minimum as unset", async () => {
    const short = "s".repeat(WEBHOOK_TOKEN_MIN_LENGTH - 1);
    expect((await runIntake(short, short, body(), v2, world())).status).toBe(404);
    const exact = "e".repeat(WEBHOOK_TOKEN_MIN_LENGTH);
    expect((await runIntake(exact, exact, body(), v2, world())).status).toBe(200);
  });

  it("never matches the filler an unset slot is compared against", () => {
    const tokens = webhookTokensFrom(NEW);
    expect(tokens.previous).toBeNull();
    expect(matchWebhookToken("\u0000unset-footbar-webhook-token\u0000", tokens)).toBe("none");
  });
});

describe("token rotation (flag on)", () => {
  it("accepts both halves of a `<new>,<old>` pair and says which one matched", async () => {
    const pair = `${NEW},${OLD}`;
    expect(await runIntake(NEW, pair, body(), v2, world())).toMatchObject({ token: "current" });
    expect(await runIntake(OLD, pair, body(), v2, world())).toMatchObject({
      status: 200,
      outcome: "queued",
      token: "previous",
    });
  });

  it("refuses the old token once the rotation is finished", async () => {
    expect((await runIntake(OLD, NEW, body(), v2, world())).status).toBe(404);
  });

  it("never accepts the pair itself, a part of it or a third value", async () => {
    const pair = `${NEW},${OLD}`;
    expect((await runIntake(pair, pair, body(), v2, world())).status).toBe(404);
    expect((await runIntake(NEW, `${NEW},${OLD},${NEW}`, body(), v2, world())).status).toBe(404);
    expect(webhookTokensFrom(`${NEW},${OLD},x`)).toEqual({ current: null, previous: null });
  });

  it("trims spaces around the values a human pasted", () => {
    expect(webhookTokensFrom(` ${NEW} , ${OLD} `)).toEqual({ current: NEW, previous: OLD });
  });

  it("with the flag off keeps one token compared whole (the pair is not split)", async () => {
    const off = { authV2: false, now: NOW };
    expect((await runIntake(NEW, NEW, body(), off, world())).status).toBe(200);
    expect((await runIntake(OLD, `${NEW},${OLD}`, body(), off, world())).status).toBe(404);
  });
});

describe("replay window and dedupe (flag on)", () => {
  it("answers a replayed event as a duplicate and queues it once", async () => {
    const w = world();
    expect((await runIntake(NEW, NEW, body(), v2, w)).outcome).toBe("queued");
    expect(await runIntake(NEW, NEW, body(), v2, w)).toMatchObject({
      status: 200,
      outcome: "duplicate",
    });
    expect(w.queued).toHaveLength(1);
  });

  it("drops an event older than the window with 200 (no retry) and never queues it", async () => {
    const w = world();
    const old = new Date(NOW - WEBHOOK_MAX_EVENT_AGE_MS - 1000).toISOString();
    expect(await runIntake(NEW, NEW, body({ event_time: old }), v2, w)).toEqual({
      status: 200,
      outcome: "stale",
      token: "current",
      reason: "stale",
    });
    expect(w.queued).toHaveLength(0);
  });

  it("drops an event from the future and an unreadable time", async () => {
    const w = world();
    const ahead = new Date(NOW + WEBHOOK_MAX_CLOCK_SKEW_MS + 1000).toISOString();
    expect((await runIntake(NEW, NEW, body({ event_time: ahead }), v2, w)).reason).toBe("future");
    expect((await runIntake(NEW, NEW, body({ event_time: "yesterday" }), v2, w)).reason).toBe(
      "invalid",
    );
    expect(w.queued).toHaveLength(0);
  });

  it("takes Footbar's documented format and small clock skew", () => {
    expect(eventTimeVerdict("2026-12-01T09:59:59Z", NOW)).toBe("fresh");
    expect(eventTimeVerdict("2026-12-01T10:04:00Z", NOW)).toBe("fresh");
    expect(eventTimeVerdict("2026-12-01T12:00:00+02:00", NOW)).toBe("fresh");
    expect(eventTimeVerdict("2026-11-30T09:59:00Z", NOW)).toBe("stale");
    expect(eventTimeVerdict("2026-12-01 10:00:00", NOW)).toBe("invalid");
    expect(eventTimeVerdict("2026-13-45T99:00:00Z", NOW)).toBe("invalid");
  });

  it("keeps dedupe keys longer than the window, so a replay is a duplicate or stale, never new", () => {
    expect(WEBHOOK_DEDUPE_TTL_DAYS * 24 * 60 * 60 * 1000).toBeGreaterThan(
      WEBHOOK_MAX_EVENT_AGE_MS + WEBHOOK_MAX_CLOCK_SKEW_MS,
    );
    // The settings view counts the last 7 days of deliveries (integration.ts).
    expect(WEBHOOK_DEDUPE_TTL_DAYS).toBeGreaterThan(7);
  });

  it("with the flag off takes an old event as before", async () => {
    const old = new Date(NOW - 2 * WEBHOOK_MAX_EVENT_AGE_MS).toISOString();
    const r = await runIntake(
      NEW,
      NEW,
      body({ event_time: old }),
      { authV2: false, now: NOW },
      world(),
    );
    expect(r.outcome).toBe("queued");
  });
});

describe("what the intake hands the log", () => {
  it("names field paths for a bad body, never a value from it", async () => {
    const secretish = "guardian-phone-0501234567";
    const r = await runIntake(NEW, NEW, body({ aspect_type: secretish }), v2, world());
    expect(r.outcome).toBe("ignored");
    expect(r.reason).toBe("aspect_type");
    expect(JSON.stringify(r)).not.toContain(secretish);
    expect(JSON.stringify(r)).not.toContain(NEW);
  });

  it("acks a body that is not JSON without echoing it", async () => {
    const r = await runIntake(NEW, NEW, "not json", v2, world());
    expect(r).toMatchObject({ status: 200, outcome: "ignored" });
    expect(JSON.stringify(r)).not.toContain("not json");
  });
});

describe("rate rules", () => {
  it("count per network, refuse guessers early and fit the shared limits keyspace (2 h)", () => {
    expect(WEBHOOK_MISS_RULE.max).toBeLessThanOrEqual(10);
    expect(WEBHOOK_RATE_RULE.max).toBeGreaterThanOrEqual(100);
    for (const rule of [WEBHOOK_MISS_RULE, WEBHOOK_RATE_RULE]) {
      expect(rule.sliding).toBe(true);
      expect(2 * rule.windowMs).toBeLessThan(2 * 60 * 60 * 1000);
    }
    expect(WEBHOOK_MISS_RULE.bucket).not.toBe(WEBHOOK_RATE_RULE.bucket);
  });
});
