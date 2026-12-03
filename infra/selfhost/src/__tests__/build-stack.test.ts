// Academorix file contract:
// Purpose: an image for the wrong self-hosted stack cannot be built (ACA-3982 wave r5 (l), CTO 3 Dec): build-image.sh needs `--stack production|staging` (no default) and refuses a production build unless gen-infra-config.mjs targets exactly production-selfhost, and a staging build unless exactly staging-selfhost, before anything runs and again on the name the generator wrote. ACA-3982 wave r6: SELFHOST_REGION has no default: a production build (and --ecr-tags, release-tags.test.ts) refuses without it, a staging build may leave it unset, eu-west-3 is refused with or without INTERIM_EU, and an ECR_REPO naming another region is refused.
// Boundary: runs the real build-image.sh with GIT_DIR_HUB pointing at a folder that does not exist, so a build the stack check lets through stops at the next step (the sha is not in that hub) before any archive, install, docker or encore; nothing is created or removed, except the gate test's own temp folder (a copy of the script with a test gate file, removed after).
// Runtime: node --test (type stripping), from infra/selfhost: `pnpm test`
// Governing contract: Linear ACA-3982; infra/selfhost/RUNBOOK-PROD.md §4 step 1, RUNBOOK.md "Deploy a new sha"
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { UNSIGNED_REGIONS } from "../config.ts";

const ROOT = new URL("../../", import.meta.url);
const SCRIPT = fileURLToPath(new URL("build-image.sh", ROOT));
const SHA = "0123456789abcdef0123456789abcdef01234567";
/** A hub that does not exist: the first step after the stack check (`git cat-file`) stops there. */
const NO_HUB = join(tmpdir(), `academorix-no-hub-${process.pid}-does-not-exist`);

interface InfraConfigGen {
  parseArgs: (argv: string[]) => { envName: string };
}
const gen = (await import(
  new URL("../../gen-infra-config.mjs", import.meta.url).href
)) as InfraConfigGen;

/** The region the stack tests build for (required for production since ACA-3982 wave r6). */
const REGION_ENV: Record<string, string> = { SELFHOST_REGION: "me-central-1" };

/**
 * Runs build-image.sh for SHA with the given arguments after the sha.
 *
 * @param args - `--stack …` and the generator options.
 * @param env - extra environment (default: a production region, {@link REGION_ENV}).
 * @returns the exit status and both streams.
 */
function build(args: string[], env: Record<string, string> = REGION_ENV) {
  const r = spawnSync("bash", [SCRIPT, SHA, ...args], {
    encoding: "utf8",
    env: { PATH: process.env.PATH ?? "/usr/bin:/bin", GIT_DIR_HUB: NO_HUB, ...env },
  });
  return { status: r.status, out: r.stdout, err: r.stderr };
}

/** The stack check let the build through: it went on to the hub, which holds no such sha. */
function assertPassed(r: ReturnType<typeof build>, stack: string, envName: string) {
  assert.match(
    r.out,
    new RegExp(`^build-image: ${stack} build, environment name ${envName}$`, "m"),
  );
  assert.match(r.err, /is not in /, r.err);
  assert.doesNotMatch(r.err, /REFUSED/);
}

/** The stack check refused: nothing after it ran (no hub lookup, no run folder). */
function assertRefused(r: ReturnType<typeof build>, why: RegExp) {
  assert.equal(r.status, 2, r.err);
  assert.match(r.err, /^build-image: REFUSED: /m);
  assert.match(r.err, why);
  assert.equal(r.out, "");
  assert.doesNotMatch(r.err, /is not in /);
}

describe("build-image.sh: the good builds", () => {
  it("--stack production with --env-name production-selfhost", () => {
    assertPassed(
      build(["--stack", "production", "--env-name", "production-selfhost"]),
      "production",
      "production-selfhost",
    );
  });

  it("--stack staging, the generator's default name", () => {
    assertPassed(build(["--stack", "staging"]), "staging", "staging-selfhost");
  });

  it("--stack staging with --env-name staging-selfhost and other generator options", () => {
    assertPassed(
      build([
        "--stack",
        "staging",
        "--write-docs",
        "--env-name",
        "staging-selfhost",
        "--profile",
        "compose",
      ]),
      "staging",
      "staging-selfhost",
    );
  });

  it("reads --env-name as the generator does: the last one wins", () => {
    assertPassed(
      build([
        "--stack",
        "production",
        "--env-name",
        "staging-selfhost",
        "--env-name",
        "production-selfhost",
      ]),
      "production",
      "production-selfhost",
    );
  });
});

describe("build-image.sh: a wrong-stack image is refused", () => {
  it("a production build without --env-name (the generator would make staging-selfhost)", () => {
    assertRefused(
      build(["--stack", "production"]),
      /a production build targets exactly production-selfhost, but gen-infra-config\.mjs would target 'staging-selfhost'/,
    );
  });

  it("a production build with --env-name staging-selfhost", () => {
    assertRefused(
      build(["--stack", "production", "--env-name", "staging-selfhost"]),
      /a production build targets exactly production-selfhost/,
    );
  });

  it("a staging build with --env-name production-selfhost", () => {
    assertRefused(
      build(["--stack", "staging", "--env-name", "production-selfhost"]),
      /a staging build targets exactly staging-selfhost, but gen-infra-config\.mjs would target 'production-selfhost'/,
    );
  });

  it("a build whose last --env-name is the other stack's", () => {
    assertRefused(
      build([
        "--stack",
        "staging",
        "--env-name",
        "staging-selfhost",
        "--env-name",
        "production-selfhost",
      ]),
      /a staging build targets exactly staging-selfhost/,
    );
  });

  it("an inexact or missing name for either stack", () => {
    for (const [stack, name] of [
      ["production", "Production-Selfhost"],
      ["production", "production-selfhost "],
      ["production", "production"],
      ["staging", "staging-self-host"],
      ["staging", ""],
    ] as [string, string][])
      assertRefused(build(["--stack", stack, "--env-name", name]), /targets exactly/);
    assertRefused(build(["--stack", "production", "--env-name"]), /would target ''/);
  });

  it("no stack: there is no default", () => {
    assertRefused(build([]), /name the stack/);
    assertRefused(build(["--env-name", "production-selfhost"]), /name the stack/);
  });

  it("a stack that is not exactly production or staging", () => {
    for (const stack of [
      "",
      "prod",
      "Production",
      "production-selfhost",
      "staging-selfhost",
      "dev",
    ])
      assertRefused(build(["--stack", stack]), /--stack is exactly production or staging/);
  });
});

describe("build-image.sh: the region (ACA-3982 wave r6, no default)", () => {
  const PROD = ["--stack", "production", "--env-name", "production-selfhost"];
  const STAGING = ["--stack", "staging"];

  it("a production build without SELFHOST_REGION (unset or empty) is refused before anything runs", () => {
    for (const env of [{}, { SELFHOST_REGION: "" }] as Record<string, string>[])
      assertRefused(
        build(PROD, env),
        /SELFHOST_REGION is required for --stack production, there is no default region/,
      );
  });

  it("a production build names its region: each accepted one passes the check", () => {
    for (const env of [
      { SELFHOST_REGION: "me-central-1" },
      { SELFHOST_REGION: "eu-south-1", INTERIM_EU: "1" },
    ] as Record<string, string>[]) {
      const r = build(PROD, env);
      assertPassed(r, "production", "production-selfhost");
    }
  });

  it("a staging build may leave it unset (staging pushes nothing)", () => {
    assertPassed(build(STAGING, {}), "staging", "staging-selfhost");
  });

  it("every unsigned-region gate entry (eu-west-3, me-south-1) is refused for every stack, with or without INTERIM_EU", () => {
    for (const region of UNSIGNED_REGIONS)
      for (const args of [PROD, STAGING])
        for (const env of [
          { SELFHOST_REGION: region },
          { SELFHOST_REGION: region, INTERIM_EU: "1" },
          { SELFHOST_REGION: region, ECR_REPO: `000000000000.dkr.ecr.${region}.amazonaws.com/x` },
        ] as Record<string, string>[])
          assertRefused(
            build(args, env),
            new RegExp(`'${region}' needs a new owner signature before any use`),
          );
    assert.deepEqual([...UNSIGNED_REGIONS].sort(), ["eu-west-3", "me-south-1"]);
  });

  it("reads the ONE gate file: a region added to a copy of it is refused there (ACA-3982 wave r7)", () => {
    const dir = mkdtempSync(join(tmpdir(), "selfhost-gate-"));
    try {
      copyFileSync(SCRIPT, join(dir, "build-image.sh"));
      writeFileSync(join(dir, "unsigned-regions.txt"), "# test gate\nme-central-1\n");
      const copy = (env: Record<string, string>) =>
        spawnSync("bash", [join(dir, "build-image.sh"), SHA, ...PROD], {
          encoding: "utf8",
          env: { PATH: process.env.PATH ?? "/usr/bin:/bin", GIT_DIR_HUB: NO_HUB, ...env },
        });
      const gated = copy({ SELFHOST_REGION: "me-central-1" });
      assert.equal(gated.status, 2, gated.stderr);
      assert.match(gated.stderr, /'me-central-1' needs a new owner signature/);
      // A missing gate refuses every set region (fail closed).
      rmSync(join(dir, "unsigned-regions.txt"));
      const missing = copy({ SELFHOST_REGION: "eu-south-1", INTERIM_EU: "1" });
      assert.equal(missing.status, 2, missing.stderr);
      assert.match(missing.stderr, /unsigned-region gate .* could not be read; it fails closed/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("an ECR_REPO in another region than SELFHOST_REGION is refused", () => {
    const repo = (r: string) =>
      `000000000000.dkr.ecr.${r}.amazonaws.com/academorix/backend-selfhost`;
    assertRefused(
      build(PROD, {
        SELFHOST_REGION: "eu-south-1",
        INTERIM_EU: "1",
        ECR_REPO: repo("me-central-1"),
      }),
      /ECR_REPO names another region than SELFHOST_REGION/,
    );
    assertRefused(
      build(STAGING, { ECR_REPO: repo("me-central-1") }),
      /ECR_REPO names a region, so SELFHOST_REGION is required with it/,
    );
    assertPassed(
      build(PROD, { SELFHOST_REGION: "me-central-1", ECR_REPO: repo("me-central-1") }),
      "production",
      "production-selfhost",
    );
  });

  it("the script has no default region", () => {
    const script = readFileSync(SCRIPT, "utf8");
    assert.match(script, /^SELFHOST_REGION="\$\{SELFHOST_REGION:-\}"$/m);
    assert.doesNotMatch(script, /SELFHOST_REGION:-[a-z]/);
  });
});

describe("build-image.sh: the check is the generator's own rule", () => {
  it("assumes the generator's real default name", () => {
    assert.equal(gen.parseArgs([]).envName, "staging-selfhost");
    assert.match(readFileSync(SCRIPT, "utf8"), /^GEN_ENV_NAME="staging-selfhost"$/m);
  });

  it("checks the name the generator wrote again, before either image is built", () => {
    const script = readFileSync(SCRIPT, "utf8");
    const recheck = script.indexOf('[ "$ENV_NAME" = "$WANT_ENV_NAME" ] ||');
    assert.ok(recheck > script.indexOf('ENV_NAME="$(cat "$OUT/env-name")"'));
    assert.ok(recheck < script.indexOf("docker build -q -f"));
    assert.ok(recheck < script.indexOf("&& encore build docker --config"));
    const precheck = script.indexOf('[ "$GEN_ENV_NAME" = "$WANT_ENV_NAME" ] ||');
    assert.ok(precheck > 0 && precheck < script.indexOf('git --git-dir="$HUB" cat-file'));
  });
});
