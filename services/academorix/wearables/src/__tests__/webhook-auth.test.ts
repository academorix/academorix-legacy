import { describe, expect, it } from "vitest";

import type { FootbarWebhookEvent } from "@academorix/footbar";

import {
  canonicalIdempotencyKey,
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
  webhookPathToken,
  webhookQueryToken,
  WEBHOOK_TOKEN_PARAM,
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

/*
 * Adversarial verify (ACA-2952 wave f2): try to forge a delivery, replay one and get around the
 * checks. Each case names the attack; all of them must be refused, dropped or deduped.
 */
describe("adversarial: forge", () => {
  it("cannot forge without the token: near misses, case, padding, encoding and the filler all 404", async () => {
    const w = world();
    const pair = `${NEW},${OLD}`;
    for (const presented of [
      NEW.toUpperCase(),
      ` ${NEW}`,
      `${NEW} `,
      `${NEW}\u0000`,
      encodeURIComponent(NEW + "/"),
      `${NEW},`,
      `,${OLD}`,
      NEW.slice(1),
      "\u0000unset-footbar-webhook-token\u0000",
      "undefined",
      "null",
    ])
      expect((await runIntake(presented, pair, body(), v2, w)).status).toBe(404);
    expect(w.queued).toHaveLength(0);
  });

  it("an unset previous slot (`<new>,`) or a placeholder old half never opens a second door", async () => {
    for (const configured of [`${NEW},`, `${NEW}, `, `${NEW},changeme`]) {
      const w = world();
      expect((await runIntake("", configured, body(), v2, w)).status).toBe(404);
      expect((await runIntake("changeme", configured, body(), v2, w)).status).toBe(404);
      expect((await runIntake(NEW, configured, body(), v2, w)).status).toBe(200);
    }
  });

  it("a forged body with the right token is only a hint: nothing beyond the parsed event is queued", async () => {
    const w = world();
    const r = await runIntake(
      NEW,
      NEW,
      body({ tenant_id: "ten_other", connection_id: "con_x", is_admin: true }),
      v2,
      w,
    );
    expect(r.outcome).toBe("queued");
    expect(Object.keys(w.queued[0] ?? {}).sort()).toEqual(
      ["aspect", "eventTime", "idempotencyKey", "kind", "sessionId", "userId"].sort(),
    );
  });
});

describe("adversarial: replay", () => {
  it("one instant written another way is still the same delivery (dedupe can't be dodged)", async () => {
    const w = world();
    const forms = [
      "2026-12-01T09:58:00Z",
      "2026-12-01T09:58:00.000Z",
      "2026-12-01T09:58:00.0Z",
      "2026-12-01T09:58:00.0004Z",
      "2026-12-01T09:58:00+00:00",
      "2026-12-01T10:58:00+01:00",
      "2026-12-01T05:28:00-04:30",
    ];
    const outcomes = [];
    for (const event_time of forms)
      outcomes.push((await runIntake(NEW, NEW, body({ event_time }), v2, w)).outcome);
    expect(outcomes[0]).toBe("queued");
    expect(outcomes.slice(1).every((o) => o === "duplicate")).toBe(true);
    expect(w.queued).toHaveLength(1);
  });

  it("a rolled-over date or 24:00 is the same instant as its plain form", () => {
    const k = (t: string) => canonicalIdempotencyKey(`footbar:1:create:${t}`, t);
    expect(k("2026-12-01T24:00:00Z")).toBe(k("2026-12-02T00:00:00Z"));
    expect(k("2026-12-02T00:00:00Z")).toBe("footbar:1:create:2026-12-02T00:00:00Z");
  });

  it("keeps Footbar's documented form byte for byte (keys from before the flag still match)", () => {
    const key = "footbar:90377:create:2026-12-01T09:58:00Z";
    expect(canonicalIdempotencyKey(key, "2026-12-01T09:58:00Z")).toBe(key);
    expect(canonicalIdempotencyKey("footbar:1:update:x", "2026-12-01T09:58:00Z")).toBe(
      "footbar:1:update:x",
    );
  });

  it("queues the canonical key, the one the worker marks done", async () => {
    const w = world();
    await runIntake(NEW, NEW, body({ event_time: "2026-12-01T09:58:00.000+00:00" }), v2, w);
    expect(w.queued[0]?.idempotencyKey).toBe("footbar:90377:create:2026-12-01T09:58:00Z");
  });

  it("a same-key replay on the old rotation token is still a duplicate", async () => {
    const w = world();
    const pair = `${NEW},${OLD}`;
    expect((await runIntake(NEW, pair, body(), v2, w)).outcome).toBe("queued");
    expect((await runIntake(OLD, pair, body(), v2, w)).outcome).toBe("duplicate");
    expect(w.queued).toHaveLength(1);
  });

  it("an old captured event re-sent later is dropped by the window, not re-imported", async () => {
    const w = world();
    expect((await runIntake(NEW, NEW, body(), v2, w)).outcome).toBe("queued");
    const later = { authV2: true, now: NOW + WEBHOOK_MAX_EVENT_AGE_MS + 60_000 };
    expect((await runIntake(NEW, NEW, body(), later, w)).outcome).toBe("stale");
    expect(w.queued).toHaveLength(1);
  });
});

describe("adversarial: get around the check", () => {
  it("a token segment that does not decode is no token (404 + a miss), not a 200", async () => {
    expect(webhookPathToken("/integrations/footbar/webhook/%E0%A4%A", true)).toBe("");
    expect(() => webhookPathToken("/integrations/footbar/webhook/%E0%A4%A", false)).toThrow();
    expect((await runIntake("", NEW, body(), v2, world())).status).toBe(404);
  });

  it("reads the last segment only: query, fragment and a trailing slash can't smuggle a token", () => {
    const base = "/integrations/footbar/webhook/";
    expect(webhookPathToken(`${base}${NEW}`, true)).toBe(NEW);
    expect(webhookPathToken(`${base}${encodeURIComponent(NEW)}?t=${OLD}`, true)).toBe(NEW);
    expect(webhookPathToken(`${base}wrong?token=${NEW}`, true)).toBe("wrong");
    expect(webhookPathToken(`${base}${NEW}/`, true)).toBe("");
    expect(webhookPathToken(undefined, true)).toBe("");
  });

  it("an unreadable (oversized) body is checked as empty after the token: 404 without it, 200 ignored with it", async () => {
    expect((await runIntake("guess", NEW, "", v2, world())).status).toBe(404);
    expect(await runIntake(NEW, NEW, "", v2, world())).toMatchObject({
      status: 200,
      outcome: "ignored",
    });
  });

  it("an event time with no zone, a bare date or a far-future year can't skip the window", () => {
    for (const t of [
      "2026-12-01T09:58:00",
      "2026-12-01",
      "+012026-12-01T09:58:00Z",
      "9999-12-31T23:59:59Z",
    ])
      expect(eventTimeVerdict(t, NOW)).not.toBe("fresh");
  });
});

describe("adversarial: a forged revoke at the intake (ACA-2981 g2)", () => {
  const deauth = (over: Record<string, unknown> = {}) =>
    body({
      object_type: "user",
      object_id: 4242,
      aspect_type: "update",
      updates: { authorized: "false" },
      ...over,
    });

  it("without the token: 404 whatever the token looks like, and no claim reaches the worker", async () => {
    const w = world();
    for (const t of ["", "x", `${NEW}x`, NEW.toUpperCase(), `${NEW},${NEW}`, NEW.slice(1)])
      expect(await runIntake(t, NEW, deauth(), v2, w)).toMatchObject({ status: 404 });
    expect(w.queued).toHaveLength(0);
  });

  it("with the token: queued once as a claim only; a replay of it is a duplicate", async () => {
    const w = world();
    expect(await runIntake(NEW, NEW, deauth(), v2, w)).toMatchObject({
      status: 200,
      outcome: "queued",
    });
    expect(w.queued).toEqual([expect.objectContaining({ kind: "deauthorized", userId: 4242 })]);
    expect(await runIntake(NEW, NEW, deauth(), v2, w)).toMatchObject({ status: 200 });
    expect(
      await runIntake(NEW, NEW, deauth({ updates: { authorized: false } }), v2, w),
    ).toMatchObject({
      status: 200,
    });
    expect(w.queued).toHaveLength(1);
  });

  it("a captured revoke re-sent outside the window is dropped, never queued", async () => {
    const w = world();
    const old = deauth({
      event_time: new Date(NOW - WEBHOOK_MAX_EVENT_AGE_MS - 60_000).toISOString(),
    });
    expect(await runIntake(NEW, NEW, old, v2, w)).toMatchObject({ status: 200 });
    expect(w.queued).toHaveLength(0);
  });
});

describe("trace leak f2: the webhook token rides the query, never a path segment", () => {
  const base = "/integrations/footbar/webhook";

  it("reads the token from the query of the webhook's own path only", () => {
    expect(webhookQueryToken(`${base}?${WEBHOOK_TOKEN_PARAM}=${encodeURIComponent(NEW)}`)).toBe(
      NEW,
    );
    expect(webhookQueryToken(`${base}/?token=${NEW}`)).toBe(NEW);
    const url = new URL(`https://api.example.test${base}?token=${NEW}`);
    for (const segment of url.pathname.split("/")) expect(segment).not.toContain(NEW);
  });

  it("a path token, another path, a missing or a repeated parameter is no token (404 + a miss)", async () => {
    expect(webhookQueryToken(`${base}/${NEW}`)).toBe("");
    expect(webhookQueryToken(`${base}/${NEW}?token=${NEW}`)).toBe("");
    expect(webhookQueryToken(`/integrations/footbar/other?token=${NEW}`)).toBe("");
    expect(webhookQueryToken(base)).toBe("");
    expect(webhookQueryToken(`${base}?token=${NEW}&token=${OLD}`)).toBe("");
    expect(webhookQueryToken(undefined)).toBe("");
    expect(
      (await runIntake(webhookQueryToken(`${base}?t=${NEW}`), NEW, body(), v2, world())).status,
    ).toBe(404);
  });
});

describe("stale drops are counted for the reconcile (ACA-2983)", () => {
  /** A world whose `noteStale` records the user of each dropped stale event. */
  function counting(): IntakeEffects & { stale: number[]; queued: FootbarWebhookEvent[] } {
    const w = world();
    const stale: number[] = [];
    return {
      ...w,
      stale,
      noteStale: async (e) => {
        stale.push(e.userId);
      },
    };
  }
  const old = () => new Date(NOW - WEBHOOK_MAX_EVENT_AGE_MS - 1000).toISOString();

  it("counts a stale event on its user and still acks it 200 without queueing", async () => {
    const w = counting();
    expect(await runIntake(NEW, NEW, body({ event_time: old() }), v2, w)).toMatchObject({
      status: 200,
      outcome: "stale",
    });
    expect(w.stale).toEqual([4242]);
    expect(w.queued).toHaveLength(0);
  });

  it("does not count a fresh, a future or an unreadable event", async () => {
    const w = counting();
    const ahead = new Date(NOW + WEBHOOK_MAX_CLOCK_SKEW_MS + 1000).toISOString();
    await runIntake(NEW, NEW, body(), v2, w);
    await runIntake(NEW, NEW, body({ event_time: ahead }), v2, w);
    await runIntake(NEW, NEW, body({ event_time: "yesterday" }), v2, w);
    expect(w.stale).toEqual([]);
  });

  it("a counter that fails never changes the answer", async () => {
    const w: IntakeEffects = {
      ...world(),
      noteStale: async () => {
        throw new Error("store down");
      },
    };
    expect(await runIntake(NEW, NEW, body({ event_time: old() }), v2, w)).toMatchObject({
      status: 200,
      outcome: "stale",
    });
  });
});
