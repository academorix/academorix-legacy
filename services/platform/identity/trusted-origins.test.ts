import { describe, expect, it } from "vitest";

import { configFor } from "../../lib/env-config";
import { trustedOriginsFor } from "./better-auth";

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
