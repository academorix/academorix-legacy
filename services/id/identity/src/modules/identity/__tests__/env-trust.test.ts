import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { createCookieGetter, getCookies } from "better-auth/cookies";
import { describe, expect, it, vi } from "vitest";

import {
  configFor,
  DEFAULT_COOKIE_PREFIX,
  DEV_ENCORE_ENV,
  STAGING_AWS_ENCORE_ENV,
  STAGING_COOKIE_PREFIX,
} from "../../../../../../platform/service-kit/env-config";
import { hasSessionCookie } from "../../../../../../platform/service-kit/site-hosts";
import { authCookieOptions, isSessionTokenPair } from "../actions/auth-cookies";
import { opsClaimHostsFor, verifyOpsClaim } from "../services/ops-claim.service";
import {
  isUnlistedSignInUrl,
  trustedOriginsFor,
} from "../../sign_in/functions/sign-in-hosts.function";
import {
  siteOriginGuardPlugin,
  SITE_ORIGIN_REFUSAL,
  siteRefusal,
} from "../functions/site-origin-guard.function";

// Pure rules: Encore's runtime is not loaded, so these run with plain Vitest (no `encore test`).
vi.mock("encore.dev", () => ({
  appMeta: () => ({
    apiBaseUrl: "http://127.0.0.1:4000",
    environment: { name: "test", type: "test", cloud: "local" },
  }),
}));
vi.mock("encore.dev/config", () => ({ secret: () => () => "" }));

/*
 * ACA-2766: staging and production stop trusting each other. Every environment's trusted origins
 * name its own hosts only (no shared static list), a production configuration refuses a staging
 * origin (and the reverse) at Better Auth's own origin check, every environment served over HTTPS
 * sets `Secure` `__Secure-` cookies, staging's cookie names are never production's (production's
 * domain-wide cookies reach staging's hosts too), and an Ops claim names only its own environment's
 * Ops host.
 */

const API = "https://example-academorix.encr.app";

const env = {
  production: configFor("production", API, "production-aws"),
  staging: configFor("staging", API, "staging"),
  stagingAws: configFor("staging", API, STAGING_AWS_ENCORE_ENV),
  dev: configFor("staging", API, DEV_ENCORE_ENV),
  preview: configFor("staging", "https://pr7-academorix-xt52.encr.app", "pr7", true),
  local: configFor("local", "http://127.0.0.1:4000"),
} as const;
type Env = keyof typeof env;
const DEPLOYED = ["production", "staging", "stagingAws", "dev", "preview"] as const;

/** The origins `authTrustedOrigins` builds for an environment, without the local dev servers. */
const originsOf = (c: (typeof env)[Env]) =>
  trustedOriginsFor(c.trustedOrigins, false, [c.consoleUrl, c.authUrl, c.opsUrl]);

/** The web origins only (the app scheme `academorix://` is not a host). */
const webOrigins = (c: (typeof env)[Env]) =>
  originsOf(c).filter((o) => o.startsWith("https://") || o.startsWith("http://"));

/** An origin's host, a wildcard's `*.` kept off: `https://*.academorix.com` → `academorix.com`. */
const hostOf = (origin: string) => origin.replace(/^https?:\/\//, "").replace(/^\*\./, "");

/** Each environment's own hosts: an origin is its own when its host is one of these or under one. */
const OWN: Record<(typeof DEPLOYED)[number], (host: string) => boolean> = {
  production: (h) =>
    !h.includes("staging") &&
    (h === "academorix.com" ||
      h.endsWith(".academorix.com") ||
      h === "academorix.app" ||
      h.endsWith(".academorix.app")),
  staging: (h) => h === "staging.console.academorix.com" || h === "staging.ops.academorix.com",
  stagingAws: (h) => h === "academorix.online" || h.endsWith(".academorix.online"),
  dev: (h) =>
    h === "academorix-console-dev.academorix.workers.dev" ||
    h === "academorix-operator-dev.academorix.workers.dev",
  preview: (h) => h === "pr-7-academorix-console-preview.academorix.workers.dev",
};

/** The browser's rule: the host equals the rp id or sits under it. */
const rpIdCovers = (origin: string, rpId: string) => {
  const host = new URL(origin).hostname;
  return host === rpId || host.endsWith(`.${rpId}`);
};

describe("each environment trusts only its own hosts (ACA-2766)", () => {
  for (const name of DEPLOYED) {
    it(`${name}: every trusted origin is one of its own hosts`, () => {
      const list = webOrigins(env[name]);
      expect(list.length).toBeGreaterThan(0);
      for (const o of list) expect(OWN[name](hostOf(o)), `${name} trusts ${o}`).toBe(true);
    });
  }

  it("production names production's hosts exactly and no staging host (pinned)", () => {
    expect(originsOf(env.production)).toEqual([
      "https://*.academorix.com",
      "https://app.academorix.com",
      "https://auth.academorix.com",
      "https://console.academorix.com",
      "https://*.console.academorix.com",
      "https://*.academorix.app",
      "https://ops.academorix.com",
      "academorix://",
    ]);
  });

  it("staging names its console and its ops console, nothing of production (pinned)", () => {
    expect(originsOf(env.staging)).toEqual([
      "https://staging.console.academorix.com",
      "https://staging.ops.academorix.com",
      "academorix://",
    ]);
  });

  it("staging-aws, dev and a preview carry no academorix.com host any more", () => {
    for (const name of ["stagingAws", "dev", "preview"] as const)
      for (const o of webOrigins(env[name]))
        expect(hostOf(o).endsWith("academorix.com")).toBe(false);
  });

  it("no exact origin of one environment is listed by another", () => {
    const shared = DEPLOYED.flatMap((a) =>
      DEPLOYED.filter((b) => b !== a).flatMap((b) =>
        webOrigins(env[a])
          .filter((o) => !o.includes("*") && webOrigins(env[b]).includes(o))
          .map((o) => `${o} (${a}) listed by ${b}`),
      ),
    );
    expect(shared).toEqual([]);
  });

  it("a local run trusts nothing but the app scheme besides its dev servers", () => {
    expect(trustedOriginsFor(env.local.trustedOrigins, false)).toEqual(["academorix://"]);
  });
});

describe("the passkey rp id is a suffix of every host that uses it", () => {
  for (const name of ["production", "staging", "stagingAws", "local"] as const) {
    it(`${name}: the console, the sign-in host and Ops are covered by ${env[name].passkeyRpId}`, () => {
      const c = env[name];
      for (const host of [c.consoleUrl, c.authUrl, c.opsUrl])
        expect(rpIdCovers(host, c.passkeyRpId), host).toBe(true);
    });
  }

  it("every exact trusted origin of production and staging-aws under the apex is covered", () => {
    for (const name of ["production", "stagingAws"] as const) {
      const c = env[name];
      const exact = webOrigins(c).filter(
        (o) => !o.includes("*") && hostOf(o).endsWith(c.passkeyRpId),
      );
      expect(exact.length).toBeGreaterThan(0);
      expect(exact.filter((o) => !rpIdCovers(o, c.passkeyRpId))).toEqual([]);
      // An academy host under the wildcard is covered too.
      expect(rpIdCovers(`https://falcons.${c.passkeyRpId}`, c.passkeyRpId)).toBe(true);
    }
  });
});

describe("a production configuration refuses a staging origin, and the reverse", () => {
  const STAGING_ORIGINS = [
    "https://staging.console.academorix.com",
    "https://staging.ops.academorix.com",
    "https://staging.academorix.com",
    "https://falcons.staging.console.academorix.com",
  ];
  const PRODUCTION_ORIGINS = [
    "https://console.academorix.com",
    "https://auth.academorix.com",
    "https://ops.academorix.com",
    "https://falcons.academorix.com",
  ];

  it("production's origin guard refuses every staging host as an Origin and as a return address", () => {
    const list = originsOf(env.production);
    for (const origin of STAGING_ORIGINS) {
      expect(isUnlistedSignInUrl(origin, list), origin).toBe(true);
      expect(
        siteRefusal({ origin, cookie: "x" }, env.production.untrustedHosts, list),
        origin,
      ).toBe("origin");
      expect(
        siteRefusal(
          { origin: "https://console.academorix.com", body: { callbackURL: `${origin}/after` } },
          env.production.untrustedHosts,
          list,
        ),
        origin,
      ).toBe("callback");
    }
  });

  /** A real Better Auth instance with an environment's trusted origins and our origin guard. */
  const authFor = (c: (typeof env)[Env]) =>
    betterAuth({
      baseURL: c.apiBaseUrl,
      basePath: "/auth",
      secret: "t".repeat(40),
      database: memoryAdapter({ user: [], session: [], account: [], verification: [] }),
      emailAndPassword: { enabled: true },
      trustedOrigins: originsOf(c),
      rateLimit: { enabled: false },
      // Better Auth skips its origin check under NODE_ENV=test unless told otherwise: on, as deployed.
      advanced: { ...authCookieOptions(c), disableOriginCheck: false },
      plugins: [
        siteOriginGuardPlugin(
          () => originsOf(c),
          () => c.untrustedHosts,
        ),
      ],
    });

  /** POST a password sign-in from `origin` carrying a session cookie (Better Auth checks the Origin then). */
  const signIn = (auth: ReturnType<typeof authFor>, c: (typeof env)[Env], origin: string) =>
    auth.handler(
      new Request(`${c.apiBaseUrl}/auth/sign-in/email`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin,
          cookie: "__Secure-better-auth.session_token=stale",
        },
        body: JSON.stringify({ email: "nobody@example.test", password: "not-the-password-1" }),
      }),
    );

  it("Better Auth on production: a staging origin gets 403, a production origin is judged on its credentials", async () => {
    const auth = authFor(env.production);
    for (const origin of STAGING_ORIGINS) {
      const r = await signIn(auth, env.production, origin);
      expect(r.status, origin).toBe(403);
      expect(JSON.stringify(await r.json())).toContain(SITE_ORIGIN_REFUSAL);
    }
    for (const origin of PRODUCTION_ORIGINS) {
      const r = await signIn(auth, env.production, origin);
      expect(r.status, origin).not.toBe(403);
    }
  });

  it("Better Auth on staging: a production origin gets 403 (INVALID_ORIGIN), staging's own does not", async () => {
    const auth = authFor(env.staging);
    for (const origin of PRODUCTION_ORIGINS) {
      const r = await signIn(auth, env.staging, origin);
      expect(r.status, origin).toBe(403);
    }
    for (const origin of [
      "https://staging.console.academorix.com",
      "https://staging.ops.academorix.com",
    ]) {
      const r = await signIn(auth, env.staging, origin);
      expect(r.status, origin).not.toBe(403);
    }
  });

  it("Better Auth on staging-aws: neither production's nor staging's origins", async () => {
    const auth = authFor(env.stagingAws);
    for (const origin of [...PRODUCTION_ORIGINS, ...STAGING_ORIGINS]) {
      const r = await signIn(auth, env.stagingAws, origin);
      expect(r.status, origin).toBe(403);
    }
  });
});

describe("cookie flags per environment", () => {
  /** Better Auth's own cookie getter, fed the options identity passes (auth-cookies.ts). */
  const cookies = (c: (typeof env)[Env], baseURL = c.apiBaseUrl) =>
    getCookies({ baseURL, advanced: { ...authCookieOptions(c) } });

  it("production: Secure, __Secure-, Domain=academorix.com", () => {
    const t = cookies(env.production).sessionToken;
    expect(t.name).toBe("__Secure-better-auth.session_token");
    expect(t.attributes).toMatchObject({ secure: true, httpOnly: true, domain: "academorix.com" });
  });

  it("staging-aws: Secure, __Secure-, Domain=academorix.online", () => {
    const t = cookies(env.stagingAws).sessionToken;
    expect(t.name).toBe("__Secure-better-auth.session_token");
    expect(t.attributes).toMatchObject({ secure: true, domain: "academorix.online" });
  });

  it("staging, dev and a preview: host-only, and Secure + __Secure- whatever the base URL's scheme", () => {
    const named = { staging: STAGING_COOKIE_PREFIX, dev: "better-auth", preview: "better-auth" };
    for (const name of ["staging", "dev", "preview"] as const) {
      // An http:// base URL would make Better Auth drop the prefix if left to guess: it is explicit.
      for (const base of [env[name].apiBaseUrl, "http://internal.example.test"]) {
        const c = cookies(env[name], base);
        for (const cookie of [c.sessionToken, c.sessionData, c.dontRememberToken]) {
          expect(cookie.name.startsWith(`__Secure-${named[name]}.`), `${name} ${base}`).toBe(true);
          expect(cookie.attributes.secure).toBe(true);
          expect(cookie.attributes.domain).toBeUndefined();
        }
      }
    }
  });

  it("staging: its own names, __Secure-academorix-staging.*", () => {
    expect(STAGING_COOKIE_PREFIX).toBe("academorix-staging");
    expect(env.staging.cookiePrefix).toBe(STAGING_COOKIE_PREFIX);
    expect(cookies(env.staging).sessionToken.name).toBe(
      "__Secure-academorix-staging.session_token",
    );
  });

  it("local and test: plain http://localhost, no Secure, no prefix", () => {
    const t = cookies(env.local).sessionToken;
    expect(t.name).toBe("better-auth.session_token");
    expect(t.attributes.secure).toBe(false);
  });

  it("every deployed environment sets secureCookies; only local and test don't", () => {
    for (const name of DEPLOYED) expect(env[name].secureCookies, name).toBe(true);
    expect(env.local.secureCookies).toBe(false);
    expect(configFor("test", "http://127.0.0.1:4000").secureCookies).toBe(false);
  });

  it("a domain-wide cookie is always Secure, even if the flag were off", () => {
    expect(
      authCookieOptions({
        secureCookies: false,
        sessionCookieDomain: "academorix.com",
        cookiePrefix: DEFAULT_COOKIE_PREFIX,
      }),
    ).toEqual({
      useSecureCookies: true,
      cookiePrefix: DEFAULT_COOKIE_PREFIX,
      crossSubDomainCookies: { enabled: true, domain: "academorix.com" },
    });
  });
});

describe("staging's cookie names are never production's", () => {
  /*
   * Every staging host is under academorix.com, so the browser sends production's
   * `Domain=academorix.com` cookies to staging next to staging's own. Better Auth keeps the last
   * value of a repeated name, so one shared name would hand staging production's token or shadow
   * staging's own session. `__Secure-` does not help: production's cookie is a legitimate
   * `__Secure-` cookie. Only distinct names keep them apart.
   */
  const COOKIES = [
    "session_token",
    "session_data",
    "dont_remember",
    "two_factor",
    "trust_device",
    "better-auth-passkey",
  ] as const;

  /** The full cookie name Better Auth sets for `cookie` with an environment's options. */
  const nameOf = (c: (typeof env)[Env], cookie: string) =>
    createCookieGetter({ baseURL: c.apiBaseUrl, advanced: { ...authCookieOptions(c) } })(cookie)
      .name;

  it("no staging cookie name equals a production one (session, data, don't-remember, two-factor)", () => {
    const production = new Set(COOKIES.map((k) => nameOf(env.production, k)));
    for (const k of COOKIES) {
      const staging = nameOf(env.staging, k);
      expect(production.has(staging), `staging ${staging}`).toBe(false);
      // Prefixed or not, the names differ: an unprefixed copy is no clash either.
      expect(staging.replace(/^__Secure-/, "")).not.toBe(
        nameOf(env.production, k).replace(/^__Secure-/, ""),
      );
    }
    expect(nameOf(env.production, "session_token")).toBe("__Secure-better-auth.session_token");
  });

  it("production keeps Better Auth's default names: no production session is lost", () => {
    expect(env.production.cookiePrefix).toBe(DEFAULT_COOKIE_PREFIX);
    expect(DEFAULT_COOKIE_PREFIX).toBe("better-auth");
  });

  it("an environment that shares production's cookie domain has a prefix of its own", () => {
    // Production's domain-wide cookie reaches a host on its domain; elsewhere it never arrives.
    const reached = (url: string) => {
      const host = new URL(url).hostname;
      const apex = env.production.sessionCookieDomain;
      return host === apex || host.endsWith(`.${apex}`);
    };
    const sharing = (["staging", "stagingAws", "dev", "preview", "local"] as const).filter((name) =>
      [env[name].consoleUrl, env[name].authUrl, env[name].opsUrl, env[name].apiBaseUrl]
        .filter((u) => u !== "")
        .some(reached),
    );
    // Today that is the Encore Cloud staging environment alone.
    expect(sharing).toEqual(["staging"]);
    for (const name of sharing)
      expect(env[name].cookiePrefix, name).not.toBe(env.production.cookiePrefix);
  });

  it("site-hosts' session-cookie check still knows every environment's session cookie", () => {
    // The origin guard (site-origin-guard.ts) treats a request with this cookie as credentialed.
    for (const name of [...DEPLOYED, "local"] as const) {
      const token = nameOf(env[name], "session_token");
      expect(hasSessionCookie(`theme=dark; ${token}=abc.def`), `${name} ${token}`).toBe(true);
    }
    expect(hasSessionCookie("__Secure-academorix-staging.session_token=abc")).toBe(true);
  });

  it("staging reads its own session cookie, never production's that the browser also sends", () => {
    const own = nameOf(env.staging, "session_token");
    const production = nameOf(env.production, "session_token");
    expect(isSessionTokenPair(`${own}=s`, env.staging.cookiePrefix)).toBe(true);
    expect(isSessionTokenPair(`${production}=p`, env.staging.cookiePrefix)).toBe(false);
    expect(isSessionTokenPair(`${production}=p`, env.production.cookiePrefix)).toBe(true);
    expect(isSessionTokenPair(`${own}=s`, env.production.cookiePrefix)).toBe(false);
    // Unprefixed (a local run) still counts; a pair with no value separator never does.
    expect(isSessionTokenPair("better-auth.session_token=l", DEFAULT_COOKIE_PREFIX)).toBe(true);
    expect(isSessionTokenPair("better-auth.session_token", DEFAULT_COOKIE_PREFIX)).toBe(false);
  });
});

describe("an Ops claim names only its own environment's Ops host", () => {
  it("each deployed environment accepts exactly its own Ops host", () => {
    expect(opsClaimHostsFor(env.production)).toEqual(["ops.academorix.com"]);
    expect(opsClaimHostsFor(env.staging)).toEqual(["staging.ops.academorix.com"]);
    expect(opsClaimHostsFor(env.stagingAws)).toEqual(["ops.academorix.online"]);
    expect(opsClaimHostsFor(env.preview)).toEqual([]);
  });

  it("local and test accept every environment's Ops host (the tests mint claims for each)", () => {
    expect(opsClaimHostsFor(env.local)).toEqual([
      "ops.academorix.com",
      "staging.ops.academorix.com",
      "ops.academorix.online",
    ]);
  });

  it("a validly signed staging claim is refused by production's hosts, and the reverse", async () => {
    const { createHmac } = await import("node:crypto");
    const key = "k".repeat(32);
    const now = Date.UTC(2026, 10, 30, 12, 0, 0);
    const claim = (host: string) => {
      const iat = now / 1000;
      const body = `v1.${Buffer.from(
        JSON.stringify({ v: 1, email: "op@example.test", host, iat, exp: iat + 60 }),
      ).toString("base64url")}`;
      return `${body}.${createHmac("sha256", key).update(body).digest("base64url")}`;
    };
    const verdict = (host: string, c: (typeof env)[Env]) =>
      verifyOpsClaim(claim(host), [key], "op@example.test", now, opsClaimHostsFor(c));
    expect(verdict("staging.ops.academorix.com", env.production)).toEqual({
      ok: false,
      reason: "wrong host",
    });
    expect(verdict("ops.academorix.com", env.staging)).toEqual({ ok: false, reason: "wrong host" });
    expect(verdict("ops.academorix.com", env.stagingAws)).toEqual({
      ok: false,
      reason: "wrong host",
    });
    expect(verdict("ops.academorix.com", env.production)).toMatchObject({ ok: true });
    expect(verdict("staging.ops.academorix.com", env.staging)).toMatchObject({ ok: true });
  });
});
