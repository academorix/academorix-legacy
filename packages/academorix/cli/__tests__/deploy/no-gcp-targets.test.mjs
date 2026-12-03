#!/usr/bin/env node
/* ACA-3083 (AWS cutover B7; owner 1 Dec 2026: no GCP rolls): no deploy, seed or runway path names a Google Cloud
   environment as a target. A grep guard over the box deploy tools, the deploy and seed scripts, the seed command,
   the secrets manifest, the server's seed / test-environment policy and the runway files. A GCP environment name
   may appear only where the text retires or refuses it (the words retired, refused, never or no longer within two
   lines before or four lines after). Historical docs and ADRs are not read: they record what was true then. */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "..");
const cli = "packages/academorix/cli";

/** A Google Cloud environment or account alias of the retired Academorix setup. */
const GCP_NAME = /\b(?:staging|production|prod)-gcp\b|\bgcp-(?:prod|staging)\b/;
/** Words that make a mention a refusal or a retirement, not a target. */
const REFUSAL = /retired|refus|never|no longer/i;

/**
 * Mentions a gate-file patch still has to fix (gate files are changed only with the owner's yes; the lane writes a
 * patch instead). Each entry is `<file>` + the exact text; remove it once
 * /work/state/idris-box/reports/b2-3083/G1-gate-files.patch has landed.
 */
const PENDING_GATE_PATCH = [
  [
    "infra/gcp-app/runway.yaml",
    "The backend runs as the Encore env production-gcp in academorix-prod (services/runway.yaml).",
  ],
];

/** Every file under `dir` (relative to the repository), tests and fixtures left out. */
function filesUnder(dir) {
  const out = [];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      if (name === "node_modules" || name === "__tests__" || name === "fixtures") continue;
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (!/\.test\.[cm]?[jt]s$/.test(name)) out.push(relative(repo, p));
    }
  };
  walk(join(repo, dir));
  return out;
}

function runwayFiles() {
  const r = spawnSync("git", ["ls-files", "--", "*runway.yaml"], { cwd: repo, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.split("\n").filter(Boolean);
}

/** The files the guard reads: deploy, seed and runway paths. */
function guarded() {
  return [
    ...filesUnder(`${cli}/src/core/scripts/box`),
    ...filesUnder(`${cli}/src/core/scripts/deploy`),
    ...filesUnder(`${cli}/src/core/db`),
    `${cli}/src/core/commands/db/seed.command.mjs`,
    `${cli}/src/config/secrets/manifest.yaml`,
    ...filesUnder("services/platform/service-kit/seed"),
    "services/platform/service-kit/test-env-only.ts",
    "services/platform/service-kit/env-config.ts",
    "services/platform/files/src/modules/files/actions/scan.action.ts",
    ...runwayFiles(),
  ];
}

/** Every line of `file` that names a GCP environment without retiring or refusing it. */
function targets(file) {
  const lines = readFileSync(join(repo, file), "utf8").split("\n");
  const found = [];
  lines.forEach((line, i) => {
    if (!GCP_NAME.test(line)) return;
    if (PENDING_GATE_PATCH.some(([f, text]) => f === file && line.includes(text))) return;
    const around = lines.slice(Math.max(0, i - 2), i + 5).join("\n");
    if (!REFUSAL.test(around)) found.push(`${file}:${i + 1}: ${line.trim()}`);
  });
  return found;
}

test("the guard reads the deploy tools, the seed paths, the secrets manifest and every runway file", () => {
  const files = guarded();
  for (const f of [
    `${cli}/src/core/scripts/box/academorix-deploy`,
    `${cli}/src/core/scripts/box/academorix-deploy-frontends`,
    `${cli}/src/core/scripts/box/academorix-mobile-build`,
    `${cli}/src/core/scripts/box/deploy-guard-env`,
    `${cli}/src/core/scripts/deploy/seed-env.sh`,
    `${cli}/src/core/db/functions/seed-plan.function.mjs`,
    "services/platform/service-kit/seed/policy.ts",
    "runway.yaml",
    "services/runway.yaml",
  ])
    assert.ok(files.includes(f), `${f} is guarded`);
  for (const f of files) assert.ok(existsSync(join(repo, f)), `${f} exists`);
});

test("no deploy, seed or runway path names a GCP environment as a target (owner 1 Dec: no GCP rolls)", () => {
  assert.deepEqual(guarded().flatMap(targets), []);
});

test("the guard catches a GCP target and lets a refusal through", () => {
  assert.ok(GCP_NAME.test("ENCORE_ENV=staging-gcp"));
  assert.ok(GCP_NAME.test("    account: gcp-prod"));
  assert.ok(!GCP_NAME.test("staging-aws production-aws figentra-ops infra-gcp.yml"));
  assert.ok(REFUSAL.test("staging-gcp is retired (owner, 1 Dec: no GCP rolls)"));
  assert.ok(!REFUSAL.test("APP=academorix-xt52; ENCORE_ENV=staging-gcp"));
});

test("the box deploy tool targets staging-aws and production-aws only, and checks the UAE region", () => {
  const tool = readFileSync(join(repo, cli, "src/core/scripts/box/academorix-deploy"), "utf8");
  assert.match(tool, /^APP=academorix-xt52; ENCORE_ENV=staging-aws;/m);
  assert.match(tool, /PROD=1; ENCORE_ENV=production-aws;;/);
  assert.match(tool, /\(staging\|production\)-aws\$/);
  assert.match(tool, /\[ "\$reg" = me-central-1 \]/);
  assert.doesNotMatch(tool, /scan-gcp/);
});

test("the Google Cloud scan provider is gone with Google Cloud", () => {
  assert.equal(
    existsSync(
      join(repo, "services/platform/files/src/modules/files/services/scan-gcp.service.ts"),
    ),
    false,
  );
});
