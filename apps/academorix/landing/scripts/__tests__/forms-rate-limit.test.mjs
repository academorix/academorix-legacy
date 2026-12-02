/**
 * L.6: the landing forms' limiter (src/functions/forms/rate-limit.function.ts) — the in-memory window, its
 * Retry-After, and the edge binding layered on top (refusal, outage = allowed).
 * Run: `pnpm --filter @academorix/landing test`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import "../../../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs";

const { EMAIL_RULE, IP_RULE, limitBoth, rateLimit, resetRateLimit } =
  await import("../../src/functions/forms/rate-limit.function.ts");

const T0 = 1_800_000_000_000;

test("allows IP_RULE.limit hits per window, then 429 with the seconds left", () => {
  resetRateLimit();
  for (let i = 0; i < IP_RULE.limit; i++) assert.equal(rateLimit("ip:a", IP_RULE, T0).ok, true);
  const refused = rateLimit("ip:a", IP_RULE, T0 + 30_000);
  assert.equal(refused.ok, false);
  assert.equal(refused.retryAfter, IP_RULE.windowMs / 1000 - 30);
  assert.equal(rateLimit("ip:b", IP_RULE, T0).ok, true); // another key
  assert.equal(rateLimit("ip:a", IP_RULE, T0 + IP_RULE.windowMs).ok, true); // next window
});

test("the per-email rule is its own, longer window", () => {
  resetRateLimit();
  for (let i = 0; i < EMAIL_RULE.limit; i++)
    assert.equal(rateLimit("email:x", EMAIL_RULE, T0).ok, true);
  const refused = rateLimit("email:x", EMAIL_RULE, T0);
  assert.equal(refused.ok, false);
  assert.equal(refused.retryAfter, EMAIL_RULE.windowMs / 1000);
});

test("the edge binding refuses on its own count; an outage falls back to memory", async () => {
  resetRateLimit();
  const no = { limit: async () => ({ success: false }) };
  const broken = {
    limit: async () => {
      throw new Error("binding down");
    },
  };
  const refused = await limitBoth("ip:c", IP_RULE, no, T0);
  assert.deepEqual(refused, { ok: false, retryAfter: 60 });
  assert.equal((await limitBoth("ip:d", IP_RULE, broken, T0)).ok, true);
  assert.equal((await limitBoth("ip:e", IP_RULE, null, T0)).ok, true);
});

test("memory refuses before the binding is asked", async () => {
  resetRateLimit();
  let asked = 0;
  const yes = {
    limit: async () => {
      asked++;
      return { success: true };
    },
  };
  for (let i = 0; i < IP_RULE.limit; i++) await limitBoth("ip:f", IP_RULE, yes, T0);
  assert.equal((await limitBoth("ip:f", IP_RULE, yes, T0)).ok, false);
  assert.equal(asked, IP_RULE.limit);
});

test("the Oversight briefing endpoint exists, shares the one handler, and validates its own fields", async () => {
  const { readFileSync } = await import("node:fs");
  const route = readFileSync(
    new URL("../../src/app/api/forms/oversight/route.ts", import.meta.url),
    "utf8",
  );
  assert.match(route, /formHandler\("oversight"\)/);
  const { FORM_SCHEMAS } = await import("../../src/functions/forms/schemas.function.ts");
  const ok = {
    name: "Huda Al Mansoori",
    email: "huda@authority.example",
    organization: "Sports Authority",
    role: "licensing",
    scope: "federation",
    consent: true,
  };
  assert.equal(FORM_SCHEMAS.oversight.safeParse(ok).success, true);
  for (const bad of [
    { ...ok, consent: false },
    { ...ok, role: "owner" },
    { ...ok, scope: "everything" },
    { ...ok, organization: "A" },
    { ...ok, email: "not-an-email" },
    { ...ok, message: "x".repeat(2001) },
  ])
    assert.equal(FORM_SCHEMAS.oversight.safeParse(bad).success, false);
});
