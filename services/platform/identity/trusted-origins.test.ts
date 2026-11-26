import { describe, expect, it } from "vitest";

import { configFor } from "../../lib/env-config";
import { isTrustedUrlFor, trustedOriginsFor } from "./better-auth";
import { apiOriginRule, isSiteOrigin, siteRefusal } from "./site-origin-guard";

/*
 * Better Auth's trusted origins per environment (docs/runbooks/review-loop.md). Pinned in full for
 * production and for the Encore environment named `staging`: adding dev, previews and staging-aws
 * must change nothing for either.
 */

const STATIC = [
  "https://*.academorix.com",
  "https://console.academorix.com",
  "https://staging.console.academorix.com",
  "https://*.console.academorix.com",
  "https://*.staging.console.academorix.com",
  "https://*.academorix.app",
  "https://ops.academorix.com",
  "https://staging.ops.academorix.com",
  "academorix://",
];

const origins = (encoreEnv: string, api: string, type: "staging" | "production", preview = false) =>
  trustedOriginsFor(configFor(type, api, encoreEnv, preview).trustedOrigins, false);

describe("trusted origins per environment", () => {
  it("production: the static list and nothing else (pinned)", () => {
    expect(origins("prod-aws", "https://api.academorix.com", "production")).toEqual(STATIC);
    expect(origins("production", "https://api.academorix.com", "production")).toEqual(STATIC);
  });

  it("the Encore environment `staging`: unchanged (pinned)", () => {
    expect(origins("staging", "https://staging-academorix-xt52.encr.app", "staging")).toEqual(
      STATIC,
    );
  });

  it("staging-aws, dev and a preview add only their own hosts", () => {
    const extra = (list: string[]) => list.filter((o) => !STATIC.includes(o));
    expect(
      extra(origins("staging-aws", "https://staging-aws-academorix-xt52.encr.app", "staging")),
    ).toEqual(["https://*.academorix.online"]);
    expect(extra(origins("dev", "https://dev-academorix-xt52.encr.app", "staging"))).toEqual([
      "https://academorix-console-dev.academorix.workers.dev",
      "https://academorix-operator-dev.academorix.workers.dev",
    ]);
    expect(extra(origins("pr7", "https://pr7-academorix-xt52.encr.app", "staging", true))).toEqual([
      "https://pr-7-academorix-console-preview.academorix.workers.dev",
    ]);
    // Never a wildcard on a shared suffix.
    for (const env of ["dev", "pr7"])
      for (const o of origins(env, "https://x.encr.app", "staging", env === "pr7"))
        expect(/\*.*(workers\.dev|encr\.app)/.test(o)).toBe(false);
  });
});

/*
 * C-19: on staging-aws `https://*.academorix.online` is trusted, but the internal 360 and pitch
 * sites (behind Access) are refused before the wildcard is tried. Nothing else changes.
 */
describe("staging-aws refuses the internal 360 and pitch hosts", () => {
  const cfg = (encoreEnv: string, type: "staging" | "production", preview = false) =>
    configFor(type, "https://x.encr.app", encoreEnv, preview);
  const trusted = (c: ReturnType<typeof cfg>, url: string) =>
    isTrustedUrlFor(url, trustedOriginsFor(c.trustedOrigins, false), c.untrustedHosts);

  const aws = cfg("staging-aws", "staging");

  // 25 Nov: academorix.online is the staging academy-website apex (envConfig().sites), so every
  // host under it is a site host and never trusted, in every environment. staging-aws, which
  // served its console on the same domain, is retired (CTO, launch 25 Nov).
  it("every academorix.online host is refused on staging-aws: 360., pitch. and the retired console alike", () => {
    for (const url of [
      "https://360.academorix.online/",
      "https://pitch.academorix.online/deck",
      "https://PITCH.academorix.online/",
      "https://x.360.academorix.online/",
      "https://falcons.academorix.online/teams",
      "https://app.academorix.online/",
      "https://auth.academorix.online/reset-password",
    ])
      expect(trusted(aws, url)).toBe(false);
  });

  it("an Origin or redirect field on academorix.online is a site origin, with or without the deny list", () => {
    const denied = aws.untrustedHosts;
    for (const list of [denied, []]) {
      for (const host of ["360", "pitch", "falcons", "app"]) {
        const origin = `https://${host}.academorix.online`;
        expect(isSiteOrigin(origin, list)).toBe(true);
        expect(siteRefusal({ origin }, list)).toBe("origin");
        expect(apiOriginRule({ origin, cookie: "x.session_token=1" }, list)).toBe("refuse");
        expect(apiOriginRule({ origin }, list)).toBe("anonymous");
      }
      // A trusted console Origin naming an academorix.online return address: refused on the callback.
      expect(
        siteRefusal(
          {
            origin: "https://staging.console.academorix.com",
            body: { callbackURL: "https://360.academorix.online/" },
          },
          list,
        ),
      ).toBe("callback");
    }
  });

  it("production and the other environments trust exactly what they did (same host, no deny list)", () => {
    for (const [encoreEnv, type, preview] of [
      ["prod-aws", "production", false],
      ["production", "production", false],
      ["staging", "staging", false],
      ["dev", "staging", false],
      ["pr7", "staging", true],
    ] as const) {
      const c = cfg(encoreEnv, type, preview);
      expect(c.untrustedHosts).toEqual([]);
      // The deny list is not applied: the result equals the old (wildcard-only) check.
      for (const url of [
        "https://360.academorix.online/",
        "https://pitch.academorix.online/",
        "https://app.academorix.com/",
        "https://falcons.academorix.com/",
        "https://360.academorix.com/",
      ])
        expect(trusted(c, url)).toBe(
          isTrustedUrlFor(url, trustedOriginsFor(c.trustedOrigins, false), []),
        );
    }
    // production does not trust the .online hosts at all (never did): unchanged.
    const prod = cfg("prod-aws", "production");
    expect(trusted(prod, "https://360.academorix.online/")).toBe(false);
    expect(trusted(prod, "https://falcons.academorix.online/")).toBe(false);
    expect(trusted(prod, "https://falcons.academorix.com/")).toBe(true);
  });
});
