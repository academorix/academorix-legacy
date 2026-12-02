/**
 * The pure rules: the flag mirror, the request parser, the scrubber, Turnstile, the visitor key,
 * the counters and the answer's cost and headers.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { creditsFor, gatewayHeaders } from "../src/answer.ts";
import { GLOBAL_PER_HOUR, reserveCredits, settleCredits, takeQuestion } from "../src/counters.ts";
import { FLAGS_OFF, parseFlagMirror, publicAnswersOn } from "../src/flags.ts";
import { asPublicLocale, PUBLIC_LOCALES } from "../src/locales.ts";
import { parseAnswerBody, QUESTION_MAX } from "../src/request.ts";
import { findPersonalData, scrubQuestion } from "../src/scrub.ts";
import { SITEVERIFY_URL, verifyTurnstile } from "../src/turnstile.ts";
import { visitorKey } from "../src/visitor.ts";
import { ALL_ON, MemoryStorage } from "./fakes.ts";

test("flag mirror: all three switches must be literally true", () => {
  assert.equal(publicAnswersOn(parseFlagMirror(JSON.stringify(ALL_ON))), true);
  assert.equal(
    publicAnswersOn(parseFlagMirror(JSON.stringify({ ...ALL_ON, "ai.publicHelp": 1 }))),
    false,
  );
  assert.deepEqual(parseFlagMirror("[]"), FLAGS_OFF);
  assert.deepEqual(parseFlagMirror(null), FLAGS_OFF);
  assert.equal(
    parseFlagMirror(JSON.stringify({ ...ALL_ON, "ai.publicHelp.dailyCapCredits": -5 }))
      .dailyCapCredits,
    0,
  );
});

test("request: fifteen locales, anything else reads as English", () => {
  assert.equal(PUBLIC_LOCALES.length, 15);
  assert.equal(asPublicLocale("zh-Hans"), "zh-Hans");
  assert.equal(asPublicLocale("xx"), "en");
  const ok = parseAnswerBody(JSON.stringify({ question: " hi\u0000 there ", turnstileToken: "t" }));
  assert.ok(ok.ok && ok.value.question === "hi there" && ok.value.locale === "en");
});

test("request: refusals", () => {
  const code = (b: unknown) => {
    const r = parseAnswerBody(typeof b === "string" ? b : JSON.stringify(b));
    return r.ok ? "ok" : r.code;
  };
  assert.equal(code("nope"), "body_not_json");
  assert.equal(
    code({ question: "x".repeat(QUESTION_MAX + 1), turnstileToken: "t" }),
    "question_invalid",
  );
  assert.equal(code({ question: "q" }), "token_invalid");
  assert.equal(
    code({
      question: "q",
      turnstileToken: "t",
      context: { v: 1, app: "console", route: "people" },
    }),
    "context_invalid",
  );
  assert.equal(
    code({
      question: "q",
      turnstileToken: "t",
      context: { v: 1, app: "landing", route: "help.x" },
    }),
    "context_invalid",
  );
  assert.equal(
    code({
      question: "q",
      turnstileToken: "t",
      context: { v: 1, app: "site", route: "site.home" },
    }),
    "context_invalid",
  );
  assert.equal(
    code({ question: "q", turnstileToken: "t", tenant: "ten_abcd1234" }),
    "unknown_field",
  );
  assert.equal(
    code({
      question: "q",
      turnstileToken: "t",
      context: { v: 1, app: "landing", route: "landing.pricing" },
    }),
    "ok",
  );
});

test("scrub: emails, phones and prefixed ids; prices and dates stay", () => {
  assert.equal(
    scrubQuestion("mail a.b@example.org or +44 20 7946 0958 about usr_Ab12Cd34"),
    "mail [email] or [phone] about [id]",
  );
  const keep = "Plans from AED 1,499 since 2026-11-27, 10 seats";
  assert.equal(scrubQuestion(keep), keep);
  assert.deepEqual(findPersonalData(keep), []);
  assert.deepEqual(findPersonalData("٠٥٠١٢٣٤٥٦٧"), ["phone"]);
});

test("turnstile: no token or secret never calls out; network errors fail closed", async () => {
  let calls = 0;
  const fetchFn = async () => {
    calls++;
    throw new Error("down");
  };
  assert.equal(await verifyTurnstile("", "s", fetchFn), false);
  assert.equal(await verifyTurnstile("t", "", fetchFn), false);
  assert.equal(calls, 0);
  assert.equal(await verifyTurnstile("t", "s", fetchFn), false);
  const wrongAction = async (url: string) => {
    assert.equal(url, SITEVERIFY_URL);
    return Response.json({ success: true, action: "contact-form" });
  };
  assert.equal(await verifyTurnstile("t", "s", wrongAction), false);
});

test("visitor key: hashed, salted, changes every day, never the address", async () => {
  const a = await visitorKey("203.0.113.7", "salt", new Date("2026-12-01T01:00:00Z"));
  const b = await visitorKey("203.0.113.7", "salt", new Date("2026-12-01T23:00:00Z"));
  const c = await visitorKey("203.0.113.7", "salt", new Date("2026-12-02T01:00:00Z"));
  const d = await visitorKey("203.0.113.7", "other", new Date("2026-12-01T01:00:00Z"));
  assert.match(a, /^[0-9a-f]{32}$/);
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.notEqual(a, d);
  assert.ok(!a.includes("203"));
});

test("counters: the global hourly cap, and the hour turning drops old keys", async () => {
  const s = new MemoryStorage();
  const t = new Date("2026-12-01T10:00:00Z");
  await s.put("hour", "2026-12-01T10");
  await s.put("g:2026-12-01T10", GLOBAL_PER_HOUR);
  assert.equal(await takeQuestion(s, "a".repeat(32), t), "global_limit");
  const next = new Date("2026-12-01T11:00:00Z");
  assert.equal(await takeQuestion(s, "a".repeat(32), next), "ok");
  assert.equal(s.data.has("g:2026-12-01T10"), false);
});

test("counters: daily and monthly caps, settle never below zero, old days dropped", async () => {
  const s = new MemoryStorage();
  const day1 = new Date("2026-12-01T10:00:00Z");
  assert.equal(await reserveCredits(s, 3, { daily: 5, monthly: 100 }, day1), "ok");
  assert.equal(await reserveCredits(s, 3, { daily: 5, monthly: 100 }, day1), "daily_cap");
  await settleCredits(s, 3, 0, day1);
  await settleCredits(s, 3, 0, day1);
  assert.equal(s.data.get("d:2026-12-01"), 0);
  assert.equal(await reserveCredits(s, 3, { daily: 50, monthly: 2 }, day1), "monthly_cap");
  const day2 = new Date("2026-12-02T10:00:00Z");
  assert.equal(await reserveCredits(s, 1, { daily: 5, monthly: 100 }, day2), "ok");
  assert.equal(s.data.has("d:2026-12-01"), false);
});

test("answer: credits round up; the cache TTL is capped at 24 hours; 0 skips the cache", () => {
  assert.equal(creditsFor({ inputTokens: 1, outputTokens: 0 }, 4, 20), 1);
  assert.equal(creditsFor({ inputTokens: 0, outputTokens: 0 }, 4, 20), 0);
  assert.equal(gatewayHeaders("t", "999999")["cf-aig-cache-ttl"], "86400");
  assert.equal(gatewayHeaders("t", "0")["cf-aig-skip-cache"], "true");
  assert.equal(gatewayHeaders("t", "0")["cf-aig-cache-ttl"], undefined);
});
