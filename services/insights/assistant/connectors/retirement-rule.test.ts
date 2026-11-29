import { describe, expect, it } from "vitest";

import { legacyMcpPath, mayMintPastedToken, needsGrant, PASTED_TOKEN_RETIRED } from "./retirement";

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

describe("needsGrant and mayMintPastedToken", () => {
  it("the grant is looked up only where OAuth or the consent is on", () => {
    expect(needsGrant({ retired: false, consentOn: false })).toBe(false);
    expect(needsGrant({ retired: true, consentOn: false })).toBe(true);
    expect(needsGrant({ retired: false, consentOn: true })).toBe(true);
  });

  it("no pasted token is minted once OAuth is on; before that, as today", () => {
    expect(mayMintPastedToken({ retired: true })).toBe(false);
    expect(mayMintPastedToken({ retired: false })).toBe(true);
  });

  it("the refusal has one stable code", () =>
    expect(PASTED_TOKEN_RETIRED).toBe("assistant_connector_token_retired"));
});
