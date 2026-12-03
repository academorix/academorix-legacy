// Academorix file contract:
// Purpose: pins the AZs of the production-selfhost VPC (ACA-3137, CTO 3 Dec): a and c by default (EC2 refused subnets in me-central-1b, mec1-az2), overridable with -c azs=, the app host in the first AZ, and bad values refused.
// Boundary: synth only, dummy account 000000000000, no AWS call; reads committed files.
// Runtime: node --test (type stripping), from infra/selfhost: `pnpm test`
// Governing contract: infra/selfhost/RUNBOOK-PROD.md
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";

import { App } from "aws-cdk-lib";

import { buildSelfhostApp } from "../app.ts";
import { parseAzs, REGION, stackIds } from "../config.ts";

const ROOT = new URL("../../", import.meta.url);

type Resource = { Type: string; Properties?: Record<string, unknown> };

/** Synthesises every stack with the committed cdk.json context plus `extra`. */
function synth(extra: Record<string, unknown> = {}) {
  const cdkJson = JSON.parse(readFileSync(new URL("cdk.json", ROOT), "utf8")) as {
    context: Record<string, unknown>;
  };
  const app = new App({
    context: { ...cdkJson.context, account: "000000000000", ...extra },
    outdir: mkdtempSync(join(tmpdir(), "selfhost-azs-")),
  });
  buildSelfhostApp(app, (k) => app.node.tryGetContext(k) as unknown);
  const assembly = app.synth();
  const resources = (id: string) =>
    (assembly.getStackByName(id).template as { Resources?: Record<string, Resource> }).Resources ??
    {};
  return { resources };
}

/** The AZ of every subnet in the data stack. */
const subnetAzs = (res: Record<string, Resource>) =>
  new Set(
    Object.values(res)
      .filter((r) => r.Type === "AWS::EC2::Subnet")
      .map((r) => r.Properties?.AvailabilityZone as string),
  );

describe("production-selfhost availability zones", () => {
  it("spans me-central-1a and me-central-1c by default, never 1b", () => {
    const { resources } = synth();
    const azs = subnetAzs(resources(stackIds.data));
    assert.deepEqual([...azs].sort(), [`${REGION}a`, `${REGION}c`]);
    assert.ok(!azs.has(`${REGION}b`), "no subnet may sit in me-central-1b (mec1-az2)");
  });

  it("puts the app host in a private subnet of the first AZ", () => {
    const { resources } = synth();
    const data = resources(stackIds.data);
    const host = Object.values(resources(stackIds.app)).find(
      (r) => r.Type === "AWS::EC2::Instance",
    );
    assert.ok(host, "the app stack has one EC2 host");
    const hostJson = JSON.stringify(host.Properties);
    const subnetIds = Object.entries(data)
      .filter(([, r]) => r.Type === "AWS::EC2::Subnet")
      .filter(([id]) => hostJson.includes(id))
      .map(([, r]) => r.Properties?.AvailabilityZone);
    assert.deepEqual(subnetIds, [`${REGION}a`]);
  });

  it("follows -c azs=a,b when given", () => {
    const { resources } = synth({ azs: "a,b" });
    assert.deepEqual([...subnetAzs(resources(stackIds.data))].sort(), [`${REGION}a`, `${REGION}b`]);
  });

  it("parses suffixes and full names, and refuses bad lists", () => {
    assert.deepEqual(parseAzs(undefined), [`${REGION}a`, `${REGION}c`]);
    assert.deepEqual(parseAzs("c, a"), [`${REGION}c`, `${REGION}a`]);
    assert.deepEqual(parseAzs([`${REGION}a`, "b"]), [`${REGION}a`, `${REGION}b`]);
    assert.throws(() => parseAzs("a"), /at least two/);
    assert.throws(() => parseAzs("a,a"), /twice/);
    assert.throws(() => parseAzs("a,d"), /not an AZ/);
  });
});
