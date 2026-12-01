import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { wasntMePagePath, wasntMeRefusal, wasntMeTokenFrom, wasntMeView } from "../wasnt-me";

/*
 * "This wasn't me" (ACA-2901 f4): the page's token, screens and refusals, without React.
 */

const TOKEN = `wm1.${"a".repeat(96)}.${"b".repeat(43)}`;

describe("the link's token", () => {
  it("is read from the page's query when it has the link's shape", () => {
    assert.equal(wasntMeTokenFrom(`?token=${TOKEN}`), TOKEN);
    assert.equal(wasntMeTokenFrom(`?token=${encodeURIComponent(TOKEN)}&x=1`), TOKEN);
  });

  it("is null when missing or malformed (nothing is sent)", () => {
    for (const q of ["", "?token=", "?token=abc", `?token=wm2.${"a".repeat(30)}.${"b".repeat(43)}`])
      assert.equal(wasntMeTokenFrom(q), null, q);
  });

  it("sign-in comes back to this exact page, never with the token (ACA-2952)", () => {
    assert.equal(wasntMePagePath(TOKEN), "/security/wasnt-me");
  });
});

describe("the page's screen", () => {
  it("signed out goes to sign-in; signed in always stops at the choice", () => {
    assert.equal(wasntMeView({ token: TOKEN, status: "signed_out", phase: "idle" }), "sign_in");
    assert.equal(wasntMeView({ token: TOKEN, status: "loading", phase: "idle" }), "loading");
    // Nothing ends on load: a signed-in member still has to press the button.
    assert.equal(wasntMeView({ token: TOKEN, status: "ready", phase: "idle" }), "ask");
  });

  it("a page without a token is invalid whatever the session", () => {
    assert.equal(wasntMeView({ token: null, status: "ready", phase: "idle" }), "invalid");
    assert.equal(wasntMeView({ token: null, status: "signed_out", phase: "idle" }), "invalid");
  });

  it("the confirmation stays once the sessions ended (the session is gone too)", () => {
    for (const status of ["ready", "signed_out", "loading"] as const)
      assert.equal(wasntMeView({ token: TOKEN, status, phase: "done" }), "done");
  });

  it("a used or expired link says so, signed in or not", () => {
    assert.equal(wasntMeView({ token: TOKEN, status: "ready", phase: "used" }), "used");
    assert.equal(wasntMeView({ token: TOKEN, status: "signed_out", phase: "expired" }), "expired");
  });
});

describe("the server's refusals", () => {
  it("step_up_required opens Confirm it's you (the sign-in or step-up check)", () => {
    assert.equal(wasntMeRefusal("step_up_required"), "confirm");
  });

  it("the link's own refusals keep their meaning", () => {
    assert.equal(wasntMeRefusal("identity_wasnt_me_link_used"), "used");
    assert.equal(wasntMeRefusal("identity_wasnt_me_link_expired"), "expired");
    // Another member's link reads as a broken one: the page never learns more.
    assert.equal(wasntMeRefusal("identity_wasnt_me_link_invalid"), "invalid");
  });

  it("a stale session signs in again; anything else is a plain failure", () => {
    assert.equal(wasntMeRefusal("identity_session_has_ended_sign_in_again"), "sign_in_again");
    assert.equal(wasntMeRefusal(undefined), "failed");
    assert.equal(wasntMeRefusal("internal"), "failed");
  });
});
