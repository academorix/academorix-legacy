import { describe, expect, it } from "vitest";

import {
  botCheckMode,
  botCheckPagePlan,
  checkFormSubmission,
  DEFAULT_BOT_CHECK,
  FIRST_PARTY_CHECK,
  issueChallenge,
  leadingZeroBits,
  solveWork,
  workDone,
  type BotCheckDeps,
  type BotCheckInput,
} from "../bot-check.function";
import forms from "../settings-definitions.function";

const KEY = "test-signing-key";
const HOST = "falcons.academorix.com";
const T0 = 1_800_000_000_000;
/** A low difficulty keeps the tests fast; the floor check is tested on its own. */
const challenge = (over: Partial<{ host: string; now: number; difficulty: number }> = {}) =>
  issueChallenge(KEY, over.host ?? HOST, over.now ?? T0, "nonce-1", over.difficulty ?? 16);

function deps(over: Partial<BotCheckDeps> = {}): BotCheckDeps & { claimed: string[] } {
  const claimed: string[] = [];
  return {
    claimed,
    withinLimits: async () => true,
    claimNonce: async (n) => {
      if (claimed.includes(n)) return false;
      claimed.push(n);
      return true;
    },
    ...over,
  };
}

function input(over: Partial<BotCheckInput> = {}): BotCheckInput {
  const c = over.challenge ?? challenge();
  return {
    mode: "first-party",
    key: KEY,
    host: HOST,
    challenge: c,
    honeypot: "",
    work: solveWork(c) ?? undefined,
    now: T0 + 10_000,
    ...over,
  };
}

describe("the setting", () => {
  it("defaults to first-party and reads anything unknown as first-party", () => {
    expect(DEFAULT_BOT_CHECK).toBe("first-party");
    expect(botCheckMode(undefined)).toBe("first-party");
    expect(botCheckMode("TURNSTILE")).toBe("first-party");
    expect(botCheckMode("first-party")).toBe("first-party");
    expect(botCheckMode("turnstile")).toBe("turnstile");
  });

  it("is a platform + tenant setting, first-party by default, that an academy may only tighten", () => {
    const def = forms["sites.forms.botCheck"];
    expect(def.default).toBe("first-party");
    expect(def.scopes).toEqual(["platform", "tenant"]);
    expect(def.stricterOnly).toEqual({ kind: "rank" });
    expect(def.ui?.options?.map((o) => o.id)).toEqual(["first-party", "turnstile"]);
    expect(def.validate?.("turnstile", { parent: null })).toBeNull();
    expect(def.validate?.("recaptcha", { parent: null })).not.toBeNull();
  });

  it("loads no third party and sends nothing to one unless the academy opts in", () => {
    expect(botCheckPagePlan("first-party")).toEqual({
      thirdPartyOrigins: [],
      noticeNamesCloudflare: false,
      sentToThirdParty: false,
    });
    const t = botCheckPagePlan("turnstile");
    expect(t.thirdPartyOrigins).toEqual(["https://challenges.cloudflare.com"]);
    expect(t.noticeNamesCloudflare).toBe(true);
    expect(t.sentToThirdParty).toBe(true);
  });
});

describe("proof of work", () => {
  it("counts leading zero bits", () => {
    expect(leadingZeroBits(new Uint8Array([0, 0, 0x0f]))).toBe(20);
    expect(leadingZeroBits(new Uint8Array([0x80]))).toBe(0);
    expect(leadingZeroBits(new Uint8Array([0, 1]))).toBe(15);
  });

  it("accepts a solution and refuses a wrong or malformed counter", () => {
    const c = challenge();
    const n = solveWork(c);
    expect(n).not.toBeNull();
    expect(workDone(c, n!)).toBe(true);
    expect(workDone(c, "-1")).toBe(false);
    expect(workDone(c, "1e5")).toBe(false);
    expect(workDone(c, "9".repeat(FIRST_PARTY_CHECK.maxCounterDigits + 1))).toBe(false);
  });
});

describe("first-party check", () => {
  it("passes a person's submission and claims the nonce once", async () => {
    const d = deps();
    expect(await checkFormSubmission(input(), d)).toEqual({ ok: true });
    expect(d.claimed).toEqual(["nonce-1"]);
    expect(await checkFormSubmission(input(), d)).toEqual({ ok: false, reason: "replayed" });
  });

  it("refuses over the rate limit before anything else", async () => {
    const d = deps({ withinLimits: async () => false });
    expect(await checkFormSubmission(input({ honeypot: "x" }), d)).toEqual({
      ok: false,
      reason: "rate_limited",
    });
    expect(d.claimed).toEqual([]);
  });

  it("refuses a filled honeypot without burning the nonce", async () => {
    const d = deps();
    expect(await checkFormSubmission(input({ honeypot: "http://spam" }), d)).toEqual({
      ok: false,
      reason: "honeypot",
    });
    expect(d.claimed).toEqual([]);
  });

  it("refuses a forged, edited or too easy challenge", async () => {
    const c = challenge();
    for (const bad of [
      { ...c, signature: "AAAA" },
      { ...c, issuedAt: c.issuedAt - 60_000 },
      { ...c, nonce: "nonce-2" },
      issueChallenge("another-key", HOST, T0, "nonce-1"),
      challenge({ difficulty: 4 }),
    ])
      expect(await checkFormSubmission(input({ challenge: bad }), deps())).toEqual({
        ok: false,
        reason: "challenge",
      });
  });

  it("refuses a challenge signed for another host", async () => {
    const c = challenge({ host: "other.academorix.com" });
    expect(await checkFormSubmission(input({ challenge: c, work: solveWork(c)! }), deps())).toEqual(
      { ok: false, reason: "host" },
    );
  });

  it("refuses a form sent too fast or too late", async () => {
    expect(await checkFormSubmission(input({ now: T0 + 500 }), deps())).toEqual({
      ok: false,
      reason: "too_fast",
    });
    expect(
      await checkFormSubmission(input({ now: T0 + FIRST_PARTY_CHECK.maxAgeMs + 1 }), deps()),
    ).toEqual({ ok: false, reason: "expired" });
  });

  it("refuses a missing or wrong proof of work without burning the nonce", async () => {
    const d = deps();
    expect(await checkFormSubmission(input({ work: undefined }), d)).toEqual({
      ok: false,
      reason: "work",
    });
    const c = challenge();
    const wrong = [...Array(50).keys()].map(String).find((n) => !workDone(c, n))!;
    expect(await checkFormSubmission(input({ work: wrong }), d)).toEqual({
      ok: false,
      reason: "work",
    });
    expect(d.claimed).toEqual([]);
  });

  it("never calls Cloudflare", async () => {
    let called = false;
    const d = deps({
      verifyTurnstile: async () => {
        called = true;
        return true;
      },
    });
    expect(await checkFormSubmission(input({ turnstileToken: "tok" }), d)).toEqual({ ok: true });
    expect(called).toBe(false);
  });
});

describe("turnstile check (opt-in)", () => {
  const t = (over: Partial<BotCheckInput> = {}) =>
    input({ mode: "turnstile", work: undefined, turnstileToken: "tok", ...over });

  it("passes with Cloudflare's yes and still runs the first-party checks", async () => {
    const d = deps({ verifyTurnstile: async (tok) => tok === "tok" });
    expect(await checkFormSubmission(t(), d)).toEqual({ ok: true });
    expect(await checkFormSubmission(t(), d)).toEqual({ ok: false, reason: "replayed" });
    expect(await checkFormSubmission(t({ honeypot: "x" }), d)).toEqual({
      ok: false,
      reason: "honeypot",
    });
    expect(await checkFormSubmission(t({ now: T0 + 1 }), d)).toEqual({
      ok: false,
      reason: "too_fast",
    });
  });

  it("fails closed: no token, no verifier or Cloudflare's no", async () => {
    expect(
      await checkFormSubmission(
        t({ turnstileToken: undefined }),
        deps({ verifyTurnstile: async () => true }),
      ),
    ).toEqual({ ok: false, reason: "turnstile" });
    expect(await checkFormSubmission(t(), deps())).toEqual({ ok: false, reason: "turnstile" });
    expect(await checkFormSubmission(t(), deps({ verifyTurnstile: async () => false }))).toEqual({
      ok: false,
      reason: "turnstile",
    });
  });
});
