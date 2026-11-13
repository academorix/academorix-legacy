import { describe, expect, it } from "vitest";

import { clientFlags, FLAG_CATALOGUE } from "@academorix/api";

import {
  chatwootEvent,
  chatwootIdentityScript,
  chatwootNavigation,
  chatwootWidgetUrl,
  isSensitiveMobileRoute,
  mobileChatAllowed,
  mobileChatAttributes,
  mobileChatwootAttributes,
  mobileChatwootConfig,
  shouldLoadMobileChat,
  shouldLoadMobileChatwoot,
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

describe("Chatwoot on mobile (same gate, server-signed identity)", () => {
  const identity = {
    baseUrl: "https://support.academorix.com",
    websiteToken: "AbCdEf123456",
    identifier: "usr_1",
    identifierHash: "b".repeat(64),
    attributes: {
      role: "guardian",
      academy_id: "ten_1",
      academy_name: "Falcons",
      plan: "pro",
      locale: "ar",
    },
  };
  const config = { baseUrl: "https://support.academorix.com", websiteToken: "AbCdEf123456" };
  const gate = {
    flagOn: true,
    guardianConsent: true,
    persona: "family" as const,
    provider: "chatwoot",
    enabled: true,
    identity,
    config,
    pathname: "/help",
    impersonating: false,
  };

  it("opens only for a consenting guardian, the Chatwoot provider and a signed identity", () => {
    expect(shouldLoadMobileChatwoot(gate)).toBe(true);
    expect(shouldLoadMobileChatwoot({ ...gate, flagOn: false })).toBe(false);
    expect(shouldLoadMobileChatwoot({ ...gate, guardianConsent: false })).toBe(false);
    expect(shouldLoadMobileChatwoot({ ...gate, persona: "coach" })).toBe(false);
    expect(shouldLoadMobileChatwoot({ ...gate, provider: "intercom" })).toBe(false);
    expect(shouldLoadMobileChatwoot({ ...gate, provider: "none" })).toBe(false);
    expect(shouldLoadMobileChatwoot({ ...gate, enabled: false })).toBe(false);
    expect(shouldLoadMobileChatwoot({ ...gate, impersonating: true })).toBe(false);
    expect(shouldLoadMobileChatwoot({ ...gate, config: null })).toBe(false);
    expect(shouldLoadMobileChatwoot({ ...gate, pathname: "/medical/x" })).toBe(false);
    expect(
      shouldLoadMobileChatwoot({ ...gate, identity: { ...identity, identifierHash: "x" } }),
    ).toBe(false);
  });

  it("the inbox comes from EXPO_PUBLIC_CHATWOOT_* first, else the server; pinned origins only", () => {
    const env = {
      baseUrl: "https://support.staging.academorix.online/",
      websiteToken: "EnvToken1234",
    };
    expect(mobileChatwootConfig(env, identity)).toEqual({
      baseUrl: "https://support.staging.academorix.online",
      websiteToken: "EnvToken1234",
    });
    // Any other host is refused, from the build or from the server.
    expect(
      mobileChatwootConfig(
        { baseUrl: "https://chat.example.test", websiteToken: "EnvToken1234" },
        {
          baseUrl: "https://evil.example",
          websiteToken: "AbCdEf123456",
        },
      ),
    ).toBeNull();
    expect(mobileChatwootConfig({}, identity)).toEqual(config);
    expect(
      mobileChatwootConfig({ baseUrl: "http://x.test", websiteToken: "EnvToken1234" }, null),
    ).toBeNull();
    expect(mobileChatwootConfig({}, null)).toBeNull();
  });

  it("the widget URL carries the public token and language only", () => {
    expect(chatwootWidgetUrl(config, "ar")).toBe(
      "https://support.academorix.com/widget?website_token=AbCdEf123456&locale=ar",
    );
  });

  it("the identity script carries the HMAC, allow-listed attributes and no person's name", () => {
    const script = chatwootIdentityScript(
      {
        ...identity,
        attributes: { ...identity.attributes, name: "Laila", child: "Omar" } as never,
      },
      "ar",
      true,
      "https://support.academorix.com",
    );
    expect(script).toContain(identity.identifierHash);
    expect(script).toContain("guardian · Falcons");
    expect(script).not.toContain("Laila");
    expect(script).not.toContain("Omar");
    expect(script).toContain('\\"darkMode\\":\\"dark\\"');
    expect(Object.keys(mobileChatwootAttributes(identity.attributes)).sort()).toEqual([
      "academy_id",
      "academy_name",
      "locale",
      "plan",
      "role",
    ]);
    // A hostile value stays inside its JSON string.
    const hostile = chatwootIdentityScript(
      { ...identity, attributes: { ...identity.attributes, academy_name: '");alert(1);("' } },
      "en",
      false,
      "https://support.academorix.com",
    );
    expect(() => new Function(hostile)).not.toThrow();
  });

  it("the identity script does nothing on any page but the Chatwoot origin, and posts only to it", () => {
    const script = chatwootIdentityScript(identity, "en", false, "https://support.academorix.com");
    const run = (origin: string) => {
      const posted: unknown[] = [];
      const window = {
        location: { origin },
        postMessage: (data: unknown, target: unknown) => posted.push([data, target]),
      };
      new Function("window", script)(window);
      return posted;
    };
    expect(run("https://evil.example")).toEqual([]);
    const sent = run("https://support.academorix.com");
    expect(sent).toHaveLength(4);
    expect(sent.every((p) => (p as unknown[])[1] === "https://support.academorix.com")).toBe(true);
  });

  it("navigation: only the Chatwoot origin loads inside; other links open outside the app", () => {
    const o = "https://support.academorix.com";
    expect(chatwootNavigation(`${o}/widget?website_token=x`, o, true)).toBe("load");
    expect(chatwootNavigation("about:blank", o, true)).toBe("load");
    expect(chatwootNavigation("https://example.com/help", o, true)).toBe("external");
    expect(chatwootNavigation("mailto:help@academorix.com", o, true)).toBe("external");
    expect(chatwootNavigation("https://example.com/frame", o, false)).toBe("block");
    expect(chatwootNavigation("javascript:alert(1)", o, true)).toBe("block");
    expect(chatwootNavigation("intent://x", o, true)).toBe("block");
    expect(chatwootNavigation("https://support.academorix.com.evil.example/", o, true)).toBe(
      "external",
    );
  });

  it("reads the widget's events with or without the prefix", () => {
    expect(chatwootEvent('chatwoot-widget:{"event":"loaded"}')).toBe("loaded");
    expect(chatwootEvent('{"event":"toggle"}')).toBe("toggle");
    expect(chatwootEvent("nonsense")).toBeNull();
  });
});
