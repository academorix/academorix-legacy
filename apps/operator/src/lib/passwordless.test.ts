import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { test } from "node:test";

import {
  challengeOf,
  CODE_REFUSAL_COPY,
  codeBlocked,
  codeRefusal,
  cleanEmailCode,
  emailCodeComplete,
  emailSignInProblem,
  enrolmentNotInvited,
  newVerifier,
  passkeyProblem,
  PENDING_TTL_MS,
  readPending,
  requestProblemCopy,
  resendLeft,
  tokenFromHash,
} from "./passwordless.ts";

const random = (b: Uint8Array<ArrayBuffer>) => webcrypto.getRandomValues(b);
const digest = (d: Uint8Array<ArrayBuffer>) => webcrypto.subtle.digest("SHA-256", d);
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

test("the code step: what this tab knows before it sends the code", () => {
  const verifier = newVerifier(random);
  const pending = { verifier, email: "Op@Example.test", at: now - 60_000 };
  const expiresAt = now + 9 * 60_000;
  assert.equal(codeBlocked(pending, " op@example.test ", expiresAt, now), null);
  // The request's ten minutes are over.
  assert.equal(codeBlocked(pending, "op@example.test", now, now), "expired");
  // No verifier in this tab, or another address was asked for since.
  assert.equal(codeBlocked(null, "op@example.test", expiresAt, now), "other_browser");
  assert.equal(codeBlocked(pending, "other@example.test", expiresAt, now), "other_browser");
});

test("each refusal of a code has its own line", () => {
  const err = (code: string, detail?: string) => ({ name: "IdentityError", code, detail });
  const live = now + 60_000;
  const invalid = err("invalid_code", "OPERATOR_SIGN_IN_INVALID_CODE");
  assert.equal(codeRefusal(invalid, live, now), "invalid");
  // The server answers a lapsed request as a wrong code; the page's clock says "expired".
  assert.equal(codeRefusal(invalid, now - 1, now), "expired");
  assert.equal(codeRefusal(err("unknown", "OPERATOR_SIGN_IN_VOID"), live, now), "too_many");
  assert.equal(
    codeRefusal(err("unknown", "OPERATOR_LINK_OTHER_BROWSER"), live, now),
    "other_browser",
  );
  assert.equal(codeRefusal(err("rate_limited"), live, now), "rate_limited");
  assert.equal(codeRefusal(new TypeError("fetch failed"), live, now), "network");
  // A password refusal is never shown as a wrong code.
  assert.equal(codeRefusal(err("unknown", "OPS_IS_PASSWORDLESS"), live, now), "generic");
  assert.deepEqual(CODE_REFUSAL_COPY, {
    invalid: "ops.signIn.codeRefused",
    expired: "ops.signIn.codeExpired",
    too_many: "ops.signIn.codeVoid",
    other_browser: "ops.signIn.otherBrowser",
    rate_limited: "auth.field.rateLimited",
    network: "auth.error.network",
    generic: "auth.signIn.error.generic",
  });
});

test("a refused request for the email never says whether the address is known", () => {
  const err = (code: string, detail?: string) => ({ name: "IdentityError", code, detail });
  assert.equal(requestProblemCopy(err("rate_limited")), "auth.field.rateLimited");
  assert.equal(requestProblemCopy(err("network")), "auth.error.network");
  assert.equal(
    requestProblemCopy(err("unknown", "OPERATOR_SIGN_IN_BAD_REQUEST")),
    "ops.signIn.requestFailed",
  );
});
