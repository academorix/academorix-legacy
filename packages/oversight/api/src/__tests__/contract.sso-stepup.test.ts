import { describe, expect, it } from "vitest";

import { apiFailure, AUTHORITIES, key, makeAuth, MINUTE } from "../testing/auth-test-kit";
import { isSsoReauthRequired, OVERSIGHT_STEP_UP, ssoReauthProvider } from "../index";

/*
 * AUTH, single sign-on step-up before a named record (board AuthRealmStates F): in the authority's
 * realm a record that names a person opens only within ten minutes of a confirmation through the
 * authority's own provider. A recent sign-in or an authenticator code is not enough; another
 * official's confirmation never counts. `beginSsoStepUp` starts it (identity
 * `POST /identity/me/step-up/sso`); the demo's provider answers at once for the person who asked.
 */

const open = (t: ReturnType<typeof makeAuth>) => t.api.getRequestView({ requestId: "REQ-none" });
const HOST = "oversight.nysa.example";

describe("the named-record calls", () => {
  it("are the ones that ask for the single sign-on confirmation", () => {
    const named = Object.entries(OVERSIGHT_STEP_UP)
      .filter(([, purpose]) => purpose === "named_record")
      .map(([method]) => method)
      .sort();
    expect(named).toEqual([
      "createRequest",
      "getRequestView",
      "openAcademyDocument",
      "openEvidenceDocument",
      "openRequestView",
    ]);
  });
});

describe.each(AUTHORITIES)("single sign-on step-up (%s)", (authorityId) => {
  it("refuses a named record with a stale or absent confirmation, naming the provider", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    await t.api.demo!.setDemoAuth({ stepUp: "stale", idempotencyKey: key() });
    const e = await apiFailure(() => open(t));
    expect(e.code).toBe("permission_denied");
    expect(isSsoReauthRequired(e)).toBe(true);
    expect(e.details[0]).toEqual({ field: "purpose", message: "named_record" });
    expect(ssoReauthProvider(e)).toBeTruthy();
    const { auth } = await t.api.getSession();
    expect(auth.ssoConfirmedAt ?? null).toBeNull();
  });

  it("an authenticator code is not enough for a named record", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    await t.api.demo!.setDemoAuth({ stepUp: "stale", idempotencyKey: key() });
    const { secondFactorCode } = await t.api.demo!.getDemoAuthSamples();
    const done = await t.api.completeStepUp({ code: secondFactorCode });
    expect(done.outcome).toBe("elevated");
    expect(isSsoReauthRequired(await apiFailure(() => open(t)))).toBe(true);
  });

  it("opens the named record after a fresh confirmation, for ten minutes", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    await t.api.demo!.setDemoAuth({ stepUp: "stale", idempotencyKey: key() });
    const start = await t.api.beginSsoStepUp({ returnHost: HOST, returnPath: "/sso-confirmed" });
    expect(start.startUrl).toBe("/sso-confirmed#sso_step_up=confirmed");
    expect(start.provider).toBeTruthy();
    const { auth } = await t.api.getSession();
    expect(auth.ssoConfirmedAt).toBeTruthy();
    // Past the confirmation, the record's own rules answer (no such request), not the step-up.
    const after = await apiFailure(() => open(t));
    expect(isSsoReauthRequired(after)).toBe(false);
    expect(after.reason).not.toBe("reauth_required");
    // And again after ten minutes.
    t.advance(10 * MINUTE + 1000);
    expect(isSsoReauthRequired(await apiFailure(() => open(t)))).toBe(true);
  });

  it("never counts another official's confirmation, nor another session's", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    await t.api.demo!.setDemoAuth({ stepUp: "stale", idempotencyKey: key() });
    await t.api.beginSsoStepUp({ returnHost: HOST, returnPath: "/sso-confirmed" });
    // Another official signs in on this device: their session carries no confirmation.
    await t.signInAs("chairman");
    expect((await t.api.getSession()).auth.ssoConfirmedAt ?? null).toBeNull();
    // The first official again, in a new session: the stamp was that session's, not the person's.
    await t.signInAs("head_of_licensing");
    await t.api.demo!.setDemoAuth({ stepUp: "stale", idempotencyKey: key() });
    expect((await t.api.getSession()).auth.ssoConfirmedAt ?? null).toBeNull();
    expect(isSsoReauthRequired(await apiFailure(() => open(t)))).toBe(true);
  });

  it("keeps a plain path to come back to, and asks for the host", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const evil = await t.api.beginSsoStepUp({ returnHost: HOST, returnPath: "//evil.example" });
    expect(evil.startUrl).toBe("/#sso_step_up=confirmed");
    const e = await apiFailure(() => t.api.beginSsoStepUp({ returnHost: " ", returnPath: "/" }));
    expect(e.code).toBe("invalid_argument");
  });
});
