import { describe, expect, it } from "vitest";

import { safeStepUpPath, stepUpConfirms, stepUpReturnUrl } from "./sso-step-up-rule";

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
