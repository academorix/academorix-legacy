import { errorCodeOf } from "@academorix/domain";
import { APIError } from "encore.dev/api";
import { describe, expect, it } from "vitest";

import { PLATFORM_REASON_CODES } from "../../packages/academorix/oversight-api/src/core/reason-codes";
import { hasFreshSsoStepUp, requireFreshSsoStepUp, SSO_STEP_UP_MAX_AGE_MS } from "./step-up";
import { SSO_STEP_UP_REFUSAL_CODE } from "./step-up-window";

/*
 * The single sign-on step-up before a named record (AuthRealmStates F; lib/step-up.ts). The stamp
 * is the session's own (identity sso-step-up.ts); this is the window it opens.
 */

const now = Date.parse("2026-11-28T08:42:00Z");
const ago = (ms: number) => new Date(now - ms).toISOString();

/** The refusal's stable code, or null when the call went through. */
function refusal(run: () => void): string | null {
  try {
    run();
    return null;
  } catch (e) {
    if (e instanceof APIError) return errorCodeOf(e.details) ?? null;
    throw e;
  }
}

describe("hasFreshSsoStepUp", () => {
  it("opens named records for ten minutes after a confirmation", () => {
    expect(SSO_STEP_UP_MAX_AGE_MS).toBe(10 * 60_000);
    expect(hasFreshSsoStepUp({ ssoStepUpAt: ago(0) }, now)).toBe(true);
    expect(hasFreshSsoStepUp({ ssoStepUpAt: ago(SSO_STEP_UP_MAX_AGE_MS) }, now)).toBe(true);
  });

  it("refuses a stale, absent, malformed or far-future stamp", () => {
    expect(hasFreshSsoStepUp({ ssoStepUpAt: ago(SSO_STEP_UP_MAX_AGE_MS + 1) }, now)).toBe(false);
    // Board F: confirmed 38 minutes ago is not enough.
    expect(hasFreshSsoStepUp({ ssoStepUpAt: ago(38 * 60_000) }, now)).toBe(false);
    expect(hasFreshSsoStepUp({ ssoStepUpAt: null }, now)).toBe(false);
    expect(hasFreshSsoStepUp({}, now)).toBe(false);
    expect(hasFreshSsoStepUp({ ssoStepUpAt: "yesterday" }, now)).toBe(false);
    expect(hasFreshSsoStepUp({ ssoStepUpAt: ago(-5 * 60_000) }, now)).toBe(false);
  });

  it("uses the realm's own stepUp.minutes, as the apps do: 5 and 30", () => {
    // Five: the server no longer allows ten.
    expect(hasFreshSsoStepUp({ ssoStepUpAt: ago(4 * 60_000), stepUpMinutes: 5 }, now)).toBe(true);
    expect(hasFreshSsoStepUp({ ssoStepUpAt: ago(6 * 60_000), stepUpMinutes: 5 }, now)).toBe(false);
    // Thirty: the server no longer refuses after ten.
    expect(hasFreshSsoStepUp({ ssoStepUpAt: ago(25 * 60_000), stepUpMinutes: 30 }, now)).toBe(true);
    expect(hasFreshSsoStepUp({ ssoStepUpAt: ago(31 * 60_000), stepUpMinutes: 30 }, now)).toBe(
      false,
    );
    expect(
      refusal(() =>
        requireFreshSsoStepUp({ ssoStepUpAt: ago(25 * 60_000), stepUpMinutes: 30 }, now),
      ),
    ).toBeNull();
  });

  it("never counts inside an Impersonation Session", () => {
    const actingFor = {
      operatorUserID: "usr_op",
      operatorName: "Op",
      grantID: "sag_op",
      grantScope: "academy",
      sessionID: "ims_op",
      special: false,
      expiresAt: ago(-60_000),
    };
    expect(hasFreshSsoStepUp({ ssoStepUpAt: ago(1_000), actingFor }, now)).toBe(false);
  });
});

describe("requireFreshSsoStepUp", () => {
  it("lets a fresh confirmation through", () => {
    expect(refusal(() => requireFreshSsoStepUp({ ssoStepUpAt: ago(60_000) }, now))).toBeNull();
  });

  it("refuses a stale or absent one with sso_reauth_required", () => {
    expect(refusal(() => requireFreshSsoStepUp({ ssoStepUpAt: ago(11 * 60_000) }, now))).toBe(
      "sso_reauth_required",
    );
    expect(refusal(() => requireFreshSsoStepUp({}, now))).toBe("sso_reauth_required");
  });

  it("throws the Oversight contract's code for the reason, the constant (ACA-2630)", () => {
    const code = refusal(() => requireFreshSsoStepUp({}, now));
    expect(code).toBe(SSO_STEP_UP_REFUSAL_CODE);
    expect(code).toBe(PLATFORM_REASON_CODES.sso_reauth_required);
  });

  it("an authenticator step-up is not a single sign-on confirmation", () => {
    const codeOnly = { secondFactorAt: ago(1_000), ssoStepUpAt: null };
    expect(refusal(() => requireFreshSsoStepUp(codeOnly, now))).toBe("sso_reauth_required");
  });
});
