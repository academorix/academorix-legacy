import { describe, expect, it } from "vitest";

import { AI_RATE_DEFAULTS } from "../../modules/ai_consent/functions/security/exfiltration-rules";
import {
  guardModelFacts,
  PAGE_ROWS,
} from "../../modules/ai_consent/functions/security/tool-output";
import {
  AI_KILL_CODE,
  AI_KILL_LEVELS,
  AI_KILL_MESSAGE,
  AI_LIMIT_CODE,
  AI_LIMIT_DEFAULTS,
  AI_LIMIT_MESSAGE,
  AI_LIMIT_SETTING,
  AI_PAGE_ROWS,
  academyLimitOverride,
  aiKillVerdict,
  aiLimitKey,
  aiLimitSettingError,
  availabilityLevel,
  clientOnBlockList,
  limitsFor,
  mcpLimitSubject,
  normaliseAiClientId,
  secondsToWindowEnd,
  takeAiCall,
  type AiKillState,
  type AiLimitCall,
  type AiLimitKey,
  type AiLimitStore,
  type AiLimitWindow,
} from "../../modules/ai_consent/functions/policy/limits-rule";

/*
 * ACA-2746 (threat EX, runbook R-4 / R-6), the pure part: the limits per grant / link, academy and
 * client, the academy's lower-only policy, pages of 50 rows, the five kill switches in order with
 * their fixed words, and the client block list's matching. The I/O side is limits.test.ts (Encore).
 */

/** An in-memory counter store: each increment is atomic, like the cache's. */
function memoryStore(): AiLimitStore & { value(k: AiLimitKey, w: AiLimitWindow): number } {
  const m = new Map<string, number>();
  const id = (k: AiLimitKey, w: AiLimitWindow) => `${w}|${k.bucket}|${k.key}|${k.window}`;
  return {
    increment: async (k, w) => {
      const n = (m.get(id(k, w)) ?? 0) + 1;
      m.set(id(k, w), n);
      return n;
    },
    decrement: async (k, w) => {
      m.set(id(k, w), (m.get(id(k, w)) ?? 0) - 1);
    },
    value: (k, w) => m.get(id(k, w)) ?? 0,
  };
}

const T0 = Date.UTC(2026, 10, 30, 9, 0, 0);
const grant = (id = "g1", limits = AI_LIMIT_DEFAULTS.grant): AiLimitCall => ({
  subject: "grant",
  id,
  limits,
});
const academy = (id = "a1"): AiLimitCall => ({
  subject: "academy",
  id,
  limits: AI_LIMIT_DEFAULTS.academy,
});
const client = (id = "c1"): AiLimitCall => ({
  subject: "client",
  id,
  limits: AI_LIMIT_DEFAULTS.client,
});

describe("the limits (plan §5)", () => {
  it("a grant and a link default to 60 a minute and 2,000 a day; pages are 50 rows", () => {
    expect(AI_LIMIT_DEFAULTS.grant).toEqual({ perMinute: 60, perDay: 2000 });
    expect(AI_LIMIT_DEFAULTS.link).toEqual({ perMinute: 60, perDay: 2000 });
    expect(AI_PAGE_ROWS).toBe(50);
    expect(PAGE_ROWS).toBe(50);
  });

  it("the academy and the client each have an allowance above any one grant", () => {
    expect(AI_LIMIT_DEFAULTS.academy).toEqual({ perMinute: 600, perDay: 20_000 });
    expect(AI_LIMIT_DEFAULTS.client).toEqual({ perMinute: 3000, perDay: 100_000 });
  });

  it("a tool result is cut to one page of 50 rows", () => {
    const rows = Array.from({ length: 120 }, (_, i) => ({ handle: `h${i}` }));
    const { value, report } = guardModelFacts({ rows });
    expect(JSON.stringify(value).match(/"handle"/g)?.length).toBe(AI_PAGE_ROWS);
    expect(report.truncatedLists).toBe(1);
  });
});

describe("the academy's policy may only lower the numbers", () => {
  it("keeps a lower number and ignores a higher, zero, negative or fractional one", () => {
    expect(
      academyLimitOverride([
        { key: AI_LIMIT_SETTING.perMinute, value: 10 },
        { key: AI_LIMIT_SETTING.perDay, value: 500 },
      ]),
    ).toEqual({ perMinute: 10, perDay: 500 });
    for (const v of [61, 0, -1, 2.5, "10", null])
      expect(academyLimitOverride([{ key: AI_LIMIT_SETTING.perMinute, value: v }])).toEqual({});
    expect(academyLimitOverride([{ key: AI_LIMIT_SETTING.perDay, value: 2001 }])).toEqual({});
  });

  it("the setting refuses anything above the plan's default when it is saved", () => {
    expect(aiLimitSettingError("perMinute")(60)).toBeNull();
    expect(aiLimitSettingError("perMinute")(1)).toBeNull();
    expect(aiLimitSettingError("perMinute")(61)).toMatch(/1 to 60/);
    expect(aiLimitSettingError("perDay")(2000)).toBeNull();
    expect(aiLimitSettingError("perDay")(2001)).toMatch(/1 to 2000/);
    expect(aiLimitSettingError("perDay")(0)).not.toBeNull();
  });

  it("applies to grants and links only; the academy and client allowances are the platform's", () => {
    const o = { perMinute: 5, perDay: 50 };
    expect(limitsFor("grant", o)).toEqual(o);
    expect(limitsFor("link", o)).toEqual(o);
    expect(limitsFor("academy", o)).toEqual(AI_LIMIT_DEFAULTS.academy);
    expect(limitsFor("client", o)).toEqual(AI_LIMIT_DEFAULTS.client);
    expect(limitsFor("grant", null)).toEqual(AI_RATE_DEFAULTS);
  });
});

describe("counting a call", () => {
  it("admits the 60th call of a minute and refuses the 61st, with the seconds to the next minute", async () => {
    const s = memoryStore();
    const now = T0 + 15_000;
    for (let i = 0; i < 60; i++) expect(await takeAiCall(s, [grant()], now)).toEqual({ ok: true });
    const refused = await takeAiCall(s, [grant()], now);
    expect(refused).toMatchObject({
      ok: false,
      reason: "per_minute",
      subject: "grant",
      code: AI_LIMIT_CODE.per_minute,
      message: AI_LIMIT_MESSAGE.per_minute,
      retryAfter: 45,
    });
    // The refused call is not counted: the minute holds 60, the day 60.
    expect(s.value(aiLimitKey(grant(), "minute", now), "minute")).toBe(60);
    expect(s.value(aiLimitKey(grant(), "day", now), "day")).toBe(60);
    // The next minute takes calls again.
    expect(await takeAiCall(s, [grant()], T0 + 60_000)).toEqual({ ok: true });
  });

  it("refuses the 2,001st call of a day whatever the minute, until the next UTC day", async () => {
    const s = memoryStore();
    for (let i = 0; i < 2000; i++)
      expect(await takeAiCall(s, [grant()], T0 + Math.floor(i / 50) * 60_000)).toEqual({
        ok: true,
      });
    const later = T0 + 3 * 3_600_000;
    expect(await takeAiCall(s, [grant()], later)).toMatchObject({
      ok: false,
      reason: "per_day",
      code: "assistant_ai_limit_per_day",
      retryAfter: secondsToWindowEnd("day", later),
    });
    expect(await takeAiCall(s, [grant()], Date.UTC(2026, 11, 1, 0, 0, 1))).toEqual({ ok: true });
  });

  it("runs under the academy's lower numbers", async () => {
    const s = memoryStore();
    const low = grant("g1", limitsFor("grant", { perMinute: 3 }));
    for (let i = 0; i < 3; i++) expect((await takeAiCall(s, [low], T0)).ok).toBe(true);
    expect(await takeAiCall(s, [low], T0)).toMatchObject({ ok: false, reason: "per_minute" });
  });

  it("over the academy's allowance a fresh grant is refused too, and gives its count back", async () => {
    const s = memoryStore();
    const tight: AiLimitCall = {
      subject: "academy",
      id: "a1",
      limits: { perMinute: 2, perDay: 10 },
    };
    expect((await takeAiCall(s, [grant("g1"), tight], T0)).ok).toBe(true);
    expect((await takeAiCall(s, [grant("g2"), tight], T0)).ok).toBe(true);
    expect(await takeAiCall(s, [grant("g3"), tight], T0)).toMatchObject({
      ok: false,
      subject: "academy",
    });
    // g3's grant counters were taken back: it used nothing.
    expect(s.value(aiLimitKey(grant("g3"), "minute", T0), "minute")).toBe(0);
    expect(s.value(aiLimitKey(grant("g3"), "day", T0), "day")).toBe(0);
  });

  it("checks the narrowest subject first whatever order the caller gave", async () => {
    const s = memoryStore();
    const g = grant("g1", { perMinute: 1, perDay: 10 });
    expect((await takeAiCall(s, [client(), academy(), g], T0)).ok).toBe(true);
    expect(await takeAiCall(s, [client(), academy(), g], T0)).toMatchObject({ subject: "grant" });
    // The academy and client counters were given back for the refused call.
    expect(s.value(aiLimitKey(academy(), "minute", T0), "minute")).toBe(1);
    expect(s.value(aiLimitKey(client(), "minute", T0), "minute")).toBe(1);
  });

  it("refuses when the counters can't be read (fails closed) and gives back what it took", async () => {
    const s = memoryStore();
    let calls = 0;
    const flaky: AiLimitStore = {
      increment: async (k, w) => {
        calls++;
        if (calls === 3) throw new Error("cache down");
        return s.increment(k, w);
      },
      decrement: s.decrement,
    };
    expect(await takeAiCall(flaky, [grant(), academy()], T0)).toMatchObject({
      ok: false,
      reason: "unavailable",
      subject: null,
      code: "assistant_ai_limits_unavailable",
    });
    expect(s.value(aiLimitKey(grant(), "day", T0), "day")).toBe(0);
    expect(s.value(aiLimitKey(grant(), "minute", T0), "minute")).toBe(0);
  });

  it("a give-back that fails leaves the count higher (stricter), never lower", async () => {
    const s = memoryStore();
    const noBack: AiLimitStore = {
      increment: s.increment,
      decrement: async () => {
        throw new Error("cache down");
      },
    };
    const g = grant("g1", { perMinute: 1, perDay: 10 });
    expect((await takeAiCall(noBack, [g], T0)).ok).toBe(true);
    expect((await takeAiCall(noBack, [g], T0)).ok).toBe(false);
    expect(s.value(aiLimitKey(g, "minute", T0), "minute")).toBe(2);
  });

  it("counter keys carry the subject, the id and the UTC window, never anything else", () => {
    expect(aiLimitKey(grant("abc"), "minute", T0 + 59_999)).toEqual({
      bucket: "grant-m",
      key: "abc",
      window: String(Math.floor(T0 / 60_000)),
    });
    expect(aiLimitKey(academy("t"), "day", T0)).toEqual({
      bucket: "academy-d",
      key: "t",
      window: String(Math.floor(T0 / 86_400_000)),
    });
    expect(secondsToWindowEnd("minute", T0)).toBe(60);
    expect(secondsToWindowEnd("minute", T0 + 59_500)).toBe(1);
  });
});

describe("the grant an MCP call counts against", () => {
  it("is the connector grant, else the OAuth grant, else the person's own session", () => {
    expect(mcpLimitSubject({ connectorGrantId: "cg", oauthGrantId: "og", userId: "u" })).toEqual({
      kind: "grant",
      id: "c:cg",
    });
    expect(mcpLimitSubject({ connectorGrantId: null, oauthGrantId: "og", userId: "u" })).toEqual({
      kind: "grant",
      id: "o:og",
    });
    expect(mcpLimitSubject({ connectorGrantId: null, oauthGrantId: null, userId: "u" })).toEqual({
      kind: "grant",
      id: "s:u",
    });
  });
});

describe("kill switches at five levels", () => {
  const allOn: AiKillState = {
    platformOn: true,
    academyOn: true,
    channelOn: true,
    grantLive: true,
    clientBlocked: false,
  };

  it("are, top to bottom, the platform, the academy, the channel, the grant and the client", () => {
    expect(AI_KILL_LEVELS).toEqual(["platform", "academy", "channel", "grant", "client"]);
    expect(aiKillVerdict(allOn)).toEqual({ ok: true });
  });

  it("each level off answers its own fixed code and words", () => {
    const off: Record<(typeof AI_KILL_LEVELS)[number], Partial<AiKillState>> = {
      platform: { platformOn: false },
      academy: { academyOn: false },
      channel: { channelOn: false },
      grant: { grantLive: false },
      client: { clientBlocked: true },
    };
    for (const level of AI_KILL_LEVELS)
      expect(aiKillVerdict({ ...allOn, ...off[level] })).toEqual({
        ok: false,
        level,
        code: AI_KILL_CODE[level],
        message: AI_KILL_MESSAGE[level],
      });
  });

  it("the highest level off answers when several are off", () => {
    expect(aiKillVerdict({ ...allOn, platformOn: false, clientBlocked: true })).toMatchObject({
      level: "platform",
    });
    expect(aiKillVerdict({ ...allOn, grantLive: false, clientBlocked: true })).toMatchObject({
      level: "grant",
    });
    expect(aiKillVerdict({ ...allOn, academyOn: false, channelOn: false })).toMatchObject({
      level: "academy",
    });
  });

  it("no channel and no grant in play are not levels that refuse", () => {
    expect(aiKillVerdict({ ...allOn, channelOn: null, grantLive: null })).toEqual({ ok: true });
  });

  it("the platform and academy words are platform/ai's own", () => {
    expect(AI_KILL_MESSAGE.platform).toBe("Academorix AI is not available right now");
    expect(AI_KILL_MESSAGE.academy).toBe("Academorix AI is turned off for this academy");
    // Fixed words: the same string every time, no id, number or name in any of them.
    for (const m of Object.values(AI_KILL_MESSAGE)) expect(m).not.toMatch(/\d|\{|\$/);
  });

  it("platform/ai's availability answer maps to the platform or academy level", () => {
    expect(availabilityLevel({ on: true, reason: null })).toBeNull();
    expect(availabilityLevel({ on: false, reason: "platform_off" })).toBe("platform");
    expect(availabilityLevel({ on: false, reason: "academy_off" })).toBe("academy");
    // Off with no reason is the platform's off (fails closed either way).
    expect(availabilityLevel({ on: false, reason: null })).toBe("platform");
  });
});

describe("the operator's client block list", () => {
  it("matches a client id trimmed and in any letter case", () => {
    const list = new Set(["claude", "https://chat.example.com/oauth/client.json"]);
    expect(clientOnBlockList("claude", list)).toBe(true);
    expect(clientOnBlockList("  Claude ", list)).toBe(true);
    expect(clientOnBlockList("HTTPS://CHAT.EXAMPLE.COM/oauth/client.json", list)).toBe(true);
    expect(clientOnBlockList("chatgpt", list)).toBe(false);
    expect(clientOnBlockList(null, list)).toBe(false);
  });

  it("accepts 2 to 512 visible characters and nothing with spaces or control characters", () => {
    expect(normaliseAiClientId("cursor")).toBe("cursor");
    expect(normaliseAiClientId("a")).toBeNull();
    expect(normaliseAiClientId("x".repeat(513))).toBeNull();
    expect(normaliseAiClientId("two words")).toBeNull();
    expect(normaliseAiClientId("tab\there")).toBeNull();
    expect(normaliseAiClientId("nul\u0000")).toBeNull();
    expect(normaliseAiClientId(undefined)).toBeNull();
  });
});
