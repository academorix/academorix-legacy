// Academorix file contract:
// Purpose: the ONE signed/unsigned region gate of the self-host infra tools (ACA-3982 waves r6, r7, CTO 3 Dec): infra/selfhost/unsigned-regions.txt lists exactly eu-west-3 and me-south-1, one well-formed code per line (so bash `grep -xF` and node read the same set); the CDK app, bootstrap.sh, build-image.sh and the SSM secret sync read that file; the edge reader, service-kit and up.sh keep written-out lists that never admit a gate entry (the Worker's regionAllowed refuses each with and without INTERIM_EU); runway.yaml regions.data lists no gate entry and every accepted self-host region. Each tool's own refusal runs are in its own test (region, availability-zones, iam, build-stack, release-tags, staging-up, sync-to-selfhost-ssm, service-kit aws-runtime-credentials).
// Boundary: reads committed files only; no AWS call, no network.
// Runtime: node --test (type stripping), from infra/selfhost: `pnpm test`
// Governing contract: Linear ACA-3982; infra/selfhost/src/config.ts UNSIGNED_REGIONS
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  GCC_REGIONS as WORKER_GCC_REGIONS,
  INTERIM_REGIONS as WORKER_INTERIM_REGIONS,
  regionAllowed,
} from "../../edge-reader/src/index.ts";
import {
  GCC_REGIONS,
  INTERIM_REGIONS,
  isUnsignedRegion,
  parseRegion,
  parseUnsignedRegions,
  SELFHOST_REGIONS,
  UNSIGNED_REGIONS,
  UNSIGNED_REGIONS_FILE,
} from "../config.ts";

const ROOT = new URL("../../", import.meta.url);
const REPO = new URL("../../../../", import.meta.url);
const read = (path: string, base: URL = ROOT) => readFileSync(new URL(path, base), "utf8");

describe("the gate file", () => {
  it("lists exactly eu-west-3 and me-south-1", () => {
    assert.deepEqual([...UNSIGNED_REGIONS].sort(), ["eu-west-3", "me-south-1"]);
    for (const r of UNSIGNED_REGIONS) assert.ok(isUnsignedRegion(r), r);
    assert.ok(!isUnsignedRegion("me-central-1"));
    assert.ok(!isUnsignedRegion("eu-south-1"));
  });

  it("holds one bare region code per non-comment line (bash grep -xF reads the same set)", () => {
    const text = readFileSync(UNSIGNED_REGIONS_FILE, "utf8");
    assert.ok(!text.includes("\r"), "no CR");
    const lines = text.split("\n").filter((l) => l !== "" && !l.startsWith("#"));
    assert.deepEqual(lines, [...UNSIGNED_REGIONS]);
    for (const l of lines) assert.match(l, /^[a-z]+-[a-z]+-\d+$/);
  });

  it("parseUnsignedRegions skips comments and blank lines, tolerates CRLF, refuses a malformed line", () => {
    assert.deepEqual(parseUnsignedRegions("# c\n\neu-west-3\r\nme-south-1\n"), [
      "eu-west-3",
      "me-south-1",
    ]);
    assert.deepEqual(parseUnsignedRegions(""), []);
    for (const bad of ["me-south-1 ", " me-south-1", "me-south-1 # why", "ME-SOUTH-1", "x"])
      assert.throws(() => parseUnsignedRegions(`${bad}\n`), /is not one region code/, bad);
  });

  it("parseRegion refuses every gate entry before anything else, with and without interimEu", () => {
    for (const r of UNSIGNED_REGIONS)
      for (const interim of [false, true])
        assert.throws(
          () => parseRegion(r, interim),
          new RegExp(`${r} is refused: it needs a new owner signature`),
        );
  });
});

describe("no tool's allow list admits a gate entry", () => {
  it("config.ts SELFHOST_REGIONS / GCC_REGIONS / INTERIM_REGIONS", () => {
    for (const r of UNSIGNED_REGIONS)
      for (const list of [
        SELFHOST_REGIONS,
        GCC_REGIONS,
        INTERIM_REGIONS,
      ] as readonly (readonly string[])[])
        assert.ok(!list.includes(r), r);
  });

  it("the edge reader: the same lists as config.ts, and regionAllowed refuses every gate entry", () => {
    assert.deepEqual([...WORKER_GCC_REGIONS], [...GCC_REGIONS]);
    assert.deepEqual([...WORKER_INTERIM_REGIONS], [...INTERIM_REGIONS]);
    for (const r of UNSIGNED_REGIONS)
      for (const INTERIM_EU of [undefined, "true", "false"])
        assert.equal(regionAllowed({ REGION: r, INTERIM_EU }), false, `${r} ${INTERIM_EU}`);
    assert.equal(regionAllowed({ REGION: "me-central-1" }), true);
    assert.equal(regionAllowed({ REGION: "eu-south-1", INTERIM_EU: "true" }), true);
    assert.equal(regionAllowed({ REGION: "eu-south-1" }), false);
  });

  it("service-kit SELFHOST_REGIONS (written out, Encore-safe) names no gate entry", () => {
    const src = read("services/platform/service-kit/aws-runtime-credentials.ts", REPO);
    const list = /export const SELFHOST_REGIONS = \[([^\]]*)\]/.exec(src)?.[1] ?? "";
    const type = /export type SelfhostRegion = ([^;]*);/.exec(src)?.[1] ?? "";
    assert.ok(list.includes("me-central-1") && type.includes("me-central-1"));
    for (const r of UNSIGNED_REGIONS) {
      assert.ok(!list.includes(r), `service-kit SELFHOST_REGIONS names ${r}`);
      assert.ok(!type.includes(r), `service-kit SelfhostRegion names ${r}`);
    }
  });

  it("up.sh (staging host, may hold only part of the folder) refuses exactly the gate entries", () => {
    const up = read("up.sh");
    const line =
      /^ {2}((?:[a-z]+-[a-z]+-\d+:\* \| )*[a-z]+-[a-z]+-\d+:\*)\)\n {4}echo "up: SSM region \$region is refused: it needs a new owner signature/m.exec(
        up,
      )?.[1];
    assert.ok(line, "up.sh has the unsigned-region case");
    assert.deepEqual(
      line
        .split(" | ")
        .map((x) => x.replace(/:\*$/, ""))
        .sort(),
      [...UNSIGNED_REGIONS].sort(),
    );
    const accepts = /^ {2}me-central-1:\) ;;$/m.test(up);
    assert.ok(accepts, "up.sh accepts me-central-1");
    assert.ok(up.indexOf("eu-west-3:* | me-south-1:*") < up.indexOf("me-central-1:) ;;"));
  });

  it("every gate-reading script reads the one file before any AWS call", () => {
    for (const [path, needle, firstAws] of [
      [
        "bootstrap/bootstrap.sh",
        'grep -qxF -- "$REGION" "$UNSIGNED_GATE"',
        "aws sts get-caller-identity",
      ],
      [
        "build-image.sh",
        'grep -qxF -- "$SELFHOST_REGION" "$(dirname "$0")/unsigned-regions.txt"',
        "git --git-dir",
      ],
    ] as const) {
      const script = read(path);
      const at = script.indexOf(needle);
      assert.ok(at > 0, `${path} reads the gate`);
      assert.ok(at < script.indexOf(firstAws), `${path}: the gate comes first`);
    }
    const sync = read(
      "packages/academorix/cli/src/core/scripts/secrets/sync-to-selfhost-ssm.sh",
      REPO,
    );
    assert.match(
      sync,
      /^unsigned_gate="\$\(dirname "\$\{BASH_SOURCE\[0\]\}"\)\/\.\.\/\.\.\/\.\.\/\.\.\/\.\.\/\.\.\/\.\.\/infra\/selfhost\/unsigned-regions\.txt"$/m,
    );
    assert.ok(
      sync.indexOf('grep -qxF -- "${region_arg:-me-central-1}" "$unsigned_gate"') <
        sync.indexOf("aws_target=(--profile"),
    );
  });
});

describe("runway.yaml regions.data is the signature", () => {
  const runway = read("runway.yaml", REPO);
  const data = runway.slice(runway.indexOf("\n  data:\n"), runway.indexOf("\n  exceptions:\n"));
  const listed = (r: string) => new RegExp(`^ {6}- ${r}\\b`, "m").test(data);

  it("lists no gate entry", () => {
    assert.ok(data.length > 0);
    for (const r of UNSIGNED_REGIONS) assert.ok(!listed(r), `runway.yaml regions.data lists ${r}`);
  });

  it("lists every region a self-host stack may run in", () => {
    for (const r of SELFHOST_REGIONS) assert.ok(listed(r), `runway.yaml regions.data misses ${r}`);
  });
});
