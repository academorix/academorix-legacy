// Academorix file contract:
// Purpose: pins the AZs of the production-selfhost VPC per region (ACA-3137, CTO 3 Dec): me-central-1 spans a and c by default (EC2 refused subnets in me-central-1b, mec1-az2), me-south-1 (Bahrain, production while me-central-1 is impaired) spans a, b and c; -c azs= is honoured in both, the app host sits in the first AZ, and bad values and non-GCC regions are refused. The interim EU region (owner FIG-88 3 Dec), eu-south-1, spans a, b and c, honours -c azs=, and is refused without -c interimEu=true; eu-west-3 is refused with and without it (ACA-3982 wave r6: it needs a new owner signature).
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
import { parseAzs, parseRegion, REGION_REQUIRED, stackIds } from "../config.ts";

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
  buildSelfhostApp(
    app,
    (k) => app.node.tryGetContext(k) as unknown,
    () => {},
  );
  const assembly = app.synth();
  const resources = (id: string) =>
    (assembly.getStackByName(id).template as { Resources?: Record<string, Resource> }).Resources ??
    {};
  return { app, assembly, resources };
}

/** The AZ of every subnet in the data stack. */
const subnetAzs = (res: Record<string, Resource>) =>
  new Set(
    Object.values(res)
      .filter((r) => r.Type === "AWS::EC2::Subnet")
      .map((r) => r.Properties?.AvailabilityZone as string),
  );

/** The AZ of the subnet the app host sits in. */
function hostAzs(resources: (id: string) => Record<string, Resource>) {
  const data = resources(stackIds.data);
  const host = Object.values(resources(stackIds.app)).find((r) => r.Type === "AWS::EC2::Instance");
  assert.ok(host, "the app stack has one EC2 host");
  const hostJson = JSON.stringify(host.Properties);
  return Object.entries(data)
    .filter(([, r]) => r.Type === "AWS::EC2::Subnet")
    .filter(([id]) => hostJson.includes(id))
    .map(([, r]) => r.Properties?.AvailabilityZone);
}

describe("production-selfhost availability zones, me-central-1", () => {
  const R = "me-central-1";

  it("is no default region: the region is required (ACA-3987)", () => {
    assert.throws(() => parseRegion(undefined), { message: REGION_REQUIRED });
    assert.equal(parseRegion(R), R);
  });

  it("spans me-central-1a and me-central-1c by default, never 1b", () => {
    const { assembly, resources } = synth({ region: R });
    assert.equal(assembly.getStackByName(stackIds.data).environment.region, R);
    const azs = subnetAzs(resources(stackIds.data));
    assert.deepEqual([...azs].sort(), [`${R}a`, `${R}c`]);
    assert.ok(!azs.has(`${R}b`), "no subnet may sit in me-central-1b (mec1-az2)");
  });

  it("puts the app host in a private subnet of the first AZ", () => {
    assert.deepEqual(hostAzs(synth({ region: R }).resources), [`${R}a`]);
  });

  it("follows -c azs=a,b when given", () => {
    const { resources } = synth({ region: R, azs: "a,b" });
    assert.deepEqual([...subnetAzs(resources(stackIds.data))].sort(), [`${R}a`, `${R}b`]);
  });

  it("records a, b and c as the region's AZs in context", () => {
    const { app } = synth({ region: R });
    assert.deepEqual(
      app.node.tryGetContext(`availability-zones:account=000000000000:region=${R}`),
      [`${R}a`, `${R}b`, `${R}c`],
    );
  });

  it("parses suffixes and full names, and refuses bad lists", () => {
    assert.deepEqual(parseAzs(undefined, R), [`${R}a`, `${R}c`]);
    assert.deepEqual(parseAzs("c, a", R), [`${R}c`, `${R}a`]);
    assert.deepEqual(parseAzs([`${R}a`, "b"], R), [`${R}a`, `${R}b`]);
    assert.throws(() => parseAzs("a", R), /at least two/);
    assert.throws(() => parseAzs("a,a", R), /twice/);
    assert.throws(() => parseAzs("a,d", R), /not an AZ/);
    assert.throws(() => parseAzs("me-south-1a,me-south-1b", R), /not an AZ of me-central-1/);
  });
});

describe("production-selfhost availability zones, me-south-1 (Bahrain)", () => {
  const R = "me-south-1";

  it("spans me-south-1a, 1b and 1c by default, in me-south-1", () => {
    const { assembly, resources } = synth({ region: R });
    for (const s of assembly.stacks) assert.equal(s.environment.region, R, s.stackName);
    assert.deepEqual([...subnetAzs(resources(stackIds.data))].sort(), [`${R}a`, `${R}b`, `${R}c`]);
  });

  it("puts the app host in a private subnet of the first AZ", () => {
    assert.deepEqual(hostAzs(synth({ region: R }).resources), [`${R}a`]);
    assert.deepEqual(hostAzs(synth({ region: R, azs: "c,a" }).resources), [`${R}c`]);
  });

  it("follows -c azs= when given", () => {
    const { resources } = synth({ region: R, azs: "a,c" });
    assert.deepEqual([...subnetAzs(resources(stackIds.data))].sort(), [`${R}a`, `${R}c`]);
  });

  it("records a, b and c as the region's AZs in context, never me-central-1's", () => {
    const { app } = synth({ region: R });
    assert.deepEqual(
      app.node.tryGetContext(`availability-zones:account=000000000000:region=${R}`),
      [`${R}a`, `${R}b`, `${R}c`],
    );
    assert.equal(
      app.node.tryGetContext("availability-zones:account=000000000000:region=me-central-1"),
      undefined,
    );
  });

  it("parses suffixes and full names, and refuses bad lists", () => {
    assert.deepEqual(parseAzs(undefined, R), [`${R}a`, `${R}b`, `${R}c`]);
    assert.deepEqual(parseAzs("b, a", R), [`${R}b`, `${R}a`]);
    assert.deepEqual(parseAzs([`${R}c`, "a"], R), [`${R}c`, `${R}a`]);
    assert.throws(() => parseAzs("a", R), /at least two/);
    assert.throws(() => parseAzs("b,b", R), /twice/);
    assert.throws(() => parseAzs("a,d", R), /not an AZ/);
    assert.throws(() => parseAzs("me-central-1a,me-central-1c", R), /not an AZ of me-south-1/);
  });
});

for (const R of ["eu-south-1"] as const) {
  // ACA-3982 wave r6: the unsigned region, never an AZ of the interim one
  const other = "eu-west-3";
  describe(`production-selfhost availability zones, ${R} (interim EU, -c interimEu=true)`, () => {
    const EU = { region: R, interimEu: "true" };

    it(`spans ${R}a, b and c by default, in ${R}`, () => {
      const { assembly, resources } = synth(EU);
      for (const s of assembly.stacks) assert.equal(s.environment.region, R, s.stackName);
      assert.deepEqual([...subnetAzs(resources(stackIds.data))].sort(), [
        `${R}a`,
        `${R}b`,
        `${R}c`,
      ]);
    });

    it("puts the app host in a private subnet of the first AZ", () => {
      assert.deepEqual(hostAzs(synth(EU).resources), [`${R}a`]);
      assert.deepEqual(hostAzs(synth({ ...EU, azs: "b,c" }).resources), [`${R}b`]);
    });

    it("follows -c azs= when given", () => {
      const { resources } = synth({ ...EU, azs: "a,c" });
      assert.deepEqual([...subnetAzs(resources(stackIds.data))].sort(), [`${R}a`, `${R}c`]);
    });

    it("records a, b and c as the region's AZs in context, never another region's", () => {
      const { app } = synth(EU);
      assert.deepEqual(
        app.node.tryGetContext(`availability-zones:account=000000000000:region=${R}`),
        [`${R}a`, `${R}b`, `${R}c`],
      );
      for (const r of ["me-central-1", "me-south-1", other])
        assert.equal(
          app.node.tryGetContext(`availability-zones:account=000000000000:region=${r}`),
          undefined,
        );
    });

    it("parses suffixes and full names, and refuses bad lists", () => {
      assert.deepEqual(parseAzs(undefined, R), [`${R}a`, `${R}b`, `${R}c`]);
      assert.deepEqual(parseAzs("c, a", R), [`${R}c`, `${R}a`]);
      assert.throws(() => parseAzs("a", R), /at least two/);
      assert.throws(() => parseAzs("a,d", R), /not an AZ/);
      assert.throws(() => parseAzs("me-south-1a,me-south-1b", R), new RegExp(`not an AZ of ${R}`));
      assert.throws(() => parseAzs(`${other}a,${other}b`, R), new RegExp(`not an AZ of ${R}`));
    });

    it("is refused without -c interimEu=true, even with -c azs", () => {
      assert.throws(() => parseRegion(R), /without -c interimEu=true\. Residency rule/);
      assert.equal(parseRegion(R, true), R);
      assert.throws(() => synth({ region: R, azs: "a,b" }), /without -c interimEu=true/);
    });
  });
}

describe("eu-west-3 (ACA-3982 wave r6): refused until a new owner signature", () => {
  it("is refused at parse and at synth, with and without -c interimEu=true, even with -c azs", () => {
    for (const interim of [false, true])
      assert.throws(() => parseRegion("eu-west-3", interim), /needs a new owner signature/);
    assert.throws(() => parseRegion(" eu-west-3 ", true), /needs a new owner signature/);
    for (const extra of [{}, { interimEu: "true" }, { interimEu: "true", azs: "a,b" }])
      assert.throws(
        () => synth({ region: "eu-west-3", ...extra }),
        /eu-west-3 is refused: it needs a new owner signature/,
      );
  });
});

describe("production-selfhost region (GCC only)", () => {
  it("accepts me-central-1 and me-south-1", () => {
    assert.equal(parseRegion("me-central-1"), "me-central-1");
    assert.equal(parseRegion(" me-south-1 "), "me-south-1");
  });

  it("refuses any region outside the GCC, at parse and at synth", () => {
    for (const r of [
      "eu-west-1",
      "us-east-1",
      "me-central-2",
      "il-central-1",
      "ap-south-1",
      "ME-SOUTH-1",
    ])
      assert.throws(() => parseRegion(r), /GCC only/, r);
    assert.throws(() => synth({ region: "eu-central-1" }), /eu-central-1 is refused.*GCC only/);
  });
});
