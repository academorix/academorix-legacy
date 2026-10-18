import { describe, expect, it } from "vitest";

import { clientFlags, FLAG_CATALOGUE } from "@academorix/api";

import {
  isSensitiveMobileRoute,
  mobileChatAllowed,
  mobileChatAttributes,
  shouldLoadMobileChat,
} from "./support-chat";

describe("mobileChatAllowed (criterion 6.10)", () => {
  it("reads the platform flag support.chat.mobile: off by default everywhere", () => {
    const def = FLAG_CATALOGUE["support.chat.mobile"];
    expect(def.default).toEqual({ development: false, staging: false, production: false });
    expect(def.tenantOverridable).toBe(false);
    const flagOn = clientFlags("production", undefined)["support.chat.mobile"];
    expect(mobileChatAllowed({ flagOn, guardianConsent: true, persona: "family" })).toBe(false);
  });

  it("an operator's override in the Member Config turns it on", () => {
    const flagOn = clientFlags("production", {
      source: "store",
      values: { "support.chat.mobile": true },
    })["support.chat.mobile"];
    expect(mobileChatAllowed({ flagOn, guardianConsent: true, persona: "family" })).toBe(true);
  });

  it("allows a guardian (family persona) only with the flag on and consent recorded", () => {
    expect(mobileChatAllowed({ flagOn: true, guardianConsent: true, persona: "family" })).toBe(
      true,
    );
    expect(mobileChatAllowed({ flagOn: true, guardianConsent: true, persona: "guardian" })).toBe(
      true,
    );
    expect(mobileChatAllowed({ flagOn: true, guardianConsent: false, persona: "family" })).toBe(
      false,
    );
    expect(mobileChatAllowed({ flagOn: false, guardianConsent: true, persona: "family" })).toBe(
      false,
    );
  });

  it("never allows coaches, athletes or a signed-out app", () => {
    for (const persona of ["coach", "athlete", null] as const)
      expect(mobileChatAllowed({ flagOn: true, guardianConsent: true, persona })).toBe(false);
  });
});

describe("shouldLoadMobileChat (criteria 6.7–6.11)", () => {
  const ok = {
    flagOn: true,
    guardianConsent: true,
    persona: "family" as const,
    enabled: true,
    appId: "abc123",
    intercomUserJwt: "jwt",
    pathname: "/help",
    impersonating: false,
  };

  it("boots for a consenting guardian when the server enables chat", () => {
    expect(shouldLoadMobileChat(ok)).toBe(true);
  });

  it("never boots on a sensitive route", () => {
    for (const pathname of ["/medical", "/medical/ath_1", "/safety", "/safety/pickup/ath_1?x=1"])
      expect(shouldLoadMobileChat({ ...ok, pathname })).toBe(false);
    expect(isSensitiveMobileRoute("/medicalnotes")).toBe(false);
  });

  it("never boots while impersonating, when the server says no, or without an identity", () => {
    expect(shouldLoadMobileChat({ ...ok, impersonating: true })).toBe(false);
    expect(shouldLoadMobileChat({ ...ok, enabled: false })).toBe(false);
    expect(shouldLoadMobileChat({ ...ok, appId: null })).toBe(false);
    expect(shouldLoadMobileChat({ ...ok, appId: "bad id/" })).toBe(false);
    expect(shouldLoadMobileChat({ ...ok, intercomUserJwt: "" })).toBe(false);
  });

  it("still needs the flag, consent and a guardian", () => {
    expect(shouldLoadMobileChat({ ...ok, flagOn: false })).toBe(false);
    expect(shouldLoadMobileChat({ ...ok, guardianConsent: false })).toBe(false);
    expect(shouldLoadMobileChat({ ...ok, persona: "coach" })).toBe(false);
  });
});

describe("mobileChatAttributes (criterion 6.9)", () => {
  it("keeps only allow-listed string attributes", () => {
    expect(
      mobileChatAttributes({
        user_id: "usr_1",
        role: "guardian",
        academy_name: "",
        plan: null,
        name: "Sara",
        email: "x@example.com",
        locale: { nested: true },
      }),
    ).toEqual({ user_id: "usr_1", role: "guardian" });
    expect(mobileChatAttributes(null)).toEqual({});
  });
});
