import { readFileSync } from "node:fs";

import { DATA_REGION_REGISTRY, workspaceSlugProblem } from "@academorix/domain";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  activeRegionFor,
  ALL_SITE_APEXES,
  androidApkKeyHashOrigin,
  configFor,
  regionFor,
  hostSetFor,
  previewNumber,
  selectEnvName,
  shortLinkUrl,
  VIDEO_GPU_JOBS_BY_ENV_NAME,
} from "../env-config";
import { isFormerSiteHost, siteSlugHost } from "../site-hosts";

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

  it("AWS environments follow their type (apps/academorix/docs/src/internal/runbooks/aws-migration.md)", () => {
    expect(selectEnvName({ name: "staging-aws", type: "development", cloud: "aws" })).toBe(
      "staging",
    );
    expect(selectEnvName({ name: "production-aws", type: "production", cloud: "aws" })).toBe(
      "production",
    );
  });
});

describe("configFor on the AWS environments", () => {
  it("staging-aws: staging's values on the academorix.online host map", () => {
    const own = "https://staging-aws-academorix-xt52.encr.app/";
    const c = configFor("staging", own, "staging-aws");
    expect(c.apiBaseUrl).toBe("https://api.academorix.online");
    expect(c.footbar.redirectUri).toBe(
      "https://api.academorix.online/integrations/footbar/callback",
    );
    // ACA-3137 FLAG 3: console. is the console, as in production; app. only 301s to it.
    expect(c.consoleUrl).toBe("https://console.academorix.online");
    expect(c.authUrl).toBe("https://auth.academorix.online");
    expect(c.opsUrl).toBe("https://ops.academorix.online");
    expect(c.siteUrl).toBe("https://academorix.online");
    // Its own registrable domain: never widened onto production's.
    expect(c.sessionCookieDomain).toBe("academorix.online");
    expect(c.passkeyRpId).toBe("academorix.online");
    expect(c.trustedOrigins).toEqual([
      "https://*.academorix.online",
      "https://app.academorix.online", // retired: 301 to console., named like production's app.
      "https://ace.academorix.online", // the seeded demo academy's 3-letter slug, named exactly
    ]);
    expect(c.untrustedHosts).toEqual(["360.academorix.online", "pitch.academorix.online"]);
    expect(c.sites).toMatchObject({ apex: "sites.academorix.online", domainTarget: "" });
    expect(c.signIn.google).toBe(configFor("staging", own, "staging").signIn.google);
    // The Encore Cloud `staging` environment keeps its own host, whatever staging-aws does.
    expect(configFor("staging", own, "staging").apiBaseUrl).toBe(
      "https://staging.api.academorix.com",
    );
  });

  it("production-aws gets the production values, api.academorix.com included", () => {
    const c = configFor(
      "production",
      "https://production-aws-academorix-xt52.encr.app",
      "production-aws",
    );
    expect(c.apiBaseUrl).toBe("https://api.academorix.com");
    expect(c.consoleUrl).toBe("https://console.academorix.com");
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

  it("production: Footbar production app (1305) on Discovery, callback on api.academorix.com", () => {
    const c = configFor("production", "https://prod-academorix-xt52.encr.app");
    expect(c.apiBaseUrl).toBe("https://api.academorix.com");
    expect(c.consoleUrl).toBe("https://console.academorix.com");
    expect(c.authUrl).toBe("https://auth.academorix.com");
    expect(c.sessionCookieDomain).toBe("academorix.com");
    expect(c.siteUrl).toBe("https://academorix.com");
    expect(c.passkeyRpId).toBe("academorix.com");
    expect(c.footbar.clientId).toBe("zbqoXIB62hkn8LBczih8lbQxCCHbb1iASxY30zAI");
    expect(c.footbar.clientId).not.toBe(configFor("staging", API).footbar.clientId);
    expect(c.footbar.sandbox).toBe(false);
    expect(c.footbar.tier).toBe("discovery");
    expect(c.footbar.redirectUri).toBe("https://api.academorix.com/integrations/footbar/callback");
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

describe("sign-up gate (owner decision 23 Nov, ACA-2170, replaced by ACA-2135's version)", () => {
  it("the sandboxes force sign-up open; staging and production follow the Ops setting", () => {
    // ACA-2135: `signupOpen` is the sandbox override only. Outside it the Ops-global setting
    // `signup.inviteOnly` (OFF by default, so sign-up is open) decides (identity/signup-policy.ts).
    for (const name of ["local", "test"] as const)
      expect(configFor(name, API).signupOpen, name).toBe(true);
    for (const name of ["staging", "production"] as const)
      expect(configFor(name, API).signupOpen, name).toBe(false);
    expect(configFor("staging", API, "staging-aws").signupOpen).toBe(false);
    expect(configFor("production", API, "production-aws").signupOpen).toBe(false);
  });
});

describe("native passkey origins", () => {
  it("iOS reports https://<rp id>; Android the base64url SHA-256 of the signing cert", () => {
    expect(configFor("production", API).passkeyNativeOrigins[0]).toBe("https://academorix.com");
    expect(configFor("local", API).passkeyNativeOrigins[0]).toBe("https://localhost");
    expect(androidApkKeyHashOrigin("0A:FF:10")).toBe("android:apk-key-hash:Cv8Q");
  });
});

describe("academy website hosts (ADR-0021 §4, ACA-2095: academorix.site; ACA-2171: staging <slug>-sites-staging.academorix.com)", () => {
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
      [
        "-sites-staging.academorix.com",
        "academorix.site",
        "sites-staging.academorix.com",
        "sites.academorix.com",
        "sites.academorix.online",
        "sites.academorix.test",
      ].sort(),
    );
  });

  it("only a developer's machine reads <slug>.localhost, and it is never a trusted-origin apex", () => {
    expect(configFor("local", API).sites.localApex).toBe("localhost");
    expect(configFor("test", API).sites.localApex).toBe("localhost");
    expect(configFor("staging", API, "staging").sites.localApex).toBe("");
    expect(configFor("staging", API, "staging-aws").sites.localApex).toBe("");
    expect(
      configFor("production", "https://api.academorix.com/", "production").sites.localApex,
    ).toBe("");
    expect(configFor("staging", API, "dev").sites.localApex).toBe("");
    expect(configFor("staging", API, "pr12", true).sites.localApex).toBe("");
    // The console itself runs on localhost: it must stay a trusted sign-in origin.
    expect(ALL_SITE_APEXES).not.toContain("localhost");
  });

  it("staging and production serve slug hosts on their own domains; the interim apexes redirect", () => {
    const prod = configFor("production", "https://api.academorix.com/", "production").sites;
    expect(prod).toMatchObject({ apex: "academorix.site", formerApexes: ["sites.academorix.com"] });
    const staging = configFor("staging", API, "staging").sites;
    expect(staging).toMatchObject({
      apex: "-sites-staging.academorix.com",
      formerApexes: ["sites-staging.academorix.com"],
    });
    // The two never share an apex: a staging site can't answer on a production host.
    expect(prod.apex.endsWith(staging.apex) || staging.apex.endsWith(prod.apex)).toBe(false);
  });

  it("no academy can take the label of a former apex under academorix.com (ACA-2095)", () => {
    // `<slug>.academorix.com` is a workspace host, and `<label>.academorix.com` for a former
    // apex still answers its academies' redirects: that label is ours in every environment.
    // Only the formers under academorix.com apply (academorix.online is no site apex since
    // ACA-3137 FLAG 1: it is staging-aws's platform domain).
    for (const env of ["production", "staging"] as const) {
      const api = env === "production" ? "https://api.academorix.com/" : API;
      const formers = configFor(env, api, env).sites.formerApexes.filter((f) =>
        f.endsWith(".academorix.com"),
      );
      expect(formers.length, env).toBeGreaterThan(0);
      for (const former of formers) {
        const label = former.slice(0, -".academorix.com".length);
        expect(label).not.toContain(".");
        expect(workspaceSlugProblem(label)).toBe("reserved");
      }
    }
  });

  it("staging's primary site host is <slug>-sites-staging.academorix.com, never .online (ACA-2171)", () => {
    const staging = configFor("staging", API, "staging").sites;
    expect(siteSlugHost("falcons", staging.apex)).toBe("falcons-sites-staging.academorix.com");
    // One label under academorix.com: the Universal SSL `*.academorix.com` certificate covers it.
    expect(siteSlugHost("falcons", staging.apex)!.split(".")).toHaveLength(3);
    // The two-level hosts are former: they redirect to it, never the reverse.
    expect(staging.apex.includes("academorix.online")).toBe(false);
    expect(isFormerSiteHost("falcons.sites-staging.academorix.com", staging.formerApexes)).toBe(
      true,
    );
    // ACA-3137 FLAG 1: academorix.online is staging-aws's platform domain, never a site apex of
    // staging's: `<slug>.academorix.online` is a staging-aws workspace host, not a former site host.
    expect(isFormerSiteHost("falcons.academorix.online", staging.formerApexes)).toBe(false);
    expect(isFormerSiteHost("falcons-sites-staging.academorix.com", staging.formerApexes)).toBe(
      false,
    );
    // Production is unchanged.
    const prod = configFor("production", "https://api.academorix.com/", "production").sites;
    expect(siteSlugHost("falcons", prod.apex)).toBe("falcons.academorix.site");
  });
});

describe("regionFor (ADR 0046 Phase 0)", () => {
  it("every environment we run today serves the UAE", () => {
    for (const env of ["staging-aws", "production-aws", "staging", "prod", "local", "test", "pr42"])
      expect(regionFor(env).id).toBe("uae");
  });

  it("the registry's UAE origins are this file's public API origins (single-region invariant)", () => {
    const uae = regionFor("production-aws");
    expect(configFor("production", API, "production-aws").apiBaseUrl).toBe(
      uae.apiOrigin.production,
    );
    expect(configFor("staging", API, "staging-aws").apiBaseUrl).toBe(uae.apiOrigin.staging);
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
    expect(regionFor("production-aws", [uae, ksa]).id).toBe("uae");
    expect(regionFor("local", [uae, ksa]).id).toBe("uae");
  });
});

describe("host sets (owner direction 2026-11-13, apps/academorix/docs/src/internal/runbooks/review-loop.md)", () => {
  it("only the names `dev` and `staging-aws` leave today's staging hosts", () => {
    expect(hostSetFor("staging", "staging")).toBe("staging");
    expect(hostSetFor("staging", "")).toBe("staging");
    expect(hostSetFor("staging", "anything-else")).toBe("staging");
    expect(hostSetFor("staging", "staging-aws")).toBe("stagingAws");
    expect(hostSetFor("staging", "dev")).toBe("dev");
    expect(hostSetFor("staging", "pr12", true)).toBe("preview");
    expect(hostSetFor("production", "production-aws")).toBe("production");
    expect(hostSetFor("production", "dev")).toBe("production");
    expect(hostSetFor("test", "dev")).toBe("local");
  });

  it("the Encore environment named `staging` is exactly what it was (pinned)", () => {
    const c = configFor("staging", "https://staging-academorix-xt52.encr.app/", "staging");
    expect({
      name: c.name,
      apiBaseUrl: c.apiBaseUrl,
      consoleUrl: c.consoleUrl,
      authUrl: c.authUrl,
      opsUrl: c.opsUrl,
      siteUrl: c.siteUrl,
      sessionCookieDomain: c.sessionCookieDomain,
      passkeyRpId: c.passkeyRpId,
      passkeyNativeOrigins: c.passkeyNativeOrigins,
      trustedOrigins: c.trustedOrigins,
      secureCookies: c.secureCookies,
      cookiePrefix: c.cookiePrefix,
      customDomainTarget: c.customDomainTarget,
      cloudflareZoneId: c.cloudflareZoneId,
      sites: c.sites,
      shortLinkOrigin: c.shortLinkOrigin,
      footbarRedirect: c.footbar.redirectUri,
    }).toEqual({
      name: "staging",
      apiBaseUrl: "https://staging.api.academorix.com",
      consoleUrl: "https://staging.console.academorix.com",
      authUrl: "https://staging.console.academorix.com",
      opsUrl: "https://staging.ops.academorix.com",
      siteUrl: "https://staging.academorix.com",
      sessionCookieDomain: "",
      passkeyRpId: "academorix.com",
      passkeyNativeOrigins: ["https://academorix.com"],
      // ACA-2766: its own two hosts only, never production's.
      trustedOrigins: [
        "https://staging.console.academorix.com",
        "https://staging.ops.academorix.com",
      ],
      secureCookies: true,
      // ACA-2766: its own cookie names; production's domain-wide cookies reach its hosts too.
      cookiePrefix: "academorix-staging",
      customDomainTarget: "tenants.staging.academorix.com",
      cloudflareZoneId: "",
      sites: {
        apex: "-sites-staging.academorix.com",
        formerApexes: ["sites-staging.academorix.com"],
        domainTarget: "",
        purgeOrigin: "",
        localApex: "",
      },
      shortLinkOrigin: "",
      footbarRedirect: "https://staging.api.academorix.com/integrations/footbar/callback",
    });
  });

  it("dev (the Encore environment named `dev`): own API URL, workers.dev frontends, host-only cookie", () => {
    const own = "https://dev-academorix-xt52.encr.app/";
    const c = configFor("staging", own, "dev");
    expect(c.apiBaseUrl).toBe("https://dev-academorix-xt52.encr.app");
    expect(c.consoleUrl).toBe("https://academorix-console-dev.academorix.workers.dev");
    expect(c.authUrl).toBe(c.consoleUrl);
    expect(c.opsUrl).toBe("https://academorix-operator-dev.academorix.workers.dev");
    expect(c.siteUrl).toBe("https://academorix-web-dev.academorix.workers.dev");
    expect(c.sessionCookieDomain).toBe("");
    expect(c.passkeyRpId).toBe("academorix-console-dev.academorix.workers.dev");
    // Exact origins only on a shared suffix: never `*.workers.dev`.
    expect(c.trustedOrigins).toEqual([c.consoleUrl, c.opsUrl]);
    expect(c.sites.apex).toBe("");
  });

  it("a preview: its own encr.app API, its own pr-<N> console alias", () => {
    const own = "https://pr12-academorix-xt52.encr.app";
    const c = configFor("staging", own, "pr12", true);
    expect(c.apiBaseUrl).toBe(own);
    expect(c.consoleUrl).toBe("https://pr-12-academorix-console-preview.academorix.workers.dev");
    expect(c.siteUrl).toBe("https://pr-12-academorix-web-preview.academorix.workers.dev");
    expect(c.opsUrl).toBe("");
    expect(c.sessionCookieDomain).toBe("");
    expect(c.trustedOrigins).toEqual([c.consoleUrl]);
    expect(previewNumber("pr:12")).toBe(12);
    expect(previewNumber("staging")).toBe(null);
    // The environment's own API host names the pull request when its name does not.
    expect(previewNumber("preview", "https://pr34-academorix-xt52.encr.app")).toBe(34);
    expect(previewNumber("x", "https://pr34-academorix-xt52.encr.app.evil.example")).toBe(null);
  });

  it("production trusts its own hosts only (ACA-2766: no staging host) and keeps its hosts", () => {
    const c = configFor("production", API, "production-aws");
    expect(c.trustedOrigins).toEqual([
      "https://*.academorix.com",
      "https://app.academorix.com",
      "https://auth.academorix.com",
      "https://console.academorix.com",
      "https://*.console.academorix.com",
      "https://*.academorix.app",
      "https://ops.academorix.com",
    ]);
    expect(c.trustedOrigins.some((o) => o.includes("staging"))).toBe(false);
    expect(c.secureCookies).toBe(true);
    expect(c.opsUrl).toBe("https://ops.academorix.com");
  });

  it("every environment's origins contain only its own hosts (ACA-2766)", () => {
    const own = {
      production: (h: string) =>
        !h.includes("staging") && /(^|\.)academorix\.(com|app)$/.test(h.replace(/^\*\./, "")),
      staging: (h: string) =>
        h === "staging.console.academorix.com" || h === "staging.ops.academorix.com",
      stagingAws: (h: string) => /(^|\.)academorix\.online$/.test(h.replace(/^\*\./, "")),
      dev: (h: string) => h.endsWith("-dev.academorix.workers.dev"),
      preview: (h: string) => h === "pr-12-academorix-console-preview.academorix.workers.dev",
    };
    const configs = {
      production: configFor("production", API, "production-aws"),
      staging: configFor("staging", API, "staging"),
      stagingAws: configFor("staging", API, "staging-aws"),
      dev: configFor("staging", API, "dev"),
      preview: configFor("staging", "https://pr12-academorix-xt52.encr.app", "pr12", true),
    };
    const cases: readonly (readonly [
      string,
      (typeof configs)["production"],
      (h: string) => boolean,
    ])[] = [
      ["production", configs.production, own.production],
      ["staging", configs.staging, own.staging],
      ["stagingAws", configs.stagingAws, own.stagingAws],
      ["dev", configs.dev, own.dev],
      ["preview", configs.preview, own.preview],
    ];
    for (const [name, c, isOwn] of cases) {
      expect(c.trustedOrigins.length, name).toBeGreaterThan(0);
      for (const o of c.trustedOrigins)
        expect(isOwn(o.replace(/^https:\/\//, "")), `${name} trusts ${o}`).toBe(true);
    }
    // The passkey rp id is a suffix of every host that uses it (console, sign-in host, Ops).
    for (const c of [configs.production, configs.staging, configs.stagingAws])
      for (const url of [c.consoleUrl, c.authUrl, c.opsUrl]) {
        const host = new URL(url).hostname;
        expect(host === c.passkeyRpId || host.endsWith(`.${c.passkeyRpId}`), url).toBe(true);
      }
  });
});

describe("CORS (services/encore.app is one list for every environment)", () => {
  it("allows exactly these credentialed origins (pinned)", () => {
    const app = JSON.parse(
      readFileSync(new URL("../../../encore.app", import.meta.url), "utf8"),
    ) as {
      global_cors: { allow_origins_with_credentials: string[] };
    };
    expect(app.global_cors.allow_origins_with_credentials).toEqual([
      "http://localhost:5173",
      "http://localhost:5174",
      "http://localhost:3200",
      "http://localhost:4200",
      "http://localhost:4201",
      "http://localhost:3000",
      "https://console.academorix.com",
      "https://staging.console.academorix.com",
      "https://app.academorix.com",
      "https://auth.academorix.com",
      "https://academorix.com",
      "https://staging.academorix.com",
      "https://academorix.app",
      "https://*.academorix.app",
      "https://*.academorix.com",
      "https://*.console.academorix.com",
      "https://*.staging.console.academorix.com",
      // staging-aws: exact hosts only (the two demo academies' workspace hosts included). Never a
      // wildcard on academorix.online: production reads this list too, and academy websites
      // live under `<slug>.sites.academorix.online`.
      "https://academorix.online",
      "https://www.academorix.online",
      "https://app.academorix.online",
      "https://auth.academorix.online",
      "https://console.academorix.online",
      "https://ops.academorix.online",
      "https://help.academorix.online",
      "https://elite.academorix.online",
      "https://ace.academorix.online",
    ]);
    for (const o of app.global_cors.allow_origins_with_credentials)
      expect(o.includes("*") && o.includes("academorix.online")).toBe(false);
  });
});

describe("email provider switch (keyed on the Encore environment name)", () => {
  it("staging-aws and production-aws have lines of their own; the default is resend and '' for all", () => {
    for (const [name, env] of [
      ["staging", "staging-aws"],
      ["production", "production-aws"],
      ["staging", "staging"],
      ["production", "production"],
      ["staging", "dev"],
    ] as const) {
      const e = configFor(name, "https://x.test", env).email;
      expect(e.provider).toBe("resend");
      expect(e.ses).toEqual({
        region: "me-central-1",
        configurationSet: "",
        accountId: "",
        topic: "",
      });
    }
  });
  it("local and test carry no account, set or topic", () => {
    for (const name of ["local", "test"] as const)
      expect(configFor(name, "http://127.0.0.1:4000", "production-aws").email.ses.topic).toBe("");
  });
  it("the assistant's inbound email is off everywhere until the owner sets it (ACA-2738, ACA-3137)", () => {
    for (const [name, env] of [
      ["local", "production-aws"],
      ["test", "production-aws"],
      ["staging", "staging-aws"],
      ["production", "production-aws"],
      ["staging", "staging"],
      ["production", "production"],
    ] as const)
      expect(configFor(name, "https://x.test", env).email.assistantInbound).toEqual({
        address: "",
        bucket: "",
        prefix: "",
      });
  });
});

describe("untrustedHosts: only staging-aws refuses 360 and pitch", () => {
  it("production and staging refuse staging-aws's domain; the rest have an empty deny list", () => {
    const api = "https://x.encr.app";
    // ACA-3137 FLAG 1: academorix.online is no site apex any more, so the two environments with real
    // cookies keep refusing it by name, as they did while it was one.
    expect(configFor("production", api, "production-aws").untrustedHosts).toEqual([
      "academorix.online",
    ]);
    expect(configFor("production", api, "production").untrustedHosts).toEqual([
      "academorix.online",
    ]);
    expect(configFor("staging", api, "staging").untrustedHosts).toEqual(["academorix.online"]);
    expect(configFor("staging", api, "dev").untrustedHosts).toEqual([]);
    expect(configFor("staging", api, "pr7", true).untrustedHosts).toEqual([]);
    expect(configFor("local", api, "").untrustedHosts).toEqual([]);
    expect(configFor("test", api, "").untrustedHosts).toEqual([]);
  });
});

describe("ACA-2748: the assistant's chat ids for the connect buttons", () => {
  const api = "https://x.encr.app";
  it("are empty everywhere until the owner sets them (no WhatsApp or Telegram button)", () => {
    for (const [name, env] of [
      ["production", "production-aws"],
      ["staging", "staging"],
      ["local", ""],
      ["test", ""],
    ] as const) {
      const c = configFor(name, api, env);
      expect(c.whatsapp.assistantNumber).toBe("");
      expect(c.telegram.assistantBotUsername).toBe("");
    }
  });
  it("a set number is international digits only and a set bot name has no @", () => {
    for (const name of ["production", "staging"] as const) {
      const c = configFor(name, api, name === "production" ? "production-aws" : "staging");
      expect(c.whatsapp.assistantNumber).toMatch(/^(|[1-9]\d{7,14})$/);
      expect(c.telegram.assistantBotUsername).not.toContain("@");
    }
  });
});

describe("WhatsApp public ids and template sync", () => {
  const api = "https://x.encr.app";
  it("staging carries Meta's test number and account ids exactly", () => {
    const w = configFor("staging", api, "staging").whatsapp;
    expect(w.phoneNumberId).toBe("1544926162031118");
    expect(w.businessAccountId).toBe("1591689239740605");
  });
  it("production has both empty until the real number is registered", () => {
    const w = configFor("production", api, "production-aws").whatsapp;
    expect(w.phoneNumberId).toBe("");
    expect(w.businessAccountId).toBe("");
  });
  it("local and test (sandbox) stay empty", () => {
    for (const name of ["local", "test"] as const) {
      const w = configFor(name, api, "").whatsapp;
      expect(w.phoneNumberId).toBe("");
      expect(w.businessAccountId).toBe("");
    }
  });
  it("the assistant sender (ACA-2733) is empty until the owner sets it, never the messaging id", () => {
    const all = [
      configFor("staging", api, "staging"),
      configFor("staging", api, "dev"),
      configFor("staging", api, "pr7", true),
      configFor("production", api, "production-aws"),
      configFor("production", api, "production"),
      configFor("local", api, ""),
      configFor("test", api, ""),
    ];
    expect(configFor("production", api, "production-aws").whatsapp.assistantPhoneNumberId).toBe("");
    expect(configFor("staging", api, "staging").whatsapp.assistantPhoneNumberId).toBe("");
    const shared = all.filter(
      (c) =>
        c.whatsapp.assistantPhoneNumberId !== "" &&
        c.whatsapp.assistantPhoneNumberId === c.whatsapp.phoneNumberId,
    );
    expect(shared).toEqual([]);
    for (const name of ["local", "test"] as const)
      expect(configFor(name, api, "").whatsapp.assistantPhoneNumberId).toBe("");
  });
  it("template sync is off in every environment", () => {
    expect(configFor("staging", api, "staging").whatsapp.templateSync).toBe(false);
    expect(configFor("staging", api, "dev").whatsapp.templateSync).toBe(false);
    expect(configFor("staging", api, "pr7", true).whatsapp.templateSync).toBe(false);
    expect(configFor("production", api, "production-aws").whatsapp.templateSync).toBe(false);
    expect(configFor("production", api, "production").whatsapp.templateSync).toBe(false);
    expect(configFor("local", api, "").whatsapp.templateSync).toBe(false);
    expect(configFor("test", api, "").whatsapp.templateSync).toBe(false);
  });
});

describe("vision GPU jobs (ACA-2506): public ids from the Terraform config, staging-gcp only", () => {
  const vision = (p: string) =>
    readFileSync(new URL(`../../../../infra/gcp-vision/${p}`, import.meta.url), "utf8");

  it("staging-gcp names academorix-staging's GPU job; production and every other name stay empty", () => {
    expect(Object.keys(VIDEO_GPU_JOBS_BY_ENV_NAME)).toEqual(["staging-gcp"]);
    expect(VIDEO_GPU_JOBS_BY_ENV_NAME["staging-gcp"]).toEqual({
      project: "academorix-staging",
      projectNumber: "689451457252",
      job: "academorix-vision-gpu",
    });
    for (const name of [
      "production",
      "prod",
      "production-aws",
      "production-gcp",
      "staging",
      "staging-aws",
    ])
      expect(Object.hasOwn(VIDEO_GPU_JOBS_BY_ENV_NAME, name)).toBe(false);
  });

  it("the ids are the Terraform config's: the staging tfvars project and gpu.tf's job name", () => {
    const ids = VIDEO_GPU_JOBS_BY_ENV_NAME["staging-gcp"]!;
    expect(vision("envs/staging.tfvars")).toMatch(
      new RegExp(`^project\\s+= "${ids.project}"$`, "m"),
    );
    expect(vision("gpu.tf")).toMatch(new RegExp(`^\\s+gpu_job_name\\s+= "${ids.job}"$`, "m"));
    // the project number is academorix-staging's (confirmed in GCP 28 Nov, CTO); it is also the prefix of
    // the staging OAuth clients (same project)
    const c = configFor("staging", "https://staging.api.academorix.com");
    expect(c.signIn.google.startsWith(`${ids.projectNumber}-`)).toBe(true);
    expect(c.calendar.google.startsWith(`${ids.projectNumber}-`)).toBe(true);
  });
});

// ACA-3982 (CTO 3 Dec, cutover-blocking): SES sends from the cell's ONE active region (the region model's
// `activeCloudRegion` from the environment name and ACADEMORIX_SELFHOST_REGION), never a fixed
// me-central-1; a self-hosted cell with no known region has none and sends nothing.
describe("email.ses.region is the active region (ACA-3982)", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("production-selfhost + eu-south-1 sends from eu-south-1", () => {
    vi.stubEnv("ACADEMORIX_SELFHOST_REGION", "eu-south-1");
    expect(activeRegionFor("production-selfhost")).toBe("eu-south-1");
    const c = configFor("production", "https://x.test", "production-selfhost");
    expect(c.activeRegion).toBe("eu-south-1");
    expect(c.email.ses.region).toBe("eu-south-1");
  });

  it("staging-selfhost + eu-north-1 sends from eu-north-1", () => {
    vi.stubEnv("ACADEMORIX_SELFHOST_REGION", "eu-north-1");
    const c = configFor("staging", "https://x.test", "staging-selfhost");
    expect(c.activeRegion).toBe("eu-north-1");
    expect(c.email.ses.region).toBe("eu-north-1");
  });

  it("the GCC default pair still resolves while it is the active region", () => {
    vi.stubEnv("ACADEMORIX_SELFHOST_REGION", "me-central-1");
    expect(configFor("production", "https://x.test", "production-selfhost").email.ses.region).toBe(
      "me-central-1",
    );
    vi.stubEnv("ACADEMORIX_SELFHOST_REGION", "");
    expect(configFor("production", "https://x.test", "production-aws").email.ses.region).toBe(
      "me-central-1",
    );
  });

  it.each(["", "   ", "us-east-1", "eu-west-1", "nowhere"])(
    "a self-host with ACADEMORIX_SELFHOST_REGION=%j has no region and no SES region (fail closed)",
    (host) => {
      vi.stubEnv("ACADEMORIX_SELFHOST_REGION", host);
      for (const [name, env] of [
        ["production", "production-selfhost"],
        ["staging", "staging-selfhost"],
      ] as const) {
        const c = configFor(name, "https://x.test", env);
        expect(c.activeRegion).toBeNull();
        expect(c.email.ses.region).toBe("");
      }
      // eu-north-1 is the staging place only: production never takes it
      vi.stubEnv("ACADEMORIX_SELFHOST_REGION", "eu-north-1");
      expect(
        configFor("production", "https://x.test", "production-selfhost").activeRegion,
      ).toBeNull();
    },
  );

  it("the self-host marker makes a marked container read the host region whatever its name", () => {
    vi.stubEnv("ACADEMORIX_SELFHOST", "1");
    vi.stubEnv("ACADEMORIX_SELFHOST_REGION", "eu-south-1");
    expect(activeRegionFor("production-aws")).toBe("eu-south-1");
    vi.stubEnv("ACADEMORIX_SELFHOST_REGION", "");
    expect(activeRegionFor("production-aws")).toBeNull();
  });
});
