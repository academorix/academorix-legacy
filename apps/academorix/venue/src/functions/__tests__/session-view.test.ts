import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { isAnswer, sessionView } from "../session-view.function.ts";

const base = {
  signedIn: true as boolean | undefined,
  checkFailed: false,
  hasMe: false,
  meError: null as unknown,
  unauthenticated: false,
};

describe("Venue's session view", () => {
  it("waits for the start-up check, then for the member", () => {
    assert.equal(sessionView({ ...base, signedIn: undefined }), "loading");
    assert.equal(sessionView(base), "loading");
    assert.equal(sessionView({ ...base, hasMe: true }), "ready");
  });

  it("a visitor with no session, or an expired one, goes to sign-in", () => {
    assert.equal(sessionView({ ...base, signedIn: false }), "signed_out");
    assert.equal(sessionView({ ...base, unauthenticated: true }), "signed_out");
  });

  it("a read that got no answer is an outage with Retry, never a role message", () => {
    assert.equal(sessionView({ ...base, checkFailed: true, signedIn: undefined }), "outage");
    assert.equal(sessionView({ ...base, meError: new TypeError("Failed to fetch") }), "outage");
    assert.equal(sessionView({ ...base, meError: { status: 503 } }), "outage");
  });

  it("a real answer (a 4xx) is the app's to show: the route says what the person may see", () => {
    assert.equal(sessionView({ ...base, meError: { code: "permission_denied" } }), "ready");
    assert.equal(sessionView({ ...base, meError: { status: 403 } }), "ready");
  });

  it("tells an answer from a missing one", () => {
    assert.equal(isAnswer({ code: "not_found" }), true);
    assert.equal(isAnswer({ statusCode: 429 }), true);
    assert.equal(isAnswer({ statusCode: 500 }), false);
    assert.equal(isAnswer("boom"), false);
    assert.equal(isAnswer(null), false);
  });
});
