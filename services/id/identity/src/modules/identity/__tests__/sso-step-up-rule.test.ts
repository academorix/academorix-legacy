import { describe, expect, it } from "vitest";

import {
  applyForceReauth,
  authnInstantOf,
  authTimeOf,
  REAUTH_SKEW_MS,
  reauthenticatedSince,
  safeStepUpPath,
  stepUpConfirms,
  stepUpReturnUrl,
} from "../actions/sso-step-up-rule";

/* The single sign-on step-up's rules (AuthRealmStates F; sso-step-up-rule.ts). */

describe("whose confirmation counts", () => {
  it("the person who asked, by their linked subject", () => {
    const proof = { linkedUserId: "usr_khalid", emailUserId: null, emailOnDomain: false };
    expect(stepUpConfirms("usr_khalid", proof)).toBe(true);
  });

  it("the person who asked, by their address on a verified domain", () => {
    const proof = { linkedUserId: null, emailUserId: "usr_khalid", emailOnDomain: true };
    expect(stepUpConfirms("usr_khalid", proof)).toBe(true);
  });

  it("never another person: another user's answer does not count for the one who asked", () => {
    expect(
      stepUpConfirms("usr_khalid", {
        linkedUserId: "usr_mariam",
        emailUserId: null,
        emailOnDomain: false,
      }),
    ).toBe(false);
    expect(
      stepUpConfirms("usr_khalid", {
        linkedUserId: null,
        emailUserId: "usr_mariam",
        emailOnDomain: true,
      }),
    ).toBe(false);
  });

  it("a linked subject decides on its own, even when the address would match", () => {
    expect(
      stepUpConfirms("usr_khalid", {
        linkedUserId: "usr_mariam",
        emailUserId: "usr_khalid",
        emailOnDomain: true,
      }),
    ).toBe(false);
  });

  it("an address off the verified domains, or no one who asked, confirms nothing", () => {
    expect(
      stepUpConfirms("usr_khalid", {
        linkedUserId: null,
        emailUserId: "usr_khalid",
        emailOnDomain: false,
      }),
    ).toBe(false);
    expect(
      stepUpConfirms(null, { linkedUserId: "usr_khalid", emailUserId: null, emailOnDomain: true }),
    ).toBe(false);
  });
});

describe("where the browser comes back", () => {
  it("keeps a plain path of the realm host", () => {
    expect(safeStepUpPath("/sso-confirmed")).toBe("/sso-confirmed");
    expect(safeStepUpPath("/requests/req_1/view?tab=record")).toBe(
      "/requests/req_1/view?tab=record",
    );
  });

  it("drops anything that could leave the host", () => {
    for (const bad of [
      "//evil.example/x",
      "https://evil.example",
      "/\\evil.example",
      "/a//b",
      "javascript:alert(1)",
      "relative/path",
      "",
      null,
      undefined,
      `/${"a".repeat(600)}`,
    ])
      expect(safeStepUpPath(bad)).toBe("/");
    expect(safeStepUpPath("/x#token=secret")).toBe("/x");
  });

  it("carries the outcome in the fragment, never a token", () => {
    expect(stepUpReturnUrl("oversight.nysa.example", "/sso-confirmed", "confirmed")).toBe(
      "https://oversight.nysa.example/sso-confirmed#sso_step_up=confirmed",
    );
    expect(
      stepUpReturnUrl("oversight.nysa.example", "//evil.example", "failed", "not_the_same_person"),
    ).toBe("https://oversight.nysa.example/#sso_step_up=failed&reason=not_the_same_person");
  });
});

describe("a step-up is a real sign-in at the provider, not a bounce on its live session", () => {
  const STARTED = Date.parse("2026-11-28T10:00:00Z");
  const NOW = STARTED + 90_000;

  it("asks an OIDC provider to sign the person in again: prompt=login and max_age=0", () => {
    const url = applyForceReauth(new URL("https://login.nysa.example/authorize?client_id=c"));
    expect(url.searchParams.get("prompt")).toBe("login");
    expect(url.searchParams.get("max_age")).toBe("0");
    expect(url.searchParams.get("client_id")).toBe("c");
  });

  it("reads the ID token's auth_time in milliseconds, and nothing else as one", () => {
    expect(authTimeOf({ auth_time: STARTED / 1000 })).toBe(STARTED);
    expect(authTimeOf({})).toBeNull();
    expect(authTimeOf({ auth_time: "1764324000" })).toBeNull();
    expect(authTimeOf({ auth_time: 0 })).toBeNull();
    expect(authTimeOf({ auth_time: Number.NaN })).toBeNull();
  });

  it("reads the SAML assertion's AuthnInstant, with or without a namespace prefix", () => {
    const xml = `<saml:Assertion><saml:AuthnStatement AuthnInstant="2026-11-28T10:01:00Z" SessionIndex="_s"><saml:AuthnContext/></saml:AuthnStatement></saml:Assertion>`;
    expect(authnInstantOf(xml)).toBe(STARTED + 60_000);
    expect(
      authnInstantOf(`<AuthnStatement SessionIndex="x" AuthnInstant="2026-11-28T10:00:30.000Z">`),
    ).toBe(STARTED + 30_000);
    expect(authnInstantOf("<saml:Assertion><saml:AuthnStatement/></saml:Assertion>")).toBeNull();
    expect(authnInstantOf(`<AuthnStatement AuthnInstant="yesterday">`)).toBeNull();
  });

  it("accepts a sign-in made during this round trip", () => {
    expect(reauthenticatedSince(STARTED + 30_000, STARTED, NOW)).toBe(true);
    // A provider clock a little behind ours is still this round trip.
    expect(reauthenticatedSince(STARTED - REAUTH_SKEW_MS, STARTED, NOW)).toBe(true);
  });

  it("refuses a stale sign-in: the provider answered from a session it already held", () => {
    expect(reauthenticatedSince(STARTED - REAUTH_SKEW_MS - 1, STARTED, NOW)).toBe(false);
    expect(reauthenticatedSince(STARTED - 3_600_000, STARTED, NOW)).toBe(false);
  });

  it("refuses a missing moment and one from the future beyond the skew", () => {
    expect(reauthenticatedSince(null, STARTED, NOW)).toBe(false);
    expect(reauthenticatedSince(undefined, STARTED, NOW)).toBe(false);
    expect(reauthenticatedSince(Number.NaN, STARTED, NOW)).toBe(false);
    expect(reauthenticatedSince(NOW + REAUTH_SKEW_MS + 1, STARTED, NOW)).toBe(false);
  });
});
