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

  it("a callback on 360. or pitch. is refused; academy and platform hosts still trusted", () => {
    for (const url of [
      "https://360.academorix.online/",
      "https://pitch.academorix.online/deck",
      "https://PITCH.academorix.online/",
      "https://x.360.academorix.online/",
    ])
      expect(trusted(aws, url)).toBe(false);
    for (const url of [
      "https://falcons.academorix.online/teams",
      "https://app.academorix.online/",
      "https://auth.academorix.online/reset-password",
      "https://pitching.academorix.online/",
      "https://my360.academorix.online/",
    ])
      expect(trusted(aws, url)).toBe(true);
  });

  it("an Origin or redirect field naming 360 or pitch is refused on staging-aws only", () => {
    const denied = aws.untrustedHosts;
    for (const host of ["360", "pitch"]) {
      const origin = `https://${host}.academorix.online`;
      expect(isSiteOrigin(origin, denied)).toBe(true);
      expect(siteRefusal({ origin }, denied)).toBe("origin");
      expect(
        siteRefusal(
          { origin: "https://app.academorix.online", body: { callbackURL: `${origin}/` } },
          denied,
        ),
      ).toBe("callback");
      expect(apiOriginRule({ origin, cookie: "x.session_token=1" }, denied)).toBe("refuse");
      expect(apiOriginRule({ origin }, denied)).toBe("anonymous");
      // No deny list: the guard does not look at the host (production and the rest).
      expect(isSiteOrigin(origin, [])).toBe(false);
      expect(siteRefusal({ origin }, [])).toBeNull();
      expect(apiOriginRule({ origin, cookie: "x.session_token=1" }, [])).toBe("proceed");
    }
    expect(siteRefusal({ origin: "https://falcons.academorix.online" }, denied)).toBeNull();
    expect(apiOriginRule({ origin: "https://app.academorix.online" }, denied)).toBe("proceed");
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
