// ACA-1059: the form bot check is first-party by default; Turnstile is an opt-in residency
// exception that widens the policy on form pages only and is named in the notice.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { botCheckLabels, siteBotCheck } from "../../src/functions/bot-check.function.ts";
import {
  CONTENT_SECURITY_POLICY,
  formPageContentSecurityPolicy,
  TURNSTILE_ORIGIN,
} from "../../src/functions/security-headers.function.mjs";

test("first-party (and anything unknown) keeps the site policy unchanged", () => {
  for (const v of ["first-party", undefined, "", "TURNSTILE", "recaptcha"]) {
    assert.equal(formPageContentSecurityPolicy(v), CONTENT_SECURITY_POLICY);
    assert.equal(siteBotCheck(v), "first-party");
  }
  assert.ok(!CONTENT_SECURITY_POLICY.includes("cloudflare"));
});

test("turnstile adds Cloudflare to script-src and frame-src only", () => {
  const csp = formPageContentSecurityPolicy("turnstile");
  const d = Object.fromEntries(
    csp.split("; ").map((x) => [x.split(" ")[0], x.split(" ").slice(1).join(" ")]),
  );
  assert.equal(d["script-src"], `'self' 'unsafe-inline' ${TURNSTILE_ORIGIN}`);
  assert.equal(d["frame-src"], TURNSTILE_ORIGIN);
  assert.equal(d["connect-src"], "'self'");
  assert.equal(d["frame-ancestors"], "'none'");
  assert.equal(siteBotCheck("turnstile"), "turnstile");
});

test("the turnstile notice names Cloudflare in every language; first-party does not", () => {
  for (const locale of ["en", "ar", "ru"]) {
    const l = botCheckLabels(locale);
    assert.match(l.notice.turnstile, /Cloudflare/);
    assert.doesNotMatch(l.notice["first-party"], /Cloudflare/);
    for (const v of [l.honeypot, l.checking, l.failed]) assert.ok(v.trim());
  }
  // Each written language has its own words.
  assert.notEqual(botCheckLabels("ar").notice.turnstile, botCheckLabels("en").notice.turnstile);
  assert.notEqual(botCheckLabels("ru").notice.turnstile, botCheckLabels("en").notice.turnstile);
  // A language the table is not written in reads English, never nothing.
  for (const locale of ["fr", "hi", "zh-Hans"])
    assert.deepEqual(botCheckLabels(locale), botCheckLabels("en"), locale);
});

test("the bot check no longer leans on the retired classic labels file", () => {
  // The classic labels file (lib/labels.ts, later src/functions/labels.function.ts) went with the
  // v2 view (ACA-1122); the fallback to English is the file's own.
  const src = readFileSync(
    new URL("../../src/functions/bot-check.function.ts", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(src, /from\s+["']\.\/labels(\.function)?(\.ts)?["']/);
  assert.doesNotMatch(src, /classicTable\(/);
});
