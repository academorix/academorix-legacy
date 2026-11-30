import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { FLAG_CATALOGUE } from "@academorix/api";

import {
  isSensitiveMobileRoute,
  mobileChatAllowed,
  mobileChatAttributes,
  shouldLoadMobileChat,
} from "../support-chat.function";

describe("mobileChatAllowed (criterion 6.10)", () => {
  it("the app keeps no copy of the platform switch: the server's answer decides", () => {
    // `support.chat.mobile` is the support service's setting only (settings-read.ts); a flag of
    // the same name in the client catalogue could disagree with it, so there is none.
    expect(Object.keys(FLAG_CATALOGUE)).not.toContain("support.chat.mobile");
    const source = readFileSync(new URL("../support-chat.function.ts", import.meta.url), "utf8");
    expect(source).not.toMatch(/useFlag\(/);
  });

  it("allows a guardian (family persona) only with consent recorded", () => {
    expect(mobileChatAllowed({ guardianConsent: true, persona: "family" })).toBe(true);
    expect(mobileChatAllowed({ guardianConsent: true, persona: "guardian" })).toBe(true);
    expect(mobileChatAllowed({ guardianConsent: false, persona: "family" })).toBe(false);
  });

  it("never allows coaches, athletes or a signed-out app", () => {
    for (const persona of ["coach", "athlete", null] as const)
      expect(mobileChatAllowed({ guardianConsent: true, persona })).toBe(false);
  });
});

describe("shouldLoadMobileChat (criteria 6.7–6.11)", () => {
  const ok = {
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
