import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { test } from "node:test";

import {
  challengeOf,
  cleanEmailCode,
  emailCodeComplete,
  emailSignInProblem,
  enrolmentNotInvited,
  newVerifier,
  passkeyProblem,
  PENDING_TTL_MS,
  readPending,
  resendLeft,
  tokenFromHash,
} from "./passwordless.ts";

const random = (b: Uint8Array) => webcrypto.getRandomValues(b);
const digest = (d: Uint8Array) => webcrypto.subtle.digest("SHA-256", d);
const now = Date.parse("2026-11-13T12:00:00Z");

test("a verifier is 32 random bytes and its challenge is its SHA-256, both base64url", async () => {
  const a = newVerifier(random);
  const b = newVerifier(random);
  assert.match(a, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(a, b);
  assert.match(await challengeOf(a, digest), /^[A-Za-z0-9_-]{43}$/);
  assert.equal(await challengeOf(a, digest), await challengeOf(a, digest));
  assert.notEqual(await challengeOf(a, digest), await challengeOf(b, digest));
  // A known vector: SHA-256("abc").
  assert.equal(await challengeOf("abc", digest), "ungWv48Bz-pBQUDeXa4iI7ADYaOWF3qctBD_YfIAFa0");
});

test("the stored request is read back only while it can still work", () => {
  const verifier = newVerifier(random);
  const raw = (over: object = {}) =>
    JSON.stringify({ verifier, email: "op@example.test", at: now - 60_000, ...over });
  assert.deepEqual(readPending(raw(), now), {
    verifier,
    email: "op@example.test",
    at: now - 60_000,
  });
  assert.equal(readPending(raw({ at: now - PENDING_TTL_MS - 1 }), now), null);
  assert.equal(readPending(raw({ at: now + 10 * 60_000 }), now), null);
  assert.equal(readPending(raw({ verifier: "short" }), now), null);
  assert.equal(readPending(raw({ email: 5 }), now), null);
  assert.equal(readPending("not json", now), null);
  assert.equal(readPending(null, now), null);
});

test("the link's token is read from the fragment only", () => {
  const token = "a".repeat(43);
  assert.equal(tokenFromHash(`#t=${token}`), token);
  assert.equal(tokenFromHash(`t=${token}`), token);
  assert.equal(tokenFromHash(""), null);
  assert.equal(tokenFromHash("#t=short"), null);
  assert.equal(tokenFromHash("#t=has spaces and <tags>"), null);
  assert.equal(tokenFromHash("#x=1"), null);
});

test("the resend countdown", () => {
  assert.equal(resendLeft(now, now, 45), 45);
  assert.equal(resendLeft(now - 10_000, now, 45), 35);
  assert.equal(resendLeft(now - 44_100, now, 45), 1);
  assert.equal(resendLeft(now - 45_000, now, 45), 0);
  assert.equal(resendLeft(now - 90_000, now, 45), 0);
});

test("the emailed code: digits only, paste works, six to submit", () => {
  assert.equal(cleanEmailCode("123 456"), "123456");
  assert.equal(cleanEmailCode("12-34-56-78"), "123456");
  assert.equal(cleanEmailCode("abc"), "");
  assert.equal(emailCodeComplete("123456"), true);
  assert.equal(emailCodeComplete("12345"), false);
  assert.equal(emailCodeComplete("1234567"), false);
});

test("a refusal says which line to show", () => {
  const err = (code: string, detail?: string) => ({ name: "IdentityError", code, detail });
  assert.equal(emailSignInProblem(err("unknown", "OPERATOR_LINK_OTHER_BROWSER")), "other_browser");
  assert.equal(emailSignInProblem(err("unknown", "OPERATOR_SIGN_IN_VOID")), "void");
  assert.equal(emailSignInProblem(err("invalid_code", "OPERATOR_SIGN_IN_INVALID_CODE")), "invalid");
  assert.equal(emailSignInProblem(err("link_expired")), "invalid");
  assert.equal(emailSignInProblem(err("rate_limited")), "rate_limited");
  assert.equal(emailSignInProblem(err("network")), "network");
  assert.equal(emailSignInProblem(new TypeError("fetch failed")), "network");
  assert.equal(emailSignInProblem(err("unknown")), "generic");
  assert.equal(emailSignInProblem(null), "generic");
});

test("a passkey that was not used is never a silent failure", () => {
  assert.equal(passkeyProblem({ code: "cancelled" }, ""), "none_used");
  assert.equal(passkeyProblem({}, "NotAllowedError"), "none_used");
  assert.equal(passkeyProblem({}, "AbortError"), "none_used");
  assert.equal(passkeyProblem({}, "NotSupportedError"), "unsupported");
  assert.equal(passkeyProblem({ code: "network" }, ""), "network");
  assert.equal(passkeyProblem({}, "UnknownError"), "generic");
});

test("an enrolment refused for want of an invite is recognised", () => {
  assert.equal(enrolmentNotInvited({ detail: "OPERATOR_ENROLMENT_NOT_INVITED" }), true);
  assert.equal(enrolmentNotInvited({ detail: "SOMETHING_ELSE" }), false);
  assert.equal(enrolmentNotInvited(null), false);
});
