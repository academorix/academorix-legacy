// Tests for the box-green split runner (box-green-split.mjs, ACA-2241): the count check, merge
// accounting, infra classification, the isolation checks (one worktree and one test database per
// shard), the gate steps (legal:check and the frozen v1.0 hash test, FIG-88), the weights output,
// and `run` itself against a fake `encore`, `docker`, `pnpm` and `node`.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  blankAppId,
  buildPlan,
  checkPlan,
  claimWorktree,
  describeCheck,
  filterOverlaps,
  GATE_SHARD,
  GATE_STEPS,
  GATES_FILE,
  gatePlanProblems,
  infraSignatures,
  isolationProblems,
  judgeGateRun,
  judgeGates,
  judgeShard,
  LEGAL_V1_FROZEN_CASES,
  LOCK,
  lockAndUnlink,
  mergeResults,
  nextWeights,
  normalizeTestPath,
  parseFileList,
  planId,
  runGates,
  testDbNames,
  verdictOf,
  verifyPlanDoc,
} from "../../src/core/scripts/ci/box-green-split.script.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const script = join(here, "../../src/core/scripts/ci/box-green-split.script.mjs");
const tmp = () => mkdtempSync(join(tmpdir(), "box-green-"));

/** A packer like test-shards.ts's, without importing a .ts file. */
const roundRobin = (files, _w, n) => {
  const out = Array.from({ length: n }, () => []);
  files.forEach((f, i) => out[i % n].push(f));
  return out;
};

const plan2 = (over = {}) =>
  buildPlan({
    files: ["a/one.test.ts", "a/two.test.ts", "b/three.test.ts"],
    weights: { "a/one.test.ts": 1000 },
    count: 2,
    packShards: roundRobin,
    worktree: "/w",
    head: null,
    mode: "files-from",
    source: "test",
    ...over,
  });

// ---------------------------------------------------------------------------------------------
// The count check

test("count check: every file in exactly one shard passes", () => {
  const c = checkPlan(["a", "b", "c"], [["a", "c"], ["b"]]);
  assert.equal(c.ok, true);
  assert.match(describeCheck(c), /3 files, 3 placed/);
});

test("count check: a file in two shards fails and names both shards", () => {
  const c = checkPlan(["a", "b"], [["a", "b"], ["b"]]);
  assert.equal(c.ok, false);
  assert.deepEqual(c.duplicates, [{ file: "b", shards: [1, 2] }]);
  assert.match(describeCheck(c), /in more than one shard: b \(shards 1, 2\)/);
});

test("count check: a file in no shard fails", () => {
  const c = checkPlan(["a", "b", "c"], [["a"], ["b"]]);
  assert.equal(c.ok, false);
  assert.deepEqual(c.missing, ["c"]);
  assert.match(describeCheck(c), /in no shard: c/);
});

test("count check: a shard file that is not in the list fails", () => {
  const c = checkPlan(["a"], [["a"], ["zzz"]]);
  assert.equal(c.ok, false);
  assert.deepEqual(c.extra, ["zzz"]);
});

test("count check: an empty shard fails (encore test with no files runs everything)", () => {
  const c = checkPlan(["a", "b"], [["a", "b"], []]);
  assert.equal(c.ok, false);
  assert.deepEqual(c.empty, [2]);
  assert.match(describeCheck(c), /empty shard: 2/);
});

test("count check: a list that repeats a path fails", () => {
  const c = checkPlan(["a", "a"], [["a"]]);
  assert.equal(c.ok, false);
  assert.equal(c.listDuplicates, 1);
});

test("a plan with fewer files than shards gets fewer shards, never an empty one", () => {
  const p = plan2({ count: 5 });
  assert.equal(p.shardCount, 3);
  assert.equal(
    checkPlan(
      p.files,
      p.shards.map((s) => s.files),
    ).ok,
    true,
  );
});

test("plan: unweighted files are estimated at the median of the known weights", () => {
  const p = plan2();
  // Only one known weight (1000): the two unknown files count 1000 each.
  assert.equal(p.medianMs, 1000);
  assert.equal(
    p.shards.reduce((n, s) => n + s.estimatedMs, 0),
    3000,
  );
  assert.equal(
    p.shards.reduce((n, s) => n + s.unweighted, 0),
    2,
  );
});

test("plan: the real packShards (test-shards.ts) passes the count check", async () => {
  const { packShards } = await import("../../../../../services/scripts/test-shards.ts");
  const files = Array.from({ length: 50 }, (_, i) => `s${i % 7}/f${i}.test.ts`);
  const weights = Object.fromEntries(files.slice(0, 30).map((f, i) => [f, (i + 1) * 100]));
  const p = buildPlan({
    files,
    weights,
    count: 6,
    packShards,
    worktree: "/w",
    head: "abc",
    mode: "full",
    source: "t",
  });
  assert.equal(p.shards.length, 6);
  assert.deepEqual(verifyPlanDoc(p), []);
});

test("a plan edited after it was made is refused (id no longer matches, count check re-run)", () => {
  const p = plan2();
  const moved = structuredClone(p);
  moved.shards[1].files.push(moved.shards[0].files[0]);
  const problems = verifyPlanDoc(moved);
  assert.ok(problems.some((x) => /in more than one shard/.test(x)));
  assert.ok(problems.some((x) => /does not match its content/.test(x)));
});

test("file lists: paths normalise to services/-relative, repeats are reported, bad paths throw", () => {
  const { files, duplicates } = parseFileList(
    "# slice\nservices/platform/x.test.ts\n./platform/x.test.ts\n\ncomms/y.test.ts\n",
  );
  assert.deepEqual(files, ["comms/y.test.ts", "platform/x.test.ts"]);
  assert.deepEqual(duplicates, ["platform/x.test.ts"]);
  assert.throws(() => normalizeTestPath("../x.test.ts"));
  assert.throws(() => normalizeTestPath("/abs/x.test.ts"));
  assert.throws(() => normalizeTestPath("platform/x.ts"));
});

test("Vitest's substring filters: a path inside another path is listed as an overlap", () => {
  assert.deepEqual(
    filterOverlaps(["people/a.test.ts", "academorix/people/a.test.ts", "b.test.ts"]),
    [{ filter: "people/a.test.ts", also: "academorix/people/a.test.ts" }],
  );
});

// ---------------------------------------------------------------------------------------------
// Merge accounting and classification

const meta = (shard, over = {}) => ({
  planId: "P",
  shard,
  head: null,
  exitCode: 0,
  signal: null,
  worktreeRealpath: `/wt/shard-${shard}`,
  servicesDir: `/wt/shard-${shard}/services`,
  servicesDirRealpath: `/wt/shard-${shard}/services`,
  localAppId: `app${shard}`,
  dbContainer: `sqldb-app${shard}-test-default-ns${shard}`,
  dbContainers: [`sqldb-app${shard}-test-default-ns${shard}`],
  durationMs: 60000,
  startedAt: new Date(Date.now() - 120000).toISOString(),
  ...over,
});

const report = (shard, files, failing = {}) => ({
  startTime: Date.now() - 60000,
  testResults: files.map((f) => ({
    name: `/wt/shard-${shard}/services/${f}`,
    status: failing[f] ? "failed" : "passed",
    startTime: 1000,
    endTime: 1000 + 2345,
    message: "",
    assertionResults: [
      { fullName: `${f} works`, status: "passed" },
      ...(failing[f] ?? []).map((n) => ({ fullName: n, status: "failed" })),
    ],
  })),
});

test("merge accounting: a planned file without a result is a failure, 'file never ran'", () => {
  const r = judgeShard({
    index: 1,
    planned: ["a/one.test.ts", "a/two.test.ts"],
    meta: meta(1),
    json: report(1, ["a/one.test.ts"]),
    log: "",
  });
  assert.equal(r.status, "red");
  assert.deepEqual(r.neverRan, ["a/two.test.ts"]);
  assert.equal(r.ran, 1);
});

test("merge: failing test names are kept per file, and a file that failed to load counts", () => {
  const json = report(1, ["a/one.test.ts"], { "a/one.test.ts": ["suite breaks"] });
  json.testResults.push({
    name: "/wt/shard-1/services/a/two.test.ts",
    status: "failed",
    message: "SyntaxError: x\n at",
    assertionResults: [],
  });
  const r = judgeShard({
    index: 1,
    planned: ["a/one.test.ts", "a/two.test.ts"],
    meta: meta(1, { exitCode: 1 }),
    json,
    log: "",
  });
  assert.equal(r.status, "red");
  assert.deepEqual(r.failures["a/one.test.ts"], ["suite breaks"]);
  assert.match(r.failures["a/two.test.ts"][0], /file failed: SyntaxError: x/);
});

test("infra: a shard that exited without a JSON report is INFRA, all its files unproven", () => {
  const r = judgeShard({
    index: 2,
    planned: ["a"],
    meta: meta(2, { exitCode: 1 }),
    json: null,
    jsonError: "file missing",
    log: "",
  });
  assert.equal(r.status, "infra");
  assert.deepEqual(r.neverRan, ["a"]);
});

test("infra: daemon and database-loss signatures in the log of a failed shard", () => {
  const samples = [
    "Error: connection pool error: timed out",
    "rpc error: database cluster not found",
    "failed to start cluster: docker run",
    "unable to parse app metadata: unexpected EOF",
    "could not start sql database as docker container: signal: killed",
    "dialing daemon: context deadline exceeded",
    '{"caller":"tokio_postgres::connect_proxy","level":"error","message":"failed connecting to database at localhost:9500, error connecting to server: Connection refused (os error 111)"}',
    "error: backend connection failed: Error { kind: Connect, cause: Some(Os { code: 111 }) }",
  ];
  for (const log of samples) {
    assert.ok(infraSignatures(log).length > 0, log);
    const r = judgeShard({
      index: 1,
      planned: ["a/one.test.ts"],
      meta: meta(1, { exitCode: 1 }),
      json: report(1, ["a/one.test.ts"], { "a/one.test.ts": ["fails after the DB went away"] }),
      log,
    });
    assert.equal(r.status, "infra", log);
  }
  assert.deepEqual(infraSignatures("AssertionError: expected 1 to be 2"), []);
});

test("a failing test without an infra signature is a test failure; a non-zero exit with no failure is RED too", () => {
  const red = judgeShard({
    index: 1,
    planned: ["a"],
    meta: meta(1, { exitCode: 1 }),
    json: report(1, ["a"], { a: ["x"] }),
    log: "AssertionError",
  });
  assert.equal(red.status, "red");
  const silent = judgeShard({
    index: 1,
    planned: ["a"],
    meta: meta(1, { exitCode: 1 }),
    json: report(1, ["a"]),
    log: "",
  });
  assert.equal(silent.status, "red");
  assert.match(silent.reasons.join(), /without a failing test/);
});

test("an infra signature in a passing shard's log does not turn it INFRA", () => {
  const r = judgeShard({
    index: 1,
    planned: ["a"],
    meta: meta(1),
    json: report(1, ["a"]),
    log: "test expects 'connection pool error' text",
  });
  assert.equal(r.status, "green");
});

test("an unplanned result (filter overlap) is recorded and its failures still count", () => {
  const r = judgeShard({
    index: 1,
    planned: ["a"],
    meta: meta(1),
    json: report(1, ["a", "x/a"], { "x/a": ["boom"] }),
    log: "",
  });
  assert.deepEqual(r.unplanned, ["x/a"]);
  assert.equal(r.status, "red");
});

// ---------------------------------------------------------------------------------------------
// Isolation: one worktree and one test database per shard, enforced at merge

const plan = { id: "P", head: null };
/** The gate steps' verdict when every one passed (judgeGates). */
const GREEN_GATES = { status: "green", problems: [], failures: [], lines: [] };
const greenShards = (n) =>
  Array.from({ length: n }, (_, i) =>
    judgeShard({
      index: i + 1,
      planned: ["a"],
      meta: meta(i + 1),
      json: report(i + 1, ["a"]),
      log: "",
    }),
  );

test("isolation: distinct worktrees and databases are GREEN", () => {
  const metas = [meta(1), meta(2)];
  const v = verdictOf({
    planProblems: [],
    isolation: isolationProblems(plan, metas),
    shards: greenShards(2),
    metas,
    gates: GREEN_GATES,
  });
  assert.equal(v.verdict, "GREEN");
});

test("isolation: two shards in one worktree are INVALID, never GREEN", () => {
  const metas = [meta(1), meta(2, { worktreeRealpath: "/wt/shard-1" })];
  const v = verdictOf({
    planProblems: [],
    isolation: isolationProblems(plan, metas),
    shards: greenShards(2),
    metas,
    gates: GREEN_GATES,
  });
  assert.equal(v.verdict, "INVALID");
  assert.match(v.problems.join(), /share worktree \/wt\/shard-1/);
});

test("isolation: two shards on one test database are INVALID", () => {
  const metas = [
    meta(1),
    meta(2, { localAppId: "app1", dbContainer: "sqldb-app1-test-default-ns1" }),
  ];
  const v = verdictOf({
    planProblems: [],
    isolation: isolationProblems(plan, metas),
    shards: greenShards(2),
    metas,
    gates: GREEN_GATES,
  });
  assert.equal(v.verdict, "INVALID");
  assert.match(v.problems.join(), /share test database sqldb-app1/);
});

test("isolation: a shard with no database name is INVALID", () => {
  const metas = [meta(1), meta(2, { dbContainer: null, dbContainers: [] })];
  const v = verdictOf({
    planProblems: [],
    isolation: isolationProblems(plan, metas),
    shards: greenShards(2),
    metas,
    gates: GREEN_GATES,
  });
  assert.equal(v.verdict, "INVALID");
  assert.match(v.problems.join(), /shard 2: no test database name/);
});

test("isolation: results from another plan are INVALID", () => {
  const metas = [meta(1), meta(2, { planId: "OTHER" })];
  assert.match(isolationProblems(plan, metas).join(), /ran for plan OTHER/);
});

test("the test DB is the container of this worktree's app id and namespace only", () => {
  const names = [
    "sqldb-abc-test-default-n1",
    "sqldb-abc-run-default-n1",
    "sqldb-xyz-test-default-n2",
    "sqldb-abc-test-ci-local-1-x-n3",
  ];
  assert.deepEqual(testDbNames(names, "abc", "default"), ["sqldb-abc-test-default-n1"]);
  assert.deepEqual(testDbNames(names, null, "default"), []);
});

// ---------------------------------------------------------------------------------------------
// The whole merge on disk, and the weights output

/** Shard 1's gates.json: every gate step of the plan with its outcome (all passed by default). */
function writeGates(dir, p, over = {}) {
  const steps = p.gates.map((g) => ({ id: g.id, exitCode: 0, ok: true, reason: null }));
  const doc = { schema: 1, planId: p.id, head: p.head, shard: GATE_SHARD, steps, ...over };
  writeFileSync(join(dir, GATES_FILE), JSON.stringify(doc));
}

function writeShard(dir, i, { m, json, log = "" }) {
  if (m) writeFileSync(join(dir, `shard-${i}.meta.json`), JSON.stringify(m));
  if (json) writeFileSync(join(dir, `shard-${i}.json`), JSON.stringify(json));
  writeFileSync(join(dir, `shard-${i}.log`), log);
}

test("mergeResults: a JSON result missing one planned file is RED, 'file never ran'", () => {
  const p = plan2();
  const dir = tmp();
  const [s1, s2] = p.shards;
  writeShard(dir, 1, { m: meta(1, { planId: p.id }), json: report(1, s1.files) });
  writeShard(dir, 2, { m: meta(2, { planId: p.id }), json: report(2, s2.files.slice(1)) });
  const m = mergeResults(p, dir);
  assert.equal(m.verdict, "RED");
  assert.ok(m.lines.some((l) => /file never ran \(shard 2\)/.test(l)));
  assert.ok(
    m.lines.some((l) =>
      new RegExp(`${p.files.length - 1} of ${p.files.length} planned files`).test(l),
    ),
  );
});

test("mergeResults: a shard never run is INFRA with that shard to rerun; all present is GREEN", () => {
  const p = plan2();
  const dir = tmp();
  writeShard(dir, 1, { m: meta(1, { planId: p.id }), json: report(1, p.shards[0].files) });
  assert.equal(mergeResults(p, dir).verdict, "INFRA");
  assert.deepEqual(mergeResults(p, dir).rerun, [2]);
  writeShard(dir, 2, { m: meta(2, { planId: p.id }), json: report(2, p.shards[1].files) });
  writeGates(dir, p);
  const m = mergeResults(p, dir);
  assert.equal(m.verdict, "GREEN", m.lines.join("\n"));
});

test("mergeResults: a JSON report older than the run's start is not this run's", () => {
  const p = plan2({ count: 1 });
  const dir = tmp();
  const old = report(1, p.shards[0].files);
  old.startTime = Date.now() - 86_400_000;
  writeShard(dir, 1, { m: meta(1, { planId: p.id }), json: old });
  assert.equal(mergeResults(p, dir).verdict, "INFRA");
});

test("weights: measured files are refreshed at 100 ms grain, the rest carried over, gone files dropped in full mode", () => {
  const p = { files: ["a", "b"], mode: "full", previousWeights: { a: 5000, b: 700, gone: 900 } };
  const shards = [{ durations: { a: 2345 } }, { durations: {} }];
  const { doc, measured } = nextWeights(p, shards, "src");
  assert.deepEqual(doc, { source: "src", unit: "ms", files: { a: 2300, b: 700 } });
  assert.equal(measured, 1);
  const affected = nextWeights({ ...p, mode: "files-from" }, [{ durations: { a: 10 } }], "src");
  assert.deepEqual(affected.doc.files, { a: 100, b: 700, gone: 900 });
});

test("mergeResults writes weights from the measured per-file durations", () => {
  const p = plan2();
  const dir = tmp();
  p.shards.forEach((s) =>
    writeShard(dir, s.index, {
      m: meta(s.index, { planId: p.id }),
      json: report(s.index, s.files),
    }),
  );
  const m = mergeResults(p, dir);
  for (const f of p.files) assert.equal(m.weights.files[f], 2300);
});

// ---------------------------------------------------------------------------------------------
// Worktree claims and the encore.app unlink

function fakeWorktree() {
  const w = tmp();
  mkdirSync(join(w, "services/a"), { recursive: true });
  mkdirSync(join(w, "services/b"), { recursive: true });
  writeFileSync(
    join(w, "services/encore.app"),
    '{\n  "id": "academorix-xt52",\n  "lang": "typescript"\n}\n',
  );
  for (const f of ["a/one.test.ts", "a/two.test.ts", "b/three.test.ts"])
    writeFileSync(join(w, "services", f), "");
  mkdirSync(join(w, "apps/academorix/landing"), { recursive: true });
  return w;
}

test("blankAppId empties the id only", () => {
  assert.equal(blankAppId('{"id": "x", "lang": "ts"}'), '{"id": "", "lang": "ts"}');
  assert.throws(() => blankAppId('{"lang": "ts"}'));
});

test("a worktree claimed for one shard refuses another shard and another plan", () => {
  const w = fakeWorktree();
  const p = plan2();
  claimWorktree(w, p, 1, "prepare");
  assert.doesNotThrow(() => claimWorktree(w, p, 1, "run"));
  assert.throws(() => claimWorktree(w, p, 2, "run"), /claimed for shard 1/);
  assert.throws(() => claimWorktree(w, { ...p, id: "other" }, 1, "run"), /needs its own worktree/);
});

test("the run lock blanks and restores encore.app, refuses a live second run, repairs a dead one", () => {
  const w = fakeWorktree();
  const app = join(w, "services/encore.app");
  const original = readFileSync(app, "utf8");
  const release = lockAndUnlink(w);
  assert.match(readFileSync(app, "utf8"), /"id": ""/);
  assert.throws(() => lockAndUnlink(w), /another box-green run/);
  release();
  assert.equal(readFileSync(app, "utf8"), original);
  assert.equal(existsSync(join(w, LOCK)), false);
  // A run killed with SIGKILL leaves the lock and a blanked file; a dead pid's lock is repaired.
  lockAndUnlink(w);
  writeFileSync(join(w, LOCK, "pid"), "999999999\n");
  const r2 = lockAndUnlink(w);
  r2();
  assert.equal(readFileSync(app, "utf8"), original);
});

// ---------------------------------------------------------------------------------------------
// `run` end to end against a fake encore and docker

function fakeTools(dir) {
  const encore = join(dir, "encore");
  // Checks the app id is blank, writes a Vitest-like report for its file arguments, then fails.
  writeFileSync(
    encore,
    `#!/usr/bin/env node
const fs = require("node:fs");
const app = fs.readFileSync("encore.app", "utf8");
if (!/"id": ""/.test(app)) { console.error("not logged in"); process.exit(9); }
fs.mkdirSync(".encore", { recursive: true });
fs.writeFileSync(".encore/manifest.json", JSON.stringify({ local_id: "abc12" }));
const args = process.argv.slice(3);
const out = args.find((a) => a.startsWith("--outputFile=")).slice(13);
const files = args.filter((a) => a.endsWith(".test.ts"));
const now = Date.now();
fs.writeFileSync(out, JSON.stringify({ startTime: now, testResults: files.map((f) => ({ name: process.cwd() + "/" + f, status: "failed", startTime: now, endTime: now + 50, message: "", assertionResults: [{ fullName: f + " fails", status: "failed" }] })) }));
console.log("ran " + files.length + " " + (process.env.CI || ""));
process.exit(1);
`,
  );
  const docker = join(dir, "docker");
  writeFileSync(
    docker,
    "#!/bin/sh\necho sqldb-abc12-test-default-ns1\necho sqldb-other-test-default-ns2\n",
  );
  // The gate steps' tools: each records its folder and arguments; pnpm exits FAKE_PNPM_EXIT, node
  // prints a node --test summary of FAKE_NODE_PASSED passing tests.
  const calls = join(dir, "calls.log");
  const pnpm = join(dir, "pnpm");
  writeFileSync(
    pnpm,
    `#!/bin/sh\necho "pnpm $(pwd) $*" >> "${calls}"\nexit \${FAKE_PNPM_EXIT:-0}\n`,
  );
  const node = join(dir, "node");
  writeFileSync(
    node,
    `#!/bin/sh\necho "node $(pwd) $*" >> "${calls}"\necho "ℹ pass \${FAKE_NODE_PASSED:-3}"\necho "ℹ fail 0"\n`,
  );
  for (const f of [encore, docker, pnpm, node]) chmodSync(f, 0o755);
  return {
    BOX_GREEN_ENCORE: encore,
    BOX_GREEN_DOCKER: docker,
    BOX_GREEN_PNPM: pnpm,
    BOX_GREEN_NODE: node,
  };
}

test("run: blanks the id, records the worktree and test DB, restores encore.app after a failure; another shard is refused", () => {
  const w = fakeWorktree();
  const tools = tmp();
  const out = tmp();
  const env = { ...process.env, ...fakeTools(tools) };
  delete env.CI;
  const p = plan2();
  const planFile = join(out, "plan.json");
  writeFileSync(planFile, JSON.stringify(p));
  const original = readFileSync(join(w, "services/encore.app"), "utf8");
  const r = spawnSync(
    process.execPath,
    [script, "run", "--plan", planFile, "--shard", "1", "--worktree", w, "--out", out],
    { env, encoding: "utf8" },
  );
  assert.equal(r.status, 1, r.stderr);
  assert.equal(readFileSync(join(w, "services/encore.app"), "utf8"), original);
  assert.equal(existsSync(join(w, LOCK)), false);
  const m = JSON.parse(readFileSync(join(out, "shard-1.meta.json"), "utf8"));
  assert.equal(m.exitCode, 1);
  assert.equal(m.localAppId, "abc12");
  assert.equal(m.dbContainer, "sqldb-abc12-test-default-ns1");
  assert.equal(m.encoreAppRestored, true);
  assert.match(readFileSync(join(out, "shard-1.log"), "utf8"), /ran \d true/);
  // Shard 1 ran the gate steps in its own worktree, before the suite, and recorded them.
  const gates = JSON.parse(readFileSync(join(out, GATES_FILE), "utf8"));
  assert.equal(gates.planId, p.id);
  assert.deepEqual(
    gates.steps.map((s) => [s.id, s.ok]),
    GATE_STEPS.map((g) => [g.id, true]),
  );
  const calls = readFileSync(join(tools, "calls.log"), "utf8").trim().split("\n");
  assert.equal(calls.length, GATE_STEPS.length, calls.join("\n"));
  assert.ok(
    calls[0].startsWith(`pnpm ${resolve(w)} run --silent academorix gen legal --check`),
    calls[0],
  );
  assert.ok(
    calls[1].startsWith(`node ${resolve(w, "apps/academorix/landing")} scripts/run-node-tests.mjs`),
    calls[1],
  );
  assert.match(calls[1], /scripts\/__tests__\/legal-v1\.test\.mjs$/);
  assert.ok(
    calls[2].startsWith(`pnpm ${resolve(w)} run --silent academorix check migrations`),
    calls[2],
  );
  assert.ok(
    calls[3].startsWith(`pnpm ${resolve(w)} run --silent academorix gen openapi --check`),
    calls[3],
  );
  // ACA-3052: the contribution-boundaries step is ratchet-only, it never rewrites the baseline.
  assert.equal(
    calls[4],
    `pnpm ${resolve(w)} run --silent academorix check contribution-boundaries`,
    calls[4],
  );
  // Shard 2 in the same worktree: refused before anything runs.
  const r2 = spawnSync(
    process.execPath,
    [script, "run", "--plan", planFile, "--shard", "2", "--worktree", w, "--out", out],
    { env, encoding: "utf8" },
  );
  assert.equal(r2.status, 1);
  assert.match(r2.stderr, /claimed for shard 1/);
  assert.equal(existsSync(join(out, "shard-2.meta.json")), false);
  // The failing tests reach the merge as RED (shard 2 never ran: INFRA wins, both listed).
  const merged = spawnSync(process.execPath, [script, "merge", "--plan", planFile, "--out", out], {
    encoding: "utf8",
  });
  assert.equal(merged.status, 2, merged.stdout);
  assert.match(merged.stdout, /fails/);
});

// ---------------------------------------------------------------------------------------------
// Gate steps: legal:check and the frozen v1.0 hash test on every box-green run (FIG-88, 28 Nov)

const repo = resolve(here, "../../../../..");

test("gate steps: every plan carries legal:check and the frozen v1.0 hash test, as the runner defines them", () => {
  assert.deepEqual(
    GATE_STEPS.map((g) => g.id),
    [
      "legal:check",
      "legal-v1 frozen v1.0 hash test",
      "migrations:check",
      "openapi",
      "contribution-boundaries",
    ],
  );
  const p = plan2();
  assert.deepEqual(p.gates, GATE_STEPS);
  assert.deepEqual(gatePlanProblems(p), []);
  assert.deepEqual(verifyPlanDoc(p), []);
  // legal:check is the root script that runs legal-v1.mjs --check.
  const { scripts } = JSON.parse(readFileSync(join(repo, "package.json"), "utf8"));
  assert.equal(
    scripts["legal:check"],
    undefined,
    "the root script is gone: it is the command gen legal --check",
  );
  assert.deepEqual(GATE_STEPS[0], {
    id: "legal:check",
    tool: "pnpm",
    args: ["run", "--silent", "academorix", "gen", "legal", "--check"],
    cwd: ".",
  });
  // ACA-2851: the migration numbers and order gate is development's root migrations:check, now
  // `academorix check migrations` (numbers, then order).
  assert.deepEqual(GATE_STEPS[2], {
    id: "migrations:check",
    tool: "pnpm",
    args: ["run", "--silent", "academorix", "check", "migrations"],
    cwd: ".",
  });
  assert.equal(scripts["migrations:check"], undefined);
  const command = readFileSync(
    join(repo, "packages/academorix/cli/src/core/commands/check/migrations.command.mjs"),
    "utf8",
  );
  assert.match(command, /check-migration-order\.mjs/, "the command runs the order gate too");
});

test("gate steps: the frozen-hash filter selects exactly the frozen v1.0 cases of legal-v1.test.mjs", () => {
  const frozen = GATE_STEPS[1];
  assert.equal(frozen.cwd, "apps/academorix/landing");
  assert.equal(frozen.args.at(-1), "scripts/__tests__/legal-v1.test.mjs");
  assert.equal(frozen.expectPassed, 3);
  const source = readFileSync(join(repo, "apps/academorix/landing", frozen.args.at(-1)), "utf8");
  const names = [...source.matchAll(/^test\("((?:[^"\\]|\\.)*)"/gm)].map((m) => m[1]);
  for (const c of LEGAL_V1_FROZEN_CASES)
    assert.ok(names.includes(c), `legal-v1.test.mjs has "${c}"`);
  const flag = frozen.args.find((a) => a.startsWith("--test-name-pattern="));
  const pattern = new RegExp(flag.slice("--test-name-pattern=".length));
  assert.deepEqual(
    names.filter((n) => pattern.test(n)),
    LEGAL_V1_FROZEN_CASES,
  );
});

test("gate steps must fail: a plan without legal:check is not sound, run refuses it, merge is INVALID", () => {
  const p = plan2();
  const without = structuredClone(p);
  without.gates = without.gates.filter((g) => g.id !== "legal:check");
  without.id = planId(without);
  assert.deepEqual(verifyPlanDoc(without), ["gate step legal:check is missing from the plan"]);
  const noGates = structuredClone(p);
  delete noGates.gates;
  noGates.id = planId(noGates);
  assert.deepEqual(verifyPlanDoc(noGates), [
    "gate step legal:check is missing from the plan",
    "gate step legal-v1 frozen v1.0 hash test is missing from the plan",
    "gate step migrations:check is missing from the plan",
    "gate step openapi is missing from the plan",
    "gate step contribution-boundaries is missing from the plan",
  ]);
  // A changed command (the frozen filter widened to every test) is not the runner's either.
  const widened = structuredClone(p);
  widened.gates[1].args = ["scripts/run-node-tests.mjs", "scripts/__tests__/legal-v1.test.mjs"];
  widened.id = planId(widened);
  assert.match(
    verifyPlanDoc(widened).join(),
    /legal-v1 frozen v1\.0 hash test in the plan is not the runner's/,
  );
  // merge: everything else green, still INVALID.
  const dir = tmp();
  for (const s of without.shards)
    writeShard(dir, s.index, {
      m: meta(s.index, { planId: without.id }),
      json: report(s.index, s.files),
    });
  writeGates(dir, without);
  const m = mergeResults(without, dir);
  assert.equal(m.verdict, "INVALID");
  assert.ok(m.problems.includes("gate step legal:check is missing from the plan"));
  // run: refused before anything runs.
  const planFile = join(dir, "plan.json");
  writeFileSync(planFile, JSON.stringify(without));
  const r = spawnSync(
    process.execPath,
    [script, "run", "--plan", planFile, "--shard", "1", "--worktree", fakeWorktree(), "--out", dir],
    { encoding: "utf8" },
  );
  assert.equal(r.status, 1);
  assert.match(r.stderr, /gate step legal:check is missing from the plan/);
});

test("gate steps must fail: legal:check failing turns an all-green merge RED; gates that never ran are RED", () => {
  const p = plan2();
  const dir = tmp();
  for (const s of p.shards)
    writeShard(dir, s.index, {
      m: meta(s.index, { planId: p.id }),
      json: report(s.index, s.files),
    });
  writeGates(dir, p);
  assert.equal(mergeResults(p, dir).verdict, "GREEN");
  writeGates(dir, p, {
    steps: [
      { id: "legal:check", exitCode: 1, ok: false, reason: "exit 1" },
      { id: GATE_STEPS[1].id, exitCode: 0, ok: true, reason: null },
    ],
  });
  const red = mergeResults(p, dir);
  assert.equal(red.verdict, "RED");
  assert.ok(red.lines.includes("gate legal:check: failed (exit 1)"), red.lines.join("\n"));
  // One step missing from the results, or no gates.json at all: never ran, RED.
  writeGates(dir, p, { steps: [{ id: "legal:check", exitCode: 0, ok: true, reason: null }] });
  const missing = mergeResults(p, dir);
  assert.equal(missing.verdict, "RED");
  assert.ok(missing.lines.includes(`gate ${GATE_STEPS[1].id}: never ran`));
  rmSync(join(dir, GATES_FILE));
  const none = mergeResults(p, dir);
  assert.equal(none.verdict, "RED");
  assert.match(none.lines.join("\n"), /gate steps never ran/);
  // Gates of another plan or head prove nothing: INVALID.
  assert.equal(
    judgeGates({ ...p, head: "abc" }, { planId: p.id, head: "def", steps: [] }).status,
    "invalid",
  );
  assert.match(judgeGates(p, { planId: "OTHER", steps: [] }).problems.join(), /ran for plan OTHER/);
  // verdictOf without a gate verdict is never GREEN.
  const v = verdictOf({
    planProblems: [],
    isolation: [],
    shards: greenShards(1),
    metas: [meta(1)],
  });
  assert.equal(v.verdict, "INVALID");
});

test("gate steps must fail: a frozen run that passes fewer than its cases (a filter that selects nothing) fails", () => {
  const frozen = GATE_STEPS[1];
  const summary = (pass, fail) => `ℹ tests ${pass + fail}\nℹ pass ${pass}\nℹ fail ${fail}\n`;
  assert.equal(judgeGateRun(frozen, { exitCode: 0, output: summary(3, 0) }).ok, true);
  for (const [pass, fail] of [
    [0, 0],
    [2, 0],
    [4, 0],
  ]) {
    const r = judgeGateRun(frozen, { exitCode: 0, output: summary(pass, fail) });
    assert.equal(r.ok, false, `${pass} passed`);
    assert.match(r.reason, new RegExp(`${pass} of the 3 expected tests passed`));
  }
  assert.equal(judgeGateRun(frozen, { exitCode: 0, output: "no summary" }).ok, false);
  assert.equal(judgeGateRun(frozen, { exitCode: 1, output: summary(2, 1) }).reason, "exit 1");
  assert.equal(judgeGateRun(GATE_STEPS[0], { exitCode: 1, output: "" }).ok, false);
});

test("gate steps: runGates runs each step to its end and reports a failing legal:check", () => {
  const w = fakeWorktree();
  const tools = tmp();
  const env = { ...process.env, ...fakeTools(tools), FAKE_PNPM_EXIT: "1", FAKE_NODE_PASSED: "3" };
  const said = [];
  const steps = runGates(w, (l) => said.push(l), env);
  assert.deepEqual(
    steps.map((s) => [s.id, s.ok, s.reason]),
    [
      ["legal:check", false, "exit 1"],
      [GATE_STEPS[1].id, true, null],
      // The fake pnpm exits 1 for every script: migrations:check (ACA-2851) fails the same way.
      ["migrations:check", false, "exit 1"],
      // ACA-2743 r2: the public OpenAPI check fails the same way.
      ["openapi", false, "exit 1"],
      // ACA-3052: the contribution-boundaries ratchet fails the same way.
      ["contribution-boundaries", false, "exit 1"],
    ],
  );
  assert.ok(said.includes("box-green-split: gate legal:check FAILED (exit 1)"), said.join("\n"));
  // A gate tool that cannot start is a failure, never a pass.
  const broken = runGates(w, () => {}, { ...env, BOX_GREEN_PNPM: join(tools, "no-such-pnpm") });
  assert.equal(broken[0].ok, false);
  assert.equal(broken[0].exitCode, 127);
});
