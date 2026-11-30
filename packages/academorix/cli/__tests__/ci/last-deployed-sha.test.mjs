#!/usr/bin/env node
/* Tests for packages/academorix/cli/src/core/scripts/ci/last-deployed-sha.script.mjs (node:test; a fake gh runner, and one real run of the CLI with a fake gh on PATH). */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { findBase, main, pickBase } from "../../src/core/scripts/ci/last-deployed-sha.script.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const script = join(here, "../../src/core/scripts/ci/last-deployed-sha.script.mjs");

const sha = (n) => String(n).padStart(40, "0");
const FALLBACK = sha(999);
const HEAD = sha(100);

const job = (name, conclusion) => ({ name, conclusion });
const ok = (id) => ({ id, head_sha: sha(id), conclusion: "success" });
const okJobs = [job("runway plan", "success"), job("deploy staging (console)", "success")];

const always = () => true;
const never = () => false;

// ---------------------------------------------------------------------------------------------
// pickBase (pure)

test("the newest run counts when its deploy jobs all succeeded and it is behind the head", () => {
  const r = pickBase({
    runs: [ok(3), ok(2)],
    jobsByRun: { 3: okJobs, 2: okJobs },
    isAncestor: always,
    fallback: FALLBACK,
  });
  assert.deepEqual(r, { base: sha(3), source: "last-deployed" });
});

test("a newest run that failed is skipped: the older success is chosen", () => {
  const r = pickBase({
    runs: [{ id: 3, head_sha: sha(3), conclusion: "failure" }, ok(2)],
    jobsByRun: {
      3: [job("deploy staging (console)", "failure")],
      2: okJobs,
    },
    isAncestor: always,
    fallback: FALLBACK,
  });
  assert.deepEqual(r, { base: sha(2), source: "last-deployed" });
});

test("a run whose deploy job failed counts for nothing even if the run conclusion is missing", () => {
  const r = pickBase({
    runs: [{ id: 3, head_sha: sha(3) }, ok(2)],
    jobsByRun: { 3: [job("deploy staging (web)", "failure")], 2: okJobs },
    isAncestor: always,
    fallback: FALLBACK,
  });
  assert.equal(r.base, sha(2));
});

test("a replaced or cancelled run is skipped", () => {
  const r = pickBase({
    runs: [
      { id: 4, head_sha: sha(4), conclusion: "cancelled" },
      { id: 3, head_sha: sha(3), conclusion: "success" },
      ok(2),
    ],
    jobsByRun: {
      // run 4 was cancelled: even a finished-looking deploy job must not count
      4: [job("deploy staging (console)", "success")],
      // run 3 was replaced while pending: its deploy job never ran
      3: [job("deploy staging (console)", "cancelled")],
      2: okJobs,
    },
    isAncestor: always,
    fallback: FALLBACK,
  });
  assert.deepEqual(r, { base: sha(2), source: "last-deployed" });
});

test("a run whose deploy jobs were all skipped (a no-op push) is skipped", () => {
  const r = pickBase({
    runs: [ok(3), ok(2)],
    jobsByRun: {
      3: [job("deploy staging (console)", "skipped"), job("deploy staging (web)", "skipped")],
      2: okJobs,
    },
    isAncestor: always,
    fallback: FALLBACK,
  });
  assert.equal(r.base, sha(2));
});

test("one deploy job that did not succeed spoils the run, even if the others did", () => {
  const r = pickBase({
    runs: [ok(3), ok(2)],
    jobsByRun: {
      3: [job("deploy staging (console)", "success"), job("deploy staging (web)", "skipped")],
      2: okJobs,
    },
    isAncestor: always,
    fallback: FALLBACK,
  });
  assert.equal(r.base, sha(2));
});

test("a run with no job named with the prefix does not count (the plan alone is not a deploy)", () => {
  const r = pickBase({
    runs: [ok(3)],
    jobsByRun: { 3: [job("runway plan", "success"), job("encore tests", "success")] },
    isAncestor: always,
    fallback: FALLBACK,
  });
  assert.deepEqual(r, { base: FALLBACK, source: "fallback" });
});

test("the prefix is configurable and matched at the start of the name only", () => {
  const jobs = [job("redeploy x", "success"), job("ship eu", "success")];
  const base = { runs: [ok(3)], jobsByRun: { 3: jobs }, isAncestor: always, fallback: FALLBACK };
  assert.equal(pickBase(base).source, "fallback");
  assert.equal(pickBase({ ...base, jobPrefix: "ship " }).base, sha(3));
});

test("a counting run that is not an ancestor of the head gives the fallback, and no older run is tried", () => {
  const seen = [];
  const r = pickBase({
    runs: [ok(3), ok(2)],
    jobsByRun: { 3: okJobs, 2: okJobs },
    isAncestor: (s) => {
      seen.push(s);
      return false;
    },
    fallback: FALLBACK,
  });
  assert.deepEqual(r, { base: FALLBACK, source: "fallback" });
  assert.deepEqual(seen, [sha(3)]);
});

test("no runs, or only runs that do not count, give the fallback", () => {
  assert.deepEqual(pickBase({ runs: [], jobsByRun: {}, isAncestor: always, fallback: FALLBACK }), {
    base: FALLBACK,
    source: "fallback",
  });
  assert.deepEqual(
    pickBase({
      runs: [{ id: 3, head_sha: sha(3), conclusion: "failure" }],
      jobsByRun: { 3: [job("deploy staging (console)", "failure")] },
      isAncestor: always,
      fallback: FALLBACK,
    }),
    { base: FALLBACK, source: "fallback" },
  );
});

test("a run whose head_sha is not a full SHA is ignored (nothing odd reaches git)", () => {
  const r = pickBase({
    runs: [{ id: 3, head_sha: "--upload-pack=x", conclusion: "success" }, ok(2)],
    jobsByRun: { 3: okJobs, 2: okJobs },
    isAncestor: always,
    fallback: FALLBACK,
  });
  assert.equal(r.base, sha(2));
});

test("jobsByRun may be a Map or a function", () => {
  const args = { runs: [ok(3)], isAncestor: always, fallback: FALLBACK };
  assert.equal(pickBase({ ...args, jobsByRun: new Map([[3, okJobs]]) }).base, sha(3));
  assert.equal(pickBase({ ...args, jobsByRun: () => okJobs }).base, sha(3));
});

// ---------------------------------------------------------------------------------------------
// findBase and main, with a fake gh

const REPO = "o/r";

/** A fake gh: answers the two endpoints from fixtures, records the calls. */
const fakeGh = ({ runs, jobs = {}, runsStatus = 0, jobsStatus = 0, runsBody }) => {
  const calls = [];
  const runner = (args) => {
    calls.push(args);
    const url = args[1];
    if (args[0] !== "api") return { status: 1, stdout: "" };
    if (/\/runs\?/.test(url))
      return {
        status: runsStatus,
        stdout: runsBody ?? JSON.stringify({ workflow_runs: runs }),
      };
    const m = /\/runs\/(\d+)\/jobs\?/.exec(url);
    if (m) return { status: jobsStatus, stdout: JSON.stringify({ jobs: jobs[m[1]] ?? [] }) };
    return { status: 1, stdout: "" };
  };
  return { runner, calls };
};

const find = (gh, over = {}) =>
  findBase({
    workflow: "frontends.yml",
    ref: "main",
    head: HEAD,
    fallback: FALLBACK,
    repo: REPO,
    runner: gh.runner,
    isAncestor: always,
    ...over,
  });

test("findBase asks the runs API for completed push runs of the workflow on the branch, then the jobs", () => {
  const gh = fakeGh({ runs: [ok(3)], jobs: { 3: okJobs } });
  const r = find(gh, { ref: "integrate/launch", limit: 12 });
  assert.equal(r.base, sha(3));
  assert.equal(r.source, "last-deployed");
  assert.deepEqual(gh.calls[0], [
    "api",
    "repos/o/r/actions/workflows/frontends.yml/runs?branch=integrate%2Flaunch&event=push&status=completed&per_page=12",
  ]);
  assert.deepEqual(gh.calls[1], ["api", "repos/o/r/actions/runs/3/jobs?per_page=100"]);
});

test("findBase reads the jobs of a run only when it has to (newest first, stops at the first that counts)", () => {
  const gh = fakeGh({ runs: [ok(3), ok(2), ok(1)], jobs: { 3: okJobs, 2: okJobs, 1: okJobs } });
  find(gh);
  assert.equal(gh.calls.length, 2);
});

test("findBase: newest failed, older success chosen", () => {
  const gh = fakeGh({
    runs: [{ id: 3, head_sha: sha(3), conclusion: "failure" }, ok(2)],
    jobs: { 3: [job("deploy staging (web)", "failure")], 2: okJobs },
  });
  assert.equal(find(gh).base, sha(2));
});

test("findBase: an API error on the runs list gives the fallback", () => {
  const r = find(fakeGh({ runs: [], runsStatus: 1 }));
  assert.equal(r.base, FALLBACK);
  assert.equal(r.source, "fallback");
});

test("findBase: an API error on a run's jobs gives the fallback (never a guess)", () => {
  const r = find(fakeGh({ runs: [ok(3), ok(2)], jobs: { 3: okJobs, 2: okJobs }, jobsStatus: 1 }));
  assert.equal(r.base, FALLBACK);
  assert.equal(r.source, "fallback");
});

test("findBase: a body that is not JSON, a missing workflow_runs, or an empty list give the fallback", () => {
  assert.equal(find(fakeGh({ runs: [], runsBody: "<html>" })).source, "fallback");
  assert.equal(find(fakeGh({ runs: [], runsBody: "{}" })).source, "fallback");
  assert.equal(find(fakeGh({ runs: [] })).source, "fallback");
});

test("findBase: a runner that throws gives the fallback", () => {
  const r = find({
    runner: () => {
      throw new Error("spawn gh ENOENT");
    },
  });
  assert.equal(r.base, FALLBACK);
  assert.equal(r.source, "fallback");
});

test("findBase: no repository in the environment gives the fallback without calling gh", () => {
  const gh = fakeGh({ runs: [ok(3)], jobs: { 3: okJobs } });
  const r = find(gh, { repo: undefined });
  assert.equal(r.source, "fallback");
  assert.equal(gh.calls.length, 0);
});

test("findBase: a counting run that is not an ancestor gives the fallback", () => {
  const gh = fakeGh({ runs: [ok(3)], jobs: { 3: okJobs } });
  const r = find(gh, { isAncestor: never });
  assert.deepEqual([r.base, r.source], [FALLBACK, "fallback"]);
});

test("findBase never carries an API body or a token in its note", () => {
  const body = "ghp_SECRETSECRETSECRET not json";
  const r = find(fakeGh({ runs: [], runsBody: body }));
  assert.ok(!r.note.includes("ghp_"));
});

// main: stdout, outputs, usage

const capture = () => {
  const o = { out: "", err: "", outputs: null };
  return {
    o,
    io: {
      out: (s) => (o.out += s),
      err: (s) => (o.err += s),
      writeOutputs: (x) => (o.outputs = x),
      env: { GITHUB_REPOSITORY: REPO },
    },
  };
};
const args = [
  "--workflow",
  "frontends.yml",
  "--ref",
  "main",
  "--head",
  HEAD,
  "--fallback",
  FALLBACK,
];

test("main prints only the sha on stdout and writes base and source", () => {
  const gh = fakeGh({ runs: [ok(3)], jobs: { 3: okJobs } });
  const { o, io } = capture();
  const code = main([...args, "--github-output"], { ...io, runner: gh.runner, isAncestor: always });
  assert.equal(code, 0);
  assert.equal(o.out, `${sha(3)}\n`);
  assert.deepEqual(o.outputs, { base: sha(3), source: "last-deployed" });
  assert.match(o.err, /last-deployed/);
});

test("main on an API error prints the fallback only, exits 0, outputs source fallback", () => {
  const gh = fakeGh({ runs: [], runsStatus: 1 });
  const { o, io } = capture();
  const code = main([...args, "--github-output"], { ...io, runner: gh.runner, isAncestor: always });
  assert.equal(code, 0);
  assert.equal(o.out, `${FALLBACK}\n`);
  assert.deepEqual(o.outputs, { base: FALLBACK, source: "fallback" });
});

test("main without --github-output writes no outputs; the fallback may be a revision like HEAD^1", () => {
  const gh = fakeGh({ runs: [] });
  const { o, io } = capture();
  const a = args.slice();
  a[a.indexOf("--fallback") + 1] = "HEAD^1";
  assert.equal(main(a, { ...io, runner: gh.runner }), 0);
  assert.equal(o.out, "HEAD^1\n");
  assert.equal(o.outputs, null);
});

test("main: usage errors exit 2 and print no sha", () => {
  const bad = [
    [],
    ["--workflow", "frontends.yml"],
    args.filter((_, i) => i < 2 || i > 3), // no --ref
    args.map((a) => (a === "frontends.yml" ? "../x" : a)),
    args.map((a) => (a === "frontends.yml" ? "a b.yml" : a)),
    [...args, "--limit", "0"],
    [...args, "--limit", "abc"],
    [...args, "--limit", "101"],
    [...args, "--nope"],
    args.map((a) => (a === FALLBACK ? "--x" : a)),
  ];
  for (const a of bad) {
    const { o, io } = capture();
    const gh = fakeGh({ runs: [] });
    assert.equal(main(a, { ...io, runner: gh.runner }), 2, JSON.stringify(a));
    assert.equal(o.out, "");
    assert.equal(gh.calls.length, 0);
  }
});

test("main passes --job-prefix and --limit on", () => {
  const gh = fakeGh({
    runs: [ok(3)],
    jobs: { 3: [job("ship eu", "success")] },
  });
  const { o, io } = capture();
  main([...args, "--job-prefix", "ship ", "--limit", "5"], {
    ...io,
    runner: gh.runner,
    isAncestor: always,
  });
  assert.equal(o.out, `${sha(3)}\n`);
  assert.match(gh.calls[0][1], /per_page=5$/);
});

// ---------------------------------------------------------------------------------------------
// The real CLI: a fake gh on PATH, a real git repository for the ancestry check

const git = (cwd, ...a) => {
  const r = spawnSync(
    "git",
    ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...a],
    { cwd, encoding: "utf8" },
  );
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
};

test("the CLI prints only the sha on stdout (a real git ancestry check, a fake gh on PATH)", () => {
  const dir = mkdtempSync(join(tmpdir(), "last-deployed-"));
  const repo = join(dir, "repo");
  mkdirSync(repo);
  git(repo, "init", "-q", "-b", "main");
  writeFileSync(join(repo, "f"), "1");
  git(repo, "add", "-A");
  git(repo, "commit", "-q", "-m", "one");
  const one = git(repo, "rev-parse", "HEAD");
  writeFileSync(join(repo, "f"), "2");
  git(repo, "commit", "-q", "-am", "two");
  const two = git(repo, "rev-parse", "HEAD");
  git(repo, "checkout", "-q", "-b", "side", one);
  writeFileSync(join(repo, "g"), "3");
  git(repo, "add", "-A");
  git(repo, "commit", "-q", "-m", "side");
  const side = git(repo, "rev-parse", "HEAD");
  git(repo, "checkout", "-q", "main");

  const bin = join(dir, "bin");
  mkdirSync(bin);
  const fixture = join(dir, "answers.json");
  const gh = join(bin, "gh");
  writeFileSync(
    gh,
    `#!${process.execPath}
const fs = require("node:fs");
const a = JSON.parse(fs.readFileSync(${JSON.stringify(fixture)}, "utf8"));
const url = process.argv[3];
const m = /\\/runs\\/(\\d+)\\/jobs/.exec(url);
process.stdout.write(JSON.stringify(m ? { jobs: a.jobs[m[1]] ?? [] } : { workflow_runs: a.runs }));
`,
  );
  chmodSync(gh, 0o755);

  const cli = (answers, extra = []) => {
    writeFileSync(fixture, JSON.stringify(answers));
    const outputs = join(dir, "out.txt");
    writeFileSync(outputs, "");
    const r = spawnSync(
      process.execPath,
      [
        script,
        "--workflow",
        "frontends.yml",
        "--ref",
        "main",
        "--head",
        two,
        "--fallback",
        "HEAD^1",
        "--github-output",
        ...extra,
      ],
      {
        cwd: repo,
        encoding: "utf8",
        env: {
          ...process.env,
          PATH: `${bin}:${process.env.PATH}`,
          GITHUB_REPOSITORY: REPO,
          GITHUB_OUTPUT: outputs,
          GH_TOKEN: "not-a-real-token",
        },
      },
    );
    return { ...r, outputs: readFileSync(outputs, "utf8") };
  };
  const jobs = { 1: [{ name: "deploy staging (all)", conclusion: "success" }] };

  const good = cli({ runs: [{ id: 1, head_sha: one, conclusion: "success" }], jobs });
  assert.equal(good.status, 0, good.stderr);
  assert.equal(good.stdout, `${one}\n`);
  assert.match(good.outputs, new RegExp(`base<<(EOF_\\w+)\\n${one}\\n\\1\\n`));
  assert.match(good.outputs, /source<<(EOF_\w+)\nlast-deployed\n\1\n/);
  assert.ok(!good.stderr.includes("not-a-real-token"));

  // A deployed sha on another line of history is not an ancestor: the fallback.
  const notBehind = cli({ runs: [{ id: 1, head_sha: side, conclusion: "success" }], jobs });
  assert.equal(notBehind.status, 0, notBehind.stderr);
  assert.equal(notBehind.stdout, "HEAD^1\n");
  assert.match(notBehind.outputs, /source<<(EOF_\w+)\nfallback\n\1\n/);

  // No run at all.
  const none = cli({ runs: [], jobs: {} });
  assert.equal(none.stdout, "HEAD^1\n");

  // Usage error: exit 2, nothing on stdout.
  const usage = spawnSync(process.execPath, [script, "--workflow", "frontends.yml"], {
    encoding: "utf8",
  });
  assert.equal(usage.status, 2);
  assert.equal(usage.stdout, "");
});
