import { describe, expect, it } from "vitest";

import { androidApkKeyHashOrigin, configFor, selectEnvName } from "./env-config";

const API = "https://staging-academorix-abcd.encr.app/";

describe("selectEnvName", () => {
  it("maps Encore environments to a configuration", () => {
    expect(selectEnvName({ name: "local", type: "development", cloud: "local" })).toBe("local");
    expect(selectEnvName({ name: "test", type: "test", cloud: "local" })).toBe("test");
    expect(selectEnvName({ name: "staging", type: "development", cloud: "encore" })).toBe(
      "staging",
    );
    expect(selectEnvName({ name: "pr12", type: "ephemeral", cloud: "encore" })).toBe("staging");
    expect(selectEnvName({ name: "production", type: "production", cloud: "encore" })).toBe(
      "production",
    );
  });
});

describe("configFor", () => {
  it("staging: real origins, Footbar staging app on Discovery, Apple sign-in on", () => {
    const c = configFor("staging", API);
    expect(c.apiBaseUrl).toBe("https://staging.api.academorix.com");
    expect(c.consoleUrl).toBe("https://staging.console.academorix.com");
    expect(c.sessionCookieDomain).toBe(""); // never widened onto production's domain
    expect(c.siteUrl).toBe("https://staging.academorix.com");
    expect(c.passkeyRpId).toBe("academorix.com");
    expect(c.footbar.clientId).not.toBe("");
    expect(c.footbar.sandbox).toBe(false);
    expect(c.footbar.tier).toBe("discovery");
    expect(c.footbar.redirectUri).toBe(
      "https://staging.api.academorix.com/integrations/footbar/callback",
    );
    expect(c.signIn).toEqual({
      google: "689451457252-jhves0lc8uu512jfdtf73n1lck1iq1ul.apps.googleusercontent.com",
      microsoft: "",
      apple: "app.academorix.signin",
    });
    expect(c.calendar).toEqual({
      google: "689451457252-tasgisch92t67e1ltmrvh9vgkngpepi4.apps.googleusercontent.com",
      microsoft: "",
    });
    expect(c.personRegistryEnabled).toBe(false);
  });

  it("production: Footbar not configured until the app is registered", () => {
    const c = configFor("production", "https://prod-academorix-xt52.encr.app");
    expect(c.apiBaseUrl).toBe("https://api.academorix.com");
    expect(c.consoleUrl).toBe("https://app.academorix.com");
    expect(c.authUrl).toBe("https://auth.academorix.com");
    expect(c.sessionCookieDomain).toBe("academorix.com");
    expect(c.siteUrl).toBe("https://academorix.com");
    expect(c.passkeyRpId).toBe("academorix.com");
    expect(c.footbar.clientId).toBe("");
    expect(c.footbar.sandbox).toBe(false);
    expect(c.footbar.tier).toBe("discovery");
    expect(c.personRegistryEnabled).toBe(false);
  });

  it("local and test: sandbox Footbar, placeholder calendar ids, localhost origins", () => {
    for (const name of ["local", "test"] as const) {
      const c = configFor(name, "http://127.0.0.1:4000");
      expect(c.consoleUrl).toBe("http://localhost:3200");
      expect(c.siteUrl).toBe("http://localhost:3000");
      expect(c.passkeyRpId).toBe("localhost");
      expect(c.footbar.sandbox).toBe(true);
      expect(c.footbar.clientId).toBe("academorix-local");
      expect(c.footbar.redirectUri).toBe("http://127.0.0.1:4000/integrations/footbar/callback");
      expect(c.calendar.google).toBe("academorix-local-google");
    }
  });
});

describe("native passkey origins", () => {
  it("iOS reports https://<rp id>; Android the base64url SHA-256 of the signing cert", () => {
    expect(configFor("production", API).passkeyNativeOrigins[0]).toBe("https://academorix.com");
    expect(configFor("local", API).passkeyNativeOrigins[0]).toBe("https://localhost");
    expect(androidApkKeyHashOrigin("0A:FF:10")).toBe("android:apk-key-hash:Cv8Q");
  });
});
