import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { ALL_SITE_APEXES, configFor } from "#lib/env-config";
import { isSiteHost } from "#lib/site-hosts";
import {
  isTrustedUrlFor,
  trustedOriginsFor,
} from "../modules/identity/services/better-auth.service";
import { isAcademyLabel } from "../modules/sign_in/functions/sign-in-hosts.function";
import {
  apiOriginRule,
  isSiteOrigin,
  siteRefusal,
} from "../modules/identity/functions/site-origin-guard.function";

/*
 * Better Auth's trusted origins per environment (apps/academorix/docs/src/internal/runbooks/review-loop.md). ACA-2766: there is
 * no shared static list any more; each environment names its own hosts and nothing of another
 * (env-config `trustedOrigins`). Pinned in full for production and for the Encore environment named
 * `staging`; env-trust.test.ts checks every environment against its own hosts.
 */

const PRODUCTION = [
  "https://*.academorix.com",
  "https://app.academorix.com",
  "https://auth.academorix.com",
  "https://console.academorix.com",
  "https://*.console.academorix.com",
  "https://*.academorix.app",
  "https://ops.academorix.com",
  "academorix://",
];

const STAGING = [
  "https://staging.console.academorix.com",
  "https://staging.ops.academorix.com",
  "academorix://",
];

const origins = (encoreEnv: string, api: string, type: "staging" | "production", preview = false) =>
  trustedOriginsFor(configFor(type, api, encoreEnv, preview).trustedOrigins, false);

describe("trusted origins per environment", () => {
  it("production: its own hosts and no staging host (pinned)", () => {
    expect(origins("production-aws", "https://api.academorix.com", "production")).toEqual(
      PRODUCTION,
    );
    expect(origins("production", "https://api.academorix.com", "production")).toEqual(PRODUCTION);
  });

  it("the Encore environment `staging`: its console and ops console, no production host (pinned)", () => {
    expect(origins("staging", "https://staging-academorix-xt52.encr.app", "staging")).toEqual(
      STAGING,
    );
  });

  it("staging-aws, dev and a preview trust only their own hosts", () => {
    expect(
      origins("staging-aws", "https://staging-aws-academorix-xt52.encr.app", "staging"),
    ).toEqual([
      "https://*.academorix.online",
      "https://app.academorix.online",
      "https://ace.academorix.online",
      "academorix://",
    ]);
    expect(origins("dev", "https://dev-academorix-xt52.encr.app", "staging")).toEqual([
      "https://academorix-console-dev.academorix.workers.dev",
      "https://academorix-operator-dev.academorix.workers.dev",
      "academorix://",
    ]);
    expect(origins("pr7", "https://pr7-academorix-xt52.encr.app", "staging", true)).toEqual([
      "https://pr-7-academorix-console-preview.academorix.workers.dev",
      "academorix://",
    ]);
    // Never a wildcard on a shared suffix.
    for (const env of ["dev", "pr7"])
      for (const o of origins(env, "https://x.encr.app", "staging", env === "pr7"))
        expect(/\*.*(workers\.dev|encr\.app)/.test(o)).toBe(false);
  });
});

/*
 * F45 (lead, 18 Nov): the hosts that may sign in are NAMED. A wildcard entry `https://*.<apex>`
 * covers the academy hosts only (one label, a workspace slug anyone could hold, or its `-sandbox`
 * host); the product hosts (`app.`, `auth.`, `ops.`) are listed exactly; every other host under a
 * trusted apex (`pitch.`, `360.`, `design.`, `crm.`, a deeper name) is refused as an Origin and as a
 * return address, in production and in staging-aws alike, without being listed anywhere.
 */
describe("only the named hosts may sign in (F45)", () => {
  const cfg = (encoreEnv: string, type: "staging" | "production", preview = false) =>
    configFor(type, "https://x.encr.app", encoreEnv, preview);
  /** The origins `authTrustedOrigins` builds for an environment, without the local servers. */
  const originsOf = (c: ReturnType<typeof cfg>) =>
    trustedOriginsFor(c.trustedOrigins, false, [c.consoleUrl, c.authUrl, c.opsUrl]);
  const trusted = (c: ReturnType<typeof cfg>, url: string) =>
    isTrustedUrlFor(url, originsOf(c), c.untrustedHosts);

  const aws = cfg("staging-aws", "staging");
  const prod = cfg("production-aws", "production");

  it("academy hosts, their sandbox hosts and the product hosts may sign in", () => {
    for (const url of [
      "https://falcons.academorix.com/teams",
      "https://al-noor-fc.academorix.com/",
      "https://falcons-sandbox.academorix.com/",
      "https://app.academorix.com/",
      "https://auth.academorix.com/reset-password",
      "https://ops.academorix.com/",
      "https://console.academorix.com/",
      "https://falcons.console.academorix.com/",
      "https://falcons.academorix.app/",
    ])
      expect(trusted(prod, url), url).toBe(true);
  });

  it("every other host under a trusted apex is refused", () => {
    for (const url of [
      "https://pitch.academorix.com/deck",
      "https://360.academorix.com/",
      "https://crm.academorix.com/",
      "https://errors.academorix.com/",
      "https://support.academorix.com/",
      "https://api.academorix.com/",
      "https://abc.academorix.com/", // too short for a workspace slug
      "https://x.falcons.academorix.com/", // two labels deep
      "https://falcons.academorix.com:8443/", // a port
      "https://academorix-sandbox.academorix.com/", // a reserved word's sandbox host
      "https://oversight-demo.academorix.com/", // a Worker host of ours
      // Infra and email-DNS hosts (lead F45, Wave 6): reserved by name or by pattern.
      "https://errors-staging.academorix.com/",
      "https://support-staging.academorix.com/",
      "https://crm-staging.academorix.com/",
      "https://anything-staging.academorix.com/",
      "https://turbo-cache.academorix.com/",
      "https://turbo-cache-write.academorix.com/",
      "https://send.academorix.com/",
      "https://bounce.academorix.com/",
      "https://preview.academorix.com/",
      "https://pitch.academorix.com./", // a trailing dot
      "https://falcons.academorix.com./",
    ])
      expect(trusted(prod, url), url).toBe(false);
    // The guard itself refuses the trailing-dot form (check 081049's note), not only Better Auth.
    expect(isSiteOrigin("https://pitch.academorix.com.", [], originsOf(prod))).toBe(true);
  });

  // ACA-3137 FLAG 1 (CTO 3 Dec): academorix.online is staging-aws's own platform domain again, not a
  // site apex. Its console, sign-in and ops hosts and its academies' `<slug>.` workspace hosts may
  // sign in there; its academy WEBSITES (`<slug>.sites.academorix.online`) stay site hosts, refused
  // everywhere; the internal 360. / pitch. sites stay denied, and every other unnamed host under the
  // apex is refused by the academy rule (F45). Production still trusts no .online host.
  it("staging-aws trusts its own platform hosts on academorix.online", () => {
    for (const url of [
      "https://console.academorix.online/", // the console (ACA-3137 FLAG 3)
      "https://app.academorix.online/", // retired: 301 to console., still named
      "https://auth.academorix.online/reset-password",
      "https://ops.academorix.online/",
      "https://falcons.academorix.online/teams",
      "https://falcons-sandbox.academorix.online/",
      "https://ace.academorix.online/", // the seeded demo academy, named exactly
    ])
      expect(trusted(aws, url), url).toBe(true);
    // A platform host, not a site host (the API itself is never a sign-in origin, as in production).
    for (const host of ["app", "auth", "console", "api", "ops"])
      expect(isSiteHost(`${host}.academorix.online`, ALL_SITE_APEXES), host).toBe(false);
    // production never trusted the .online hosts, and still does not: it denies the whole domain
    // by name (OTHER_ENV_DENIED_HOSTS), so its site-origin guard refuses them as before.
    for (const url of ["https://falcons.academorix.online/", "https://auth.academorix.online/"])
      expect(trusted(prod, url), url).toBe(false);
    for (const origin of ["https://app.academorix.online", "https://falcons.academorix.online"]) {
      expect(isSiteOrigin(origin, prod.untrustedHosts, originsOf(prod)), origin).toBe(true);
      expect(
        apiOriginRule(
          { origin, cookie: "x.session_token=1" },
          prod.untrustedHosts,
          originsOf(prod),
        ),
      ).toBe("refuse");
    }
  });

  it("staging-aws still refuses every academy-website host and its internal and unnamed hosts", () => {
    for (const url of [
      // academy websites (the staging-aws site apex), in every spelling
      "https://falcons.sites.academorix.online/",
      "https://FALCONS.Sites.Academorix.Online/teams",
      "https://sites.academorix.online/",
      "https://x.falcons.sites.academorix.online/",
      // internal sites behind Access (denied) and unnamed hosts under the apex
      "https://360.academorix.online/",
      "https://pitch.academorix.online/deck",
      "https://PITCH.academorix.online/",
      "https://x.360.academorix.online/",
      "https://design.academorix.online/",
      "https://brand.academorix.online/",
      "https://hub.academorix.online/",
      "https://x.falcons.academorix.online/", // two labels deep
      "https://falcons.academorix.online:8443/", // a port
      // another environment's academy websites
      "https://falcons.academorix.site/",
      "https://falcons-sites-staging.academorix.com/",
    ])
      expect(trusted(aws, url), url).toBe(false);
  });

  it("an Origin or redirect field on an academorix.online website or internal host is a site origin", () => {
    const awsOrigins = originsOf(aws);
    for (const list of [aws.untrustedHosts, []]) {
      for (const origin of [
        "https://360.academorix.online",
        "https://pitch.academorix.online",
        "https://falcons.sites.academorix.online",
      ]) {
        expect(isSiteOrigin(origin, list, awsOrigins), origin).toBe(true);
        expect(siteRefusal({ origin }, list, awsOrigins)).toBe("origin");
        expect(apiOriginRule({ origin, cookie: "x.session_token=1" }, list, awsOrigins)).toBe(
          "refuse",
        );
        expect(apiOriginRule({ origin }, list, awsOrigins)).toBe("anonymous");
      }
      // Its own platform and workspace hosts are not.
      for (const origin of [
        "https://app.academorix.online",
        "https://auth.academorix.online",
        "https://falcons.academorix.online",
      ]) {
        expect(isSiteOrigin(origin, list, awsOrigins), origin).toBe(false);
        expect(
          siteRefusal({ origin, body: { callbackURL: "/teams" } }, list, awsOrigins),
        ).toBeNull();
        expect(apiOriginRule({ origin, cookie: "x.session_token=1" }, list, awsOrigins)).toBe(
          "proceed",
        );
      }
      // A trusted console Origin naming a website or internal return address: refused on the callback.
      for (const callbackURL of [
        "https://360.academorix.online/",
        "https://falcons.sites.academorix.online/",
      ])
        expect(
          siteRefusal(
            { origin: "https://app.academorix.online", body: { callbackURL } },
            list,
            awsOrigins,
          ),
          callbackURL,
        ).toBe("callback");
    }
  });

  it("the guard refuses an unnamed host as an Origin and in a redirect field", () => {
    for (const [c, origin] of [
      [prod, "https://pitch.academorix.com"],
      [prod, "https://design.academorix.com"],
      [prod, "https://crm.academorix.com"],
    ] as const) {
      const list = originsOf(c);
      const denied = c.untrustedHosts;
      expect(isSiteOrigin(origin, denied, list), origin).toBe(true);
      expect(siteRefusal({ origin }, denied, list)).toBe("origin");
      expect(
        siteRefusal(
          { origin: c.consoleUrl, body: { fetchOptions: { callbackURL: `${origin}/x` } } },
          denied,
          list,
        ),
      ).toBe("callback");
      expect(
        siteRefusal(
          { origin: c.consoleUrl, query: { redirectTo: `//${new URL(origin).host}/x` } },
          denied,
          list,
        ),
      ).toBe("callback");
      expect(apiOriginRule({ origin, cookie: "x.session_token=1" }, denied, list)).toBe("refuse");
      expect(apiOriginRule({ origin }, denied, list)).toBe("anonymous");
    }
    for (const origin of ["https://falcons.academorix.com", "https://app.academorix.com"]) {
      const list = originsOf(prod);
      expect(
        siteRefusal({ origin, body: { callbackURL: "/teams" } }, prod.untrustedHosts, list),
      ).toBeNull();
      expect(
        apiOriginRule({ origin, cookie: "x.session_token=1" }, prod.untrustedHosts, list),
      ).toBe("proceed");
    }
  });

  it("a one-slash or no-slash spelling of an unnamed host is refused too (follow-up 2)", () => {
    const list = originsOf(prod);
    for (const callbackURL of ["https:/pitch.academorix.com/x", "https:pitch.academorix.com/x"]) {
      expect(trusted(prod, callbackURL), callbackURL).toBe(false);
      expect(
        siteRefusal({ origin: prod.consoleUrl, body: { callbackURL } }, prod.untrustedHosts, list),
        callbackURL,
      ).toBe("callback");
    }
    // A relative path and an academy host in the same spellings still pass.
    expect(
      siteRefusal({ origin: prod.consoleUrl, body: { callbackURL: "/teams" } }, [], list),
    ).toBeNull();
    expect(trusted(prod, "https:/falcons.academorix.com/x")).toBe(true);
  });

  it("a preview with no number trusts no other environment's console (follow-up 3)", () => {
    const c = cfg("pr-unknown", "staging", true);
    expect(c.consoleUrl).toBe("https://academorix-console-dev.academorix.workers.dev");
    expect(originsOf(c)).not.toContain(c.consoleUrl);
    expect(trusted(c, `${c.consoleUrl}/reset-password`)).toBe(false);
    // The product hosts of production and staging-aws are still named.
    expect(originsOf(prod)).toContain("https://auth.academorix.com");
    expect(originsOf(aws)).toContain("https://auth.academorix.online");
  });

  it("hosts outside every trusted apex are left to Better Auth (the guard does not widen anything)", () => {
    expect(isSiteOrigin("https://example.com", [], originsOf(prod))).toBe(false);
    expect(trusted(prod, "https://example.com/")).toBe(false);
  });

  it("no one-label host our Workers route under the apexes counts as an academy host", () => {
    // A trusted wildcard lets an academy label sign in, so every host of ours under academorix.com
    // and .online must be a reserved slug. Read from every app's wrangler.jsonc, plus the internal
    // Worker's hosts, which live outside this repo (check 081049's note).
    const apps = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../../apps");
    const labels = new Set(["360", "pitch", "design", "brand", "hub"]);
    // Apps sit under their product (apps/<product>/<app>/wrangler.jsonc); a flat app is read too.
    const dirs = readdirSync(apps).flatMap((product) => [
      join(apps, product),
      ...(() => {
        try {
          return readdirSync(join(apps, product)).map((app) => join(apps, product, app));
        } catch {
          return [];
        }
      })(),
    ]);
    for (const dir of dirs) {
      let text: string;
      try {
        text = readFileSync(join(dir, "wrangler.jsonc"), "utf8");
      } catch {
        continue;
      }
      for (const m of text.matchAll(/"([a-z0-9-]+)\.academorix\.(?:com|online)(?:\/\*)?"/g))
        labels.add(m[1]!);
    }
    expect(labels.has("oversight-demo"), "the scan reads the Workers' routes").toBe(true);
    expect([...labels].filter(isAcademyLabel), "Worker hosts an academy could claim").toEqual([]);
  });

  it("no host the runbooks name under the apexes counts as an academy host (Wave 6)", () => {
    // The infra, domain and email-DNS runbooks are where our hosts are written down. Both spellings
    // are read: `errors-staging.academorix.com` and the short `crm-staging.` of a host table. An
    // example academy host in a runbook is written `<slug>.academorix.com`, which is not read.
    const runbooks = resolve(
      dirname(fileURLToPath(import.meta.url)),
      "../../../../../apps/academorix/docs/src/internal/runbooks",
    );
    const labels = new Set<string>();
    for (const file of readdirSync(runbooks).filter((f) => f.endsWith(".md"))) {
      const text = readFileSync(join(runbooks, file), "utf8");
      for (const m of text.matchAll(
        /(?<![a-z0-9._<*-])([a-z0-9][a-z0-9-]*)\.academorix\.(?:com|online)\b/g,
      ))
        labels.add(m[1]!);
    }
    for (const file of ["infra-platform.md", "domains.md", "email-deliverability.md"]) {
      const text = readFileSync(join(runbooks, file), "utf8");
      for (const m of text.matchAll(/`([a-z0-9][a-z0-9-]*)\.`/g)) labels.add(m[1]!);
    }
    for (const seen of ["errors-staging", "crm-staging", "support-staging", "turbo-cache", "send"])
      expect(labels.has(seen), `the scan reads ${seen}`).toBe(true);
    expect([...labels].filter(isAcademyLabel), "runbook hosts an academy could claim").toEqual([]);
  });

  it("every seeded academy but the 3-letter demo slug is an academy host", () => {
    const seed = resolve(
      dirname(fileURLToPath(import.meta.url)),
      "../../../../platform/service-kit/seed",
    );
    const slugs = new Set<string>();
    for (const file of readdirSync(seed).filter(
      (f) => f.endsWith(".ts") && !f.endsWith(".test.ts"),
    ))
      for (const m of readFileSync(join(seed, file), "utf8").matchAll(/\bslug: "([a-z0-9-]+)"/g))
        slugs.add(m[1]!);
    expect(slugs.has("ace"), "the scan reads the demo world").toBe(true);
    for (const slug of slugs) {
      const origin = `https://${slug}.academorix.com`;
      const academy = slug !== "ace";
      expect(trusted(prod, `${origin}/`), origin).toBe(academy);
      expect(
        apiOriginRule(
          { origin, cookie: "x.session_token=1" },
          prod.untrustedHosts,
          originsOf(prod),
        ),
      ).toBe(academy ? "proceed" : "refuse");
    }
    // The demo host is named on staging-aws only (academorix.online is its platform domain again,
    // ACA-3137 FLAG 1): trusted there, never in production.
    expect(trusted(aws, "https://ace.academorix.online/")).toBe(true);
    expect(trusted(prod, "https://ace.academorix.online/")).toBe(false);
  });
});
