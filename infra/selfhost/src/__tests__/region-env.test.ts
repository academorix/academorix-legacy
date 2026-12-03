// Academorix file contract:
// Purpose: proves academorix-up hands the app container the configured self-host region as AWS_REGION in every self-host region (ACA-3137 x7 forward: the keyless video store, the inbound mail store and the document-scanning gate follow the stack's region, nothing defaults to one region), and that the services' written-out self-host region list (service-kit aws-runtime-credentials.ts) is exactly this stack's SELFHOST_REGIONS.
// Boundary: no AWS: reads hostBootstrap's lines and the service-kit source text; names only.
// Runtime: node --test (type stripping), from infra/selfhost: `pnpm test`
// Governing contract: infra/selfhost/RUNBOOK-PROD.md §3
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { HOST_ENV, hostBootstrap } from "../app-stack.ts";
import { SELFHOST_REGIONS } from "../config.ts";
import { loadEncoreResources } from "../resources.ts";

const resources = loadEncoreResources();
const serviceKit = readFileSync(
  new URL("../../../../services/platform/service-kit/aws-runtime-credentials.ts", import.meta.url),
  "utf8",
);

describe("academorix-up: AWS_REGION is the configured self-host region", () => {
  it("names the variable the services read", () => {
    assert.equal(HOST_ENV.awsRegion, "AWS_REGION");
    assert.match(serviceKit, /export const SELFHOST_REGION_ENV = "AWS_REGION";/);
  });

  for (const region of SELFHOST_REGIONS)
    it(`writes AWS_REGION from REGION=${region} into the app env`, () => {
      const text = hostBootstrap(resources, `1.dkr.ecr.${region}.amazonaws.com/x`, region).join(
        "\n",
      );
      assert.ok(text.includes(`REGION=${region}\n`), "REGION is the stack's region");
      assert.ok(text.includes(`printf '%s=%s\\n' AWS_REGION "$REGION"`), "AWS_REGION follows it");
    });

  it("the service-kit self-host region list is exactly this stack's", () => {
    const m = /export const SELFHOST_REGIONS = \[([^\]]*)\]/.exec(serviceKit);
    assert.ok(m, "service-kit SELFHOST_REGIONS not found");
    const theirs = [...m[1]!.matchAll(/"([a-z0-9-]+)"/g)].map((x) => x[1]);
    assert.deepEqual([...theirs].sort(), [...SELFHOST_REGIONS].sort());
  });
});
