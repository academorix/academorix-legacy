import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { roleless, sessionStatus } from "../session-status.function";

/*
 * ACA-2852: the account page (/account on the sign-in host) is for a person with no academy or no
 * console role, so the session gate must keep their session there, never send them to sign-up.
 */

describe("the account page's session", () => {
  it("runs without a console role, like the other pages of the sign-in host", () => {
    assert.equal(roleless("/account"), true);
    assert.equal(roleless("/accounts"), false);
    assert.equal(roleless("/account/x"), false);
  });

  it("is ready for a signed-in person whose `me` has no console role", () => {
    const base = { signedIn: true, hasMe: true, hasRole: false, meFailed: false };
    assert.equal(sessionStatus({ ...base, path: "/account" }), "ready");
    assert.equal(sessionStatus({ ...base, path: "/teams" }), "loading");
  });

  it("is ready for a person in no academy, whose `me` is refused", () => {
    const i = { signedIn: true, hasMe: false, hasRole: false, meFailed: true };
    assert.equal(sessionStatus({ ...i, path: "/account" }), "ready");
  });

  it("sends a signed-out visitor to sign-in", () => {
    const i = { signedIn: false, hasMe: false, hasRole: false, meFailed: false };
    assert.equal(sessionStatus({ ...i, path: "/account" }), "signed_out");
  });
});
