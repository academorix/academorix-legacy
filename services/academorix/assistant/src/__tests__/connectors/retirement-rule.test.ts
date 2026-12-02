import { describe, expect, it } from "vitest";

import {
  legacyMcpPath,
  mayManageGrants,
  mayMintPastedToken,
  needsGrant,
  PASTED_TOKEN_RETIRED,
} from "../../modules/ai_consent/functions/connectors/retirement";

/*
 * The pasted connector token's retirement (ACA-2726), as a pure rule: where OAuth is on, no new
 * token, an old one only through its live grant, and the session alone never again; where OAuth
 * is off, exactly what `ai.connectors.consent` decided before.
 */

describe("legacyMcpPath", () => {
  it("OAuth and consent both off: the session alone, exactly as before (a token is ignored)", () => {
    expect(legacyMcpPath({ retired: false, consentOn: false, grant: false })).toEqual({
      ok: true,
      via: "session",
    });
    expect(legacyMcpPath({ retired: false, consentOn: false, grant: true })).toEqual({
      ok: true,
      via: "session",
    });
  });

  it("consent on, OAuth off: a live grant, or consent required", () => {
    expect(legacyMcpPath({ retired: false, consentOn: true, grant: true })).toEqual({
      ok: true,
      via: "grant",
    });
    expect(legacyMcpPath({ retired: false, consentOn: true, grant: false })).toEqual({
      ok: false,
      refusal: "consent_required",
    });
  });

  it("retired: a token minted before keeps working through its live grant", () => {
    for (const consentOn of [true, false])
      expect(legacyMcpPath({ retired: true, consentOn, grant: true })).toEqual({
        ok: true,
        via: "grant",
      });
  });

  it("retired: the session alone never reaches the tools, even with the consent switched off", () => {
    expect(legacyMcpPath({ retired: true, consentOn: false, grant: false })).toEqual({
      ok: false,
      refusal: "connect_with_oauth",
    });
  });

  it("retired: an expired, revoked or someone else's token (no live grant) is told to connect with OAuth", () => {
    expect(legacyMcpPath({ retired: true, consentOn: true, grant: false })).toEqual({
      ok: false,
      refusal: "connect_with_oauth",
    });
  });
});

describe("needsGrant, mayMintPastedToken and mayManageGrants", () => {
  it("the grant is looked up only where OAuth or the consent is on", () => {
    expect(needsGrant({ retired: false, consentOn: false })).toBe(false);
    expect(needsGrant({ retired: true, consentOn: false })).toBe(true);
    expect(needsGrant({ retired: false, consentOn: true })).toBe(true);
  });

  it("no pasted token is minted once OAuth is on; before that, as today", () => {
    expect(mayMintPastedToken({ retired: true })).toBe(false);
    expect(mayMintPastedToken({ retired: false })).toBe(true);
  });

  it("Connected apps lists and revokes wherever a kept token can still work", () => {
    expect(mayManageGrants({ retired: false, consentOn: false })).toBe(false);
    expect(mayManageGrants({ retired: false, consentOn: true })).toBe(true);
    expect(mayManageGrants({ retired: true, consentOn: true })).toBe(true);
    // OAuth on, consent off: an old token still works through its grant, so it stays revocable.
    expect(mayManageGrants({ retired: true, consentOn: false })).toBe(true);
    // Every state where a grant's token reaches the tools is one where the person can revoke it.
    for (const retired of [true, false])
      for (const consentOn of [true, false]) {
        const p = legacyMcpPath({ retired, consentOn, grant: true });
        const viaGrant = p.ok && p.via === "grant";
        expect(mayManageGrants({ retired, consentOn })).toBe(viaGrant);
      }
  });

  it("the refusal has one stable code", () =>
    expect(PASTED_TOKEN_RETIRED).toBe("assistant_connector_token_retired"));
});
