import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  authRefusalOf,
  endedKey,
  ssoProviderOf,
  ssoStepUpOutcomeOf,
  stepUpWhyOf,
} from "../auth-errors.function.ts";
import {
  invitationAcceptForm,
  invitationTokenOf,
  nextPath,
  signInStartUrl,
} from "../signin-url.function.ts";

describe("auth refusals", () => {
  it("reads the platform's reasons", () => {
    assert.equal(
      authRefusalOf({ code: "failed_precondition", reason: "second_factor_required" }),
      "second_factor_required",
    );
    assert.equal(
      authRefusalOf({ code: "permission_denied", reason: "reauth_required" }),
      "step_up_required",
    );
    assert.equal(
      authRefusalOf({ code: "not_found", reason: "principal_not_allowed" }),
      "not_available",
    );
    assert.equal(
      authRefusalOf({ code: "not_found", reason: "authority_principal_required" }),
      "not_available",
    );
  });
  it("any other error, and anything that is not one, is none", () => {
    assert.equal(authRefusalOf({ code: "not_found" }), null);
    assert.equal(authRefusalOf({ code: "permission_denied", reason: "read_only" }), null);
    assert.equal(authRefusalOf(null), null);
    assert.equal(authRefusalOf("x"), null);
  });
  it("a step-up says why: the purpose the answer names, or the realm's second factor", () => {
    assert.equal(
      stepUpWhyOf({
        reason: "reauth_required",
        details: [{ field: "purpose", message: "approval" }],
      }),
      "approval",
    );
    assert.equal(
      stepUpWhyOf({
        reason: "reauth_required",
        details: [{ field: "purpose", message: "nonsense" }],
      }),
      "security_setting",
    );
    assert.equal(stepUpWhyOf({ reason: "reauth_required" }), "security_setting");
    assert.equal(stepUpWhyOf({ reason: "second_factor_required" }), "second_factor");
  });
  it("a session that ended has words: with a reason, or when this page had one", () => {
    assert.equal(endedKey("session_idle", false), "idle");
    assert.equal(endedKey("session_expired", false), "expired");
    assert.equal(endedKey("session_revoked", true), "revoked");
    assert.equal(endedKey(null, true), "gone");
    assert.equal(endedKey(undefined, false), null);
  });
});

describe("the sign-in link", () => {
  it("goes to the Worker's start with the page to open and the hints", () => {
    assert.equal(signInStartUrl("/requests?tab=open"), "/auth/start?next=%2Frequests%3Ftab%3Dopen");
    assert.equal(
      signInStartUrl("/", { method: "sso", provider: "okta" }),
      "/auth/start?next=%2F&method=sso&provider=okta",
    );
  });
  it("lands on the page the person was on, never on a route of the Worker or a state page", () => {
    assert.equal(nextPath("/requests", "?tab=open"), "/requests?tab=open");
    for (const p of [
      "/auth/start",
      "/api/x",
      "/signed-out",
      "/invitation/abc",
      "//evil.example",
      "evil",
    ])
      assert.equal(nextPath(p), "/", p);
  });
  it("an invitation continues through the Worker, the token in a form body (ACA-2952 u5)", () => {
    const tok = "fake-invitation-0002";
    assert.deepEqual(invitationAcceptForm(tok), {
      action: "/auth/invitation",
      fields: [["token", tok]],
    });
    // The action is a bare path: no URL carries the token.
    assert.ok(!invitationAcceptForm(tok).action.includes(tok));
  });
  it("the invitation page reads its token from the fragment only (ACA-2952 u5)", () => {
    const tok = "fake-invitation-0002";
    assert.equal(invitationTokenOf(`#token=${tok}`), tok);
    assert.equal(invitationTokenOf(`#x=1&token=${tok}`), tok);
    assert.equal(invitationTokenOf(""), null);
    assert.equal(invitationTokenOf("#token=short"), null);
    assert.equal(invitationTokenOf("#token=a b<script>"), null);
  });
});

describe("the single sign-on step-up before a named record (board AuthRealmStates F)", () => {
  const refused = {
    code: "permission_denied",
    reason: "sso_reauth_required",
    details: [
      { field: "purpose", message: "named_record" },
      { field: "provider", message: " NYSA single sign-on " },
    ],
  };

  it("is its own refusal, not the code step-up", () => {
    assert.equal(authRefusalOf(refused), "sso_reauth_required");
    assert.equal(
      authRefusalOf({ code: "permission_denied", reason: "reauth_required" }),
      "step_up_required",
    );
  });

  it("names the provider when the answer does, else nothing", () => {
    assert.equal(ssoProviderOf(refused), "NYSA single sign-on");
    assert.equal(ssoProviderOf({ ...refused, details: [] }), null);
    assert.equal(ssoProviderOf({ code: "permission_denied", reason: "reauth_required" }), null);
    assert.equal(ssoProviderOf(null), null);
  });

  it("reads the provider's return from the fragment", () => {
    assert.deepEqual(ssoStepUpOutcomeOf("#sso_step_up=confirmed"), { outcome: "confirmed" });
    assert.deepEqual(ssoStepUpOutcomeOf("#sso_step_up=failed&reason=not_the_same_person"), {
      outcome: "failed",
      reason: "not_the_same_person",
    });
    assert.deepEqual(ssoStepUpOutcomeOf("#sso_step_up=failed&reason=<b>"), {
      outcome: "failed",
      reason: null,
    });
    assert.equal(ssoStepUpOutcomeOf(""), null);
    assert.equal(ssoStepUpOutcomeOf("#token=x"), null);
  });
});
