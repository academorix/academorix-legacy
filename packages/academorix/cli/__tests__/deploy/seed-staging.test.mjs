#!/usr/bin/env node
/* ACA-2016: .github/workflows/seed-staging.yml seeds (or wipes, on request) staging only. Reads the
   workflow, checks it can only be started by a person, runs in the staging GitHub Environment on a hosted
   runner and holds no secret but SEED_KEY, then runs the guard step's own shell with each environment value.
   packages/academorix/cli/src/core/scripts/deploy/seed-env.sh gets the same names (and refuses every production name). */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "..");
const text = readFileSync(join(repo, ".github", "workflows", "seed-staging.yml"), "utf8");
const wf = parse(text);
const job = wf.jobs.seed;
const guard = job.steps.find((s) => s.id === "guard");
const bash = spawnSync("bash", ["-c", "command -v bash"], { encoding: "utf8" }).stdout.trim();

test("only a person starts it, in the staging Environment, on a hosted runner", () => {
  assert.deepEqual(Object.keys(wf.on), ["workflow_dispatch"]);
  assert.equal(job.environment, "staging");
  assert.equal(job["runs-on"], "ubuntu-latest");
  assert.deepEqual(wf.permissions, { contents: "read" });
  assert.equal(wf.concurrency["cancel-in-progress"], false);
  assert.equal(wf.on.workflow_dispatch.inputs.reset.default, false, "a wipe is never the default");
});

test("the environment is the staging Environment's variable, never an input", () => {
  assert.equal(job.env.STAGING_ENCORE_ENV, "${{ vars.STAGING_ENCORE_ENV }}");
  assert.ok(!("environment" in wf.on.workflow_dispatch.inputs), "no free-text environment name");
  assert.ok(!("env" in wf.on.workflow_dispatch.inputs), "no free-text environment name");
});

test("the only secrets it reads are SEED_KEY and the optional ACCEPTANCE_TESTERS", () => {
  const secrets = [...text.matchAll(/secrets\.([A-Za-z0-9_]+)/g)].map((m) => m[1]);
  assert.ok(secrets.length > 0);
  assert.deepEqual([...new Set(secrets)].sort(), ["ACCEPTANCE_TESTERS", "SEED_KEY"]);
});

test("testers is a choice input, none by default, and only the seed step sees the list (ACA-2016)", () => {
  const input = wf.on.workflow_dispatch.inputs.testers;
  assert.equal(input.type, "choice");
  assert.deepEqual(input.options, ["none", "add", "remove"]);
  assert.equal(input.default, "none");
  const stepsWithList = job.steps.filter((s) => s.env && "ACCEPTANCE_TESTERS" in s.env);
  assert.deepEqual(
    stepsWithList.map((s) => s.name),
    ["Seed the demo world"],
  );
  const shell = stepsWithList[0].run;
  assert.match(shell, /deploy seed-env "\$ENV_NAME" --testers "\$TESTERS"/);
  assert.doesNotMatch(
    shell,
    /ACCEPTANCE_TESTERS|echo[^\n]*TESTERS/,
    "the list is never named in the shell",
  );
});

test("no step, input or variable names a production environment (comments and the refusal aside)", () => {
  // Comments explain the rule in words; the guard's own refusal message says "never production".
  const code = text
    .split("\n")
    .filter((l) => !l.trim().startsWith("#") && !l.includes("never production"))
    .join("\n");
  assert.doesNotMatch(code, /\bprod(uction)?(-aws|-gcp)?\b/i);
});

/** Runs the guard step's shell; returns its exit status, output and what it wrote to GITHUB_OUTPUT. */
function run(env) {
  const dir = mkdtempSync(join(tmpdir(), "seed-staging-"));
  const out = join(dir, "output");
  writeFileSync(out, "");
  try {
    const r = spawnSync(bash, ["-e", "-c", guard.run], {
      encoding: "utf8",
      env: { PATH: process.env.PATH, GITHUB_OUTPUT: out, ...env },
    });
    return { ...r, written: readFileSync(out, "utf8") };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("the guard accepts exactly staging-aws (no default, CTO 24 Nov; staging-gcp retired, ACA-3073)", () => {
  const url = { SEED_API_URL: "https://api.staging.example.test" };
  for (const name of ["staging-aws"]) {
    const r = run({ ...url, STAGING_ENCORE_ENV: name, RESET: "false" });
    assert.equal(r.status, 0, `${name} must pass: ${r.stdout}${r.stderr}`);
    assert.equal(r.written.trim(), `name=${name}`);
  }
});

test("the guard refuses plain staging, an unset variable, production and look-alikes", () => {
  for (const value of [
    undefined,
    "",
    "staging",
    "prod",
    "production-aws",
    "production",
    "production-gcp",
    "staging-gcp",
    "dev",
    "staging-gcp-2",
    "staging-eu",
    "staging-prod",
    "Staging-GCP",
    " staging-gcp",
    "staging-gcp ",
    "pr42",
  ]) {
    const r = run({
      ...(value === undefined ? {} : { STAGING_ENCORE_ENV: value }),
      SEED_API_URL: "https://x.example.test",
      RESET: "false",
    });
    assert.equal(r.status, 1, `value ${JSON.stringify(value)} must refuse`);
    assert.match(r.stdout, /::error::STAGING_ENCORE_ENV=.*never production/);
    assert.equal(r.written, "", "nothing is handed to the next step");
  }
});

test("a reset needs the environment's name typed, and a wipe is never implied", () => {
  const base = { STAGING_ENCORE_ENV: "staging-aws", SEED_API_URL: "https://x.example.test" };
  for (const confirm of ["", "staging", "staging-gcp", "STAGING-AWS", "staging-aws "]) {
    const r = run({ ...base, RESET: "true", CONFIRM: confirm });
    assert.equal(r.status, 1, `confirm ${JSON.stringify(confirm)} must refuse`);
    assert.match(r.stdout, /reset needs confirm to equal the environment name \(staging-aws\)/);
  }
  const ok = run({ ...base, RESET: "true", CONFIRM: "staging-aws" });
  assert.equal(ok.status, 0, ok.stdout);
  // A plain seed ignores a stray confirm text.
  assert.equal(run({ ...base, RESET: "false", CONFIRM: "whatever" }).status, 0);
});

test("testers and reset are separate runs (the guard refuses both together)", () => {
  const base = {
    STAGING_ENCORE_ENV: "staging-aws",
    SEED_API_URL: "https://x.example.test",
    CONFIRM: "staging-aws",
  };
  const both = run({ ...base, RESET: "true", TESTERS: "add" });
  assert.equal(both.status, 1);
  assert.match(both.stdout, /testers and reset are separate runs/);
  assert.equal(run({ ...base, RESET: "false", TESTERS: "add" }).status, 0);
  assert.equal(run({ ...base, RESET: "false", TESTERS: "remove" }).status, 0);
  assert.equal(run({ ...base, RESET: "false", TESTERS: "none" }).status, 0);
  assert.equal(run({ ...base, RESET: "true", TESTERS: "none" }).status, 0);
});

test("staging-aws needs no address from the Environment (it has a fixed one); no step names staging-gcp (ACA-3073)", () => {
  assert.equal(run({ STAGING_ENCORE_ENV: "staging-aws", RESET: "false" }).status, 0);
  assert.doesNotMatch(guard.run, /staging-gcp/);
});

test("the seed step never puts the key on a command line or echoes it", () => {
  const step = job.steps.find((s) => s.name === "Seed the demo world");
  assert.equal(step.env.SEED_KEY, "${{ secrets.SEED_KEY }}");
  // Naming the variable in an error message is fine; its value never reaches echo, printf or xtrace.
  assert.doesNotMatch(step.run, /(echo|printf)[^\n]*\$\{?SEED_KEY\b|set -x|--seed-key|X-Seed-Key/);
});

test("seed-env.sh knows staging-aws, refuses plain staging, the retired staging-gcp and every production name", () => {
  const script = join(
    repo,
    "packages",
    "academorix",
    "cli",
    "src",
    "core",
    "scripts",
    "deploy",
    "seed-env.sh",
  );
  for (const name of ["prod", "production-aws", "production", "production-gcp"]) {
    const r = spawnSync(bash, [script, name], {
      encoding: "utf8",
      env: { PATH: process.env.PATH },
    });
    assert.equal(r.status, 1, `${name} must be refused`);
    assert.match(r.stderr, /production is never seeded or wiped/);
  }
  const plain = spawnSync(bash, [script, "staging"], {
    encoding: "utf8",
    env: { PATH: process.env.PATH },
  });
  assert.equal(plain.status, 1);
  assert.match(plain.stderr, /plain staging is not seeded any more/);
  // staging-gcp is retired (owner, 1 Dec: no GCP rolls; ACA-3073): refused before any network call.
  const gcp = spawnSync(bash, [script, "staging-gcp"], {
    encoding: "utf8",
    env: { PATH: process.env.PATH, SEED_API_URL: "http://127.0.0.1:9" },
  });
  assert.equal(gcp.status, 1);
  assert.match(gcp.stderr, /staging-gcp is retired/);
  // A reset with no terminal and no typed confirmation does nothing.
  const reset = spawnSync(bash, [script, "staging-aws", "--reset"], {
    encoding: "utf8",
    env: { PATH: process.env.PATH, SEED_KEY: "x" },
    input: "",
  });
  assert.equal(reset.status, 1);
  assert.match(reset.stderr, /no terminal and SEED_RESET_CONFIRM is not set; nothing done/);
});

test("seed-env.sh --testers: nothing to do without the list, a bad list is named not echoed, never with reset", () => {
  const script = join(
    repo,
    "packages",
    "academorix",
    "cli",
    "src",
    "core",
    "scripts",
    "deploy",
    "seed-env.sh",
  );
  const env = { PATH: process.env.PATH, SEED_KEY: "x", SEED_API_URL: "http://127.0.0.1:9" };
  const none = spawnSync(bash, [script, "staging-aws", "--testers", "add"], {
    encoding: "utf8",
    env,
  });
  assert.equal(none.status, 0);
  assert.match(none.stdout, /ACCEPTANCE_TESTERS is not set/);
  const SECRET = "very.secret.person@tester.example";
  const bad = spawnSync(bash, [script, "staging-aws", "--testers", "add"], {
    encoding: "utf8",
    env: { ...env, ACCEPTANCE_TESTERS: `{"admin":"${SECRET}"` }, // not valid JSON
  });
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /not a valid JSON object/);
  assert.ok(
    !bad.stdout.includes(SECRET) && !bad.stderr.includes(SECRET),
    "the address is never echoed",
  );
  const mixed = spawnSync(bash, [script, "staging-aws", "--reset", "--testers", "add"], {
    encoding: "utf8",
    env,
  });
  assert.equal(mixed.status, 2);
  const wrong = spawnSync(bash, [script, "staging-aws", "--testers", "everyone"], {
    encoding: "utf8",
    env,
  });
  assert.equal(wrong.status, 2);
  // Production names stay refused with the testers flag too.
  for (const name of [
    "prod",
    "production-aws",
    "production",
    "production-gcp",
    "staging",
    "staging-gcp",
  ]) {
    const r = spawnSync(bash, [script, name, "--testers", "add"], { encoding: "utf8", env });
    assert.equal(r.status, 1, `${name} must be refused`);
  }
});
