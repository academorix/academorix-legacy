import { DATA_REGION_REGISTRY } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  ALL_SITE_APEXES,
  androidApkKeyHashOrigin,
  configFor,
  regionFor,
  selectEnvName,
  shortLinkUrl,
} from "./env-config";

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

  it("AWS environments follow their type (docs/runbooks/aws-migration.md)", () => {
    expect(selectEnvName({ name: "staging-aws", type: "development", cloud: "aws" })).toBe(
      "staging",
    );
    expect(selectEnvName({ name: "prod-aws", type: "production", cloud: "aws" })).toBe(
      "production",
    );
  });
});

describe("configFor on the AWS environments", () => {
  it("staging-aws keeps staging's values but serves on its own origin, never staging's host", () => {
    const own = "https://staging-aws-academorix-xt52.encr.app/";
    const c = configFor("staging", own, "staging-aws");
    expect(c.apiBaseUrl).toBe("https://staging-aws-academorix-xt52.encr.app");
    expect(c.footbar.redirectUri).toBe(
      "https://staging-aws-academorix-xt52.encr.app/integrations/footbar/callback",
    );
    expect(c.consoleUrl).toBe("https://staging.console.academorix.com");
    expect(c.sessionCookieDomain).toBe("");
    expect(configFor("staging", own, "staging").apiBaseUrl).toBe(
      "https://staging.api.academorix.com",
    );
  });

  it("prod-aws gets the production values, api.academorix.com included", () => {
    const c = configFor("production", "https://prod-aws-academorix-xt52.encr.app", "prod-aws");
    expect(c.apiBaseUrl).toBe("https://api.academorix.com");
    expect(c.consoleUrl).toBe("https://app.academorix.com");
    expect(c.sessionCookieDomain).toBe("academorix.com");
  });
});

describe("shortLinkUrl (#15)", () => {
  it("one origin for every public link; the API's /go/ path until one is set up", () => {
    const prod = configFor("production", API);
    expect(shortLinkUrl(prod, "Ab12Cd34Ef")).toBe("https://go.academorix.com/Ab12Cd34Ef");
    expect(shortLinkUrl(prod, "l/xyz")).toBe("https://go.academorix.com/l/xyz");
    const staging = configFor("staging", API);
    expect(shortLinkUrl(staging, "l/xyz")).toBe("https://staging.api.academorix.com/go/l/xyz");
    expect(
      shortLinkUrl({ shortLinkOrigin: "https://go.academorix.dev", apiBaseUrl: "x" }, "a"),
    ).toBe("https://go.academorix.dev/a");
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
      // One Entra app ("Academorix Calendar") serves every environment.
      microsoft: "bf43b1f7-80cf-4605-afd5-132335a1289d",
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
    expect(c.signIn.google).toBe(
      "526761810384-n0pho34v4bt5habgumkv4ddak6elek49.apps.googleusercontent.com",
    );
    expect(c.calendar).toEqual({
      google: "526761810384-dpf2m3i0q2gh63b4idtj9lso3nrgjsqu.apps.googleusercontent.com",
      microsoft: "bf43b1f7-80cf-4605-afd5-132335a1289d",
    });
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

describe("academy website hosts (ADR-0021 §4, owner decision 2026-11-11)", () => {
  it("website custom domains stay off in staging and production (review S2)", () => {
    // tenancy refuses `purpose: "website"` while the target is empty: an academy's own domain
    // is not routed to the sites Worker yet.
    expect(
      configFor("production", "https://api.academorix.com/", "production").sites,
    ).toMatchObject({ domainTarget: "", purgeOrigin: "" });
    expect(configFor("staging", API, "staging").sites).toMatchObject({
      domainTarget: "",
      purgeOrigin: "",
    });
  });

  it("lists every site apex of every environment (never a trusted origin)", () => {
    expect([...ALL_SITE_APEXES].sort()).toEqual(
      ["sites-staging.academorix.com", "sites.academorix.com", "sites.academorix.test"].sort(),
    );
  });

  it("staging and production serve slug hosts under the interim apex", () => {
    const prod = configFor("production", "https://api.academorix.com/", "production").sites;
    expect(prod).toMatchObject({ apex: "sites.academorix.com", formerApexes: [] });
    const staging = configFor("staging", API, "staging").sites;
    expect(staging).toMatchObject({ apex: "sites-staging.academorix.com", formerApexes: [] });
    // The two never share an apex: a staging site can't answer on a production host.
    expect(prod.apex.endsWith(staging.apex) || staging.apex.endsWith(prod.apex)).toBe(false);
  });
});

describe("regionFor (ADR 0033 Phase 0)", () => {
  it("every environment we run today serves the UAE", () => {
    for (const env of ["staging-aws", "prod-aws", "staging", "prod", "local", "test", "pr42"])
      expect(regionFor(env).id).toBe("uae");
  });

  it("the registry's UAE origins are this file's public API origins (single-region invariant)", () => {
    const uae = regionFor("prod-aws");
    expect(configFor("production", API, "prod-aws").apiBaseUrl).toBe(uae.apiOrigin.production);
    expect(configFor("staging", API, "staging").apiBaseUrl).toBe(uae.apiOrigin.staging);
  });

  it("follows the registry it is given (a second region)", () => {
    const uae = DATA_REGION_REGISTRY[0]!;
    const ksa = {
      ...DATA_REGION_REGISTRY[1]!,
      status: "live" as const,
      cloudRegion: "me-south-1",
      environments: [{ name: "prod-ksa", stage: "production" as const, role: "primary" as const }],
    };
    expect(regionFor("prod-ksa", [uae, ksa]).id).toBe("ksa");
    expect(regionFor("prod-aws", [uae, ksa]).id).toBe("uae");
    expect(regionFor("local", [uae, ksa]).id).toBe("uae");
  });
});
