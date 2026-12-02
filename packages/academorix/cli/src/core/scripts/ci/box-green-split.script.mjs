#!/usr/bin/env node
// Box-green split runner (ACA-2241): run a train's backend `encore test` as N shards on a build box,
// each in its OWN worktree, and merge the results into one verdict with strict accounting.
//
//   plan    --worktree W --shards N [--files-from F] [--out plan.json]
//   prepare --plan plan.json --base W --sha SHA --dir D        one detached worktree per shard + install
//   run     --plan plan.json --shard i --worktree W_i --out DIR [--namespace NS] [-- vitest args]
//   merge   --plan plan.json --out DIR                          verdict + weights.next.json
//   cleanup --dir D [--out DIR] [--force]                       remove only the worktrees prepare made
//
// Why it is built this way
//   - The count check: every file in exactly one shard and the union equals the list (plan refuses
//     otherwise, and run and merge re-check the plan they read). An empty shard is refused too:
//     `encore test` with no files runs the WHOLE suite.
//   - One worktree per shard, enforced. Once encore.app's "id" is blanked, Encore names the app (and
//     its test database, sqldb-<local app id>-test-<namespace>-<namespace id>) from the folder's own
//     .encore/manifest.json, so two shards in ONE worktree share one test database (proven on box 1).
//     A worktree carries a claim (services/.encore/box-green-claim.json: plan id + shard); run refuses
//     a worktree claimed for another shard or plan, and a second concurrent run in the same worktree.
//     run records the worktree's realpath, local app id and the test DB container it saw; merge is
//     INVALID (never GREEN) when two shards share either, or a shard has no DB name.
//   - encore.app's "id" is blanked for the run (a linked app makes `encore test` fetch secrets and fail
//     "not logged in"; tests need none: backend.yml does the same) and restored on every exit path.
//     The original text is kept inside the run lock, so a run killed with SIGKILL is repaired by the
//     next run in that worktree.
//   - Vitest filters are case-insensitive SUBSTRINGS of the path, so a filter can also select another
//     file (plan lists such overlaps). merge counts a planned file only from its own shard and still
//     reads every other result: a failure anywhere is a failure.
//
//   - Gate steps (CTO rulings of 28 Nov 2026 on FIG-88): a box-green-only merge also runs the
//     repository checks in GATE_STEPS (legal:check, the frozen v1.0 hash test of legal-v1, and migrations:check:
//     unique migration numbers and the migration-order gate, ACA-2851; the public openapi check, ACA-2743;
//     contribution-boundaries against its baseline, ratchet-only, ACA-3052). plan
//     writes them into the plan (its id covers them; a plan without one is not sound), shard 1's run
//     runs them in its worktree before the Encore suite and writes gates.json, and merge is RED
//     unless every one passed there (INVALID when they ran for another plan or head).
//
// Verdicts (merge exit code): GREEN 0, RED 1 (failing tests or files that never ran), INFRA 2 (shards
// to rerun alone), INVALID 3 (plan, accounting or isolation broken: the run proves nothing).
//
// Environment: BOX_GREEN_ENCORE (encore), BOX_GREEN_DOCKER (docker), BOX_GREEN_PNPM (pnpm),
// BOX_GREEN_NODE (node for the gate steps; this Node by default).
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Log lines that mean the machine, the daemon or the database failed, not a test. */
export const INFRA_SIGNATURES = [
  "connection pool error",
  "database cluster not found",
  "failed to start cluster",
  "unable to parse app metadata",
  "signal: killed",
  // backend.yml's known daemon start failure and the killed SQL container start.
  "dialing daemon",
  "could not start sql database",
  // The daemon's database proxy went away under a running shard (a daemon restart: box 1, 24 Nov,
  // slice proof of ACA-2241): every query after it fails "an internal error occurred".
  "failed connecting to database at localhost",
  "backend connection failed",
];

export const VERDICT_EXIT = { GREEN: 0, RED: 1, INFRA: 2, INVALID: 3 };

// ---------------------------------------------------------------------------------------------
// File lists

/** A test path relative to services/ with forward slashes, or throws. */
export function normalizeTestPath(p) {
  let s = String(p).trim().replace(/\\/g, "/");
  while (s.startsWith("./")) s = s.slice(2);
  if (s.startsWith("services/")) s = s.slice("services/".length);
  if (!s || isAbsolute(s) || s.split("/").includes("..") || !s.endsWith(".test.ts"))
    throw new Error(`not a test file path relative to services/: ${JSON.stringify(p)}`);
  return s;
}

/** Every *.test.ts under services/ (no node_modules, encore.gen or dot folders), sorted. */
export function listTestFiles(servicesDir, prefix = "") {
  const out = [];
  for (const entry of readdirSync(join(servicesDir, prefix), { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "encore.gen" || entry.name.startsWith("."))
      continue;
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...listTestFiles(servicesDir, rel));
    else if (entry.name.endsWith(".test.ts")) out.push(rel);
  }
  return prefix ? out : out.sort();
}

/** Parse a --files-from list (one path per line, # comments). Duplicates are reported, kept once. */
export function parseFileList(text) {
  const seen = new Set();
  const duplicates = [];
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const f = normalizeTestPath(t);
    if (seen.has(f)) duplicates.push(f);
    seen.add(f);
  }
  return { files: [...seen].sort(), duplicates };
}

/** Pairs where Vitest's substring filter for `filter` also selects the different file `also`. */
export function filterOverlaps(files) {
  const lower = files.map((f) => f.toLowerCase());
  const out = [];
  for (let i = 0; i < files.length; i++)
    for (let j = 0; j < files.length; j++)
      if (i !== j && lower[j].includes(lower[i])) out.push({ filter: files[i], also: files[j] });
  return out;
}

// ---------------------------------------------------------------------------------------------
// The count check

/**
 * Every file of `files` in exactly one shard, nothing else in any shard, and no empty shard.
 * `shards` is an array of file arrays.
 */
export function checkPlan(files, shards) {
  const where = new Map();
  shards.forEach((s, i) => {
    for (const f of s) where.set(f, [...(where.get(f) ?? []), i + 1]);
  });
  const listed = new Set(files);
  const duplicates = [...where]
    .filter(([, at]) => at.length > 1)
    .map(([file, at]) => ({ file, shards: at }))
    .sort((a, b) => (a.file < b.file ? -1 : 1));
  const missing = files.filter((f) => !where.has(f)).sort();
  const extra = [...where.keys()].filter((f) => !listed.has(f)).sort();
  const empty = shards.map((s, i) => (s.length === 0 ? i + 1 : 0)).filter(Boolean);
  const listDuplicates = files.length - listed.size;
  const placed = shards.reduce((n, s) => n + s.length, 0);
  const ok =
    duplicates.length === 0 &&
    missing.length === 0 &&
    extra.length === 0 &&
    empty.length === 0 &&
    listDuplicates === 0 &&
    shards.length > 0 &&
    placed === listed.size;
  return { ok, files: listed.size, placed, duplicates, missing, extra, empty, listDuplicates };
}

export function describeCheck(c) {
  if (c.ok) return `count check: ${c.files} files, ${c.placed} placed, each in exactly one shard`;
  const lines = [`count check FAILED: ${c.files} files listed, ${c.placed} placed in shards`];
  for (const d of c.duplicates)
    lines.push(`  in more than one shard: ${d.file} (shards ${d.shards.join(", ")})`);
  for (const f of c.missing) lines.push(`  in no shard: ${f}`);
  for (const f of c.extra) lines.push(`  in a shard but not in the list: ${f}`);
  for (const i of c.empty)
    lines.push(`  empty shard: ${i} (encore test with no files runs the whole suite)`);
  if (c.listDuplicates) lines.push(`  the file list itself repeats ${c.listDuplicates} path(s)`);
  return lines.join("\n");
}

// ---------------------------------------------------------------------------------------------
// Gate steps: the repository checks every box-green run carries besides the Encore suite

/**
 * The frozen v1.0 cases of the legal-v1 test (`apps/academorix/landing/scripts/__tests__/legal-v1.test.mjs`): the hash proof
 * of the archived legal text v1.0 (ACA-2547), by their exact test names.
 */
export const LEGAL_V1_FROZEN_CASES = [
  "every version matches its SHA256SUMS; v1.0 and v1.0.1 still render to the modules production served",
  "v1.0 renders, in English and Arabic, to the exact modules production served",
  "a one-byte change to a v1.0 source fails the v1.0 check (on a temporary copy)",
];

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The checks a box-green-only merge runs besides the Encore suite. CTO rulings of 28 Nov 2026 on
 * FIG-88: the hash proof of legal v1.0 was accepted on the condition that `legal:check`
 * (`packages/academorix/cli/src/core/scripts/gen/legal-v1.script.mjs --check`) runs on every train, and the frozen-hash test with it.
 *
 * `tool` is `pnpm` (`BOX_GREEN_PNPM`) or `node` (`BOX_GREEN_NODE`, this Node by default), `cwd` is
 * relative to the shard's worktree, and `expectPassed` (a test step) is the exact number of tests
 * the step must pass with none failing, so a name filter that selects nothing never passes.
 */
export const GATE_STEPS = [
  {
    id: "legal:check",
    tool: "pnpm",
    args: ["run", "--silent", "academorix", "gen", "legal", "--check"],
    cwd: ".",
  },
  {
    id: "legal-v1 frozen v1.0 hash test",
    tool: "node",
    args: [
      "scripts/run-node-tests.mjs",
      "--test-reporter=spec",
      `--test-name-pattern=^(${LEGAL_V1_FROZEN_CASES.map(escapeRegExp).join("|")})$`,
      "scripts/__tests__/legal-v1.test.mjs",
    ],
    cwd: "apps/academorix/landing",
    expectPassed: LEGAL_V1_FROZEN_CASES.length,
  },
  // ACA-2851 (CTO 29 Nov, FIG-88): unique migration numbers and the migration-order gate (a train may only add
  // migrations above development's highest per database; MIGRATION_ORDER_BASE names a train base when it is not
  // development). Encore skips a migration at or below a database's recorded version, silently.
  // Window B: development's root migrations:check is `academorix check migrations` (numbers, then order).
  {
    id: "migrations:check",
    tool: "pnpm",
    args: ["run", "--silent", "academorix", "check", "migrations"],
    cwd: ".",
  },
  // ACA-2743 r2 (owner yes, 2 Dec): the public OpenAPI document matches the catalogue.
  {
    id: "openapi",
    tool: "pnpm",
    args: ["run", "--silent", "academorix", "gen", "openapi", "--check"],
    cwd: ".",
  },
  // ACA-3052 (CI trim digest item 6, ADR 0084 section 7): module contribution boundaries, ratchet-only. The step
  // fails only on a finding missing from `.generated/contribution-boundaries-baseline.json` or a count above its
  // line; a count that went down only reports. The gate never passes `--update-baseline`: the baseline moves in
  // the commit that lowers a count, never on the box.
  {
    id: "contribution-boundaries",
    tool: "pnpm",
    args: ["run", "--silent", "academorix", "check", "contribution-boundaries"],
    cwd: ".",
  },
];

/** The shard whose `run` runs the gate steps (every plan has a shard 1), and its result file. */
export const GATE_SHARD = 1;
export const GATES_FILE = "gates.json";

/** The gate steps a plan must carry, each exactly as the runner defines it. Returns problems. */
export function gatePlanProblems(plan) {
  const planned = Array.isArray(plan?.gates) ? plan.gates : [];
  const problems = [];
  for (const step of GATE_STEPS) {
    const found = planned.find((g) => g?.id === step.id);
    if (!found) problems.push(`gate step ${step.id} is missing from the plan`);
    else if (JSON.stringify(found) !== JSON.stringify(step))
      problems.push(
        `gate step ${step.id} in the plan is not the runner's: ${JSON.stringify(found)}`,
      );
  }
  for (const g of planned)
    if (!GATE_STEPS.some((step) => step.id === g?.id))
      problems.push(`the plan's gate step ${JSON.stringify(g?.id)} is not one of the runner's`);
  return problems;
}

/** The program and arguments a gate step runs. */
export function gateCommand(step, env = process.env) {
  const tool =
    step.tool === "pnpm"
      ? (env.BOX_GREEN_PNPM ?? "pnpm")
      : (env.BOX_GREEN_NODE ?? process.execPath);
  return { tool, args: step.args };
}

/**
 * A gate step's outcome from its exit code and output: ok only on exit 0 and, for a test step,
 * exactly `expectPassed` passing tests and none failing (the `node --test` spec summary).
 */
export function judgeGateRun(step, { exitCode, output }) {
  const r = {
    id: step.id,
    exitCode,
    ok: exitCode === 0,
    reason: exitCode === 0 ? null : `exit ${exitCode}`,
  };
  if (step.expectPassed !== undefined) {
    const count = (word) => {
      const m = new RegExp(`^ℹ ${word} (\\d+)$`, "m").exec(output ?? "");
      return m ? Number(m[1]) : null;
    };
    r.passed = count("pass");
    r.failed = count("fail");
    if (r.ok && (r.passed !== step.expectPassed || r.failed !== 0)) {
      r.ok = false;
      r.reason = `${r.passed ?? "no"} of the ${step.expectPassed} expected tests passed, ${r.failed ?? "unknown"} failed`;
    }
  }
  return r;
}

/** Run every gate step in `worktree` (one after another, each to its end). Returns the results. */
export function runGates(worktree, say = () => {}, env = process.env) {
  return GATE_STEPS.map((step) => {
    const { tool, args } = gateCommand(step, env);
    say(`box-green-split: gate ${step.id}: ${tool} ${args.join(" ")} (in ${step.cwd})`);
    const started = Date.now();
    const r = spawnSync(tool, args, {
      cwd: join(worktree, step.cwd),
      env,
      encoding: "utf8",
      timeout: 20 * 60_000,
      maxBuffer: 64 * 1024 * 1024,
    });
    const output = `${r.stdout ?? ""}${r.stderr ?? ""}`;
    if (output.trim()) say(output.trimEnd());
    const exitCode = r.error ? 127 : (r.status ?? 128);
    const result = {
      ...judgeGateRun(step, { exitCode, output }),
      durationMs: Date.now() - started,
    };
    if (r.error) result.reason = `${tool} did not run to its end: ${r.error.message}`;
    say(`box-green-split: gate ${step.id} ${result.ok ? "passed" : `FAILED (${result.reason})`}`);
    return result;
  });
}

/**
 * The gate steps' verdict for a plan from shard 1's `gates.json` (null when absent): RED when one
 * never ran or failed, INVALID (problems) when they ran for another plan or head.
 */
export function judgeGates(plan, doc) {
  const r = { status: "green", problems: [], failures: [], lines: [] };
  const planned = Array.isArray(plan.gates) ? plan.gates : [];
  if (!doc) {
    r.status = "red";
    r.failures.push(`gate steps never ran (no ${GATES_FILE}: shard ${GATE_SHARD}'s run writes it)`);
    return r;
  }
  if (doc.planId !== plan.id)
    r.problems.push(`gate steps ran for plan ${doc.planId}, not ${plan.id}`);
  if (plan.head && doc.head !== plan.head)
    r.problems.push(`gate steps ran at ${doc.head}, the plan is ${plan.head}`);
  const results = Array.isArray(doc.steps) ? doc.steps : [];
  for (const step of planned) {
    const got = results.find((x) => x?.id === step.id);
    if (!got) r.failures.push(`gate ${step.id}: never ran`);
    else if (got.ok !== true || got.exitCode !== 0)
      r.failures.push(`gate ${step.id}: failed (${got.reason ?? `exit ${got.exitCode}`})`);
    else r.lines.push(`gate ${step.id}: passed`);
  }
  if (r.problems.length) r.status = "invalid";
  else if (r.failures.length) r.status = "red";
  return r;
}

// ---------------------------------------------------------------------------------------------
// plan

export function medianWeight(files, weights) {
  const known = files
    .map((f) => weights[f])
    .filter((w) => typeof w === "number")
    .sort((a, b) => a - b);
  return known.length === 0 ? 1 : (known[Math.floor(known.length / 2)] ?? 1);
}

export function planId(plan) {
  const basis = JSON.stringify({
    head: plan.head,
    files: plan.files,
    shards: plan.shards.map((s) => s.files),
    gates: plan.gates ?? null,
  });
  return createHash("sha256").update(basis).digest("hex").slice(0, 16);
}

/** The plan document. `packShards` is test-shards.ts's (injected so this file never imports .ts at load). */
export function buildPlan({ files, weights, count, packShards, worktree, head, mode, source }) {
  if (files.length === 0) throw new Error("no test files to plan");
  if (!Number.isInteger(count) || count < 1)
    throw new Error(`--shards must be a positive integer, not ${count}`);
  const shardCount = Math.min(count, files.length);
  const median = medianWeight(files, weights);
  // packShards gives unweighted files the median of the known weights over the SAME list.
  const packed = packShards(files, weights, shardCount);
  const shards = packed.map((s, i) => ({
    index: i + 1,
    files: [...s].sort(),
    estimatedMs: s.reduce((sum, f) => sum + (weights[f] ?? median), 0),
    unweighted: s.filter((f) => typeof weights[f] !== "number").length,
  }));
  const previousWeights = Object.fromEntries(
    Object.entries(weights).sort(([a], [b]) => (a < b ? -1 : 1)),
  );
  const plan = {
    schema: 1,
    createdAt: new Date().toISOString(),
    worktree,
    head,
    mode,
    source,
    requestedShards: count,
    shardCount,
    medianMs: median,
    files,
    shards,
    overlaps: filterOverlaps(files),
    gates: structuredClone(GATE_STEPS),
    previousWeights,
  };
  plan.id = planId(plan);
  return plan;
}

/** Re-check a plan read from disk: the count check and its id. Returns problems (empty = sound). */
export function verifyPlanDoc(plan) {
  const problems = [];
  if (!plan || !Array.isArray(plan.files) || !Array.isArray(plan.shards))
    return ["not a plan document"];
  const c = checkPlan(
    plan.files,
    plan.shards.map((s) => s.files ?? []),
  );
  if (!c.ok) problems.push(describeCheck(c));
  plan.shards.forEach((s, i) => {
    if (s.index !== i + 1) problems.push(`shard at position ${i + 1} says index ${s.index}`);
  });
  problems.push(...gatePlanProblems(plan));
  if (plan.id !== planId(plan))
    problems.push(
      `plan id ${plan.id} does not match its content (${planId(plan)}): edited by hand?`,
    );
  return problems;
}

// ---------------------------------------------------------------------------------------------
// Worktree claims (one worktree per shard) and the encore.app unlink

export const CLAIM = "services/.encore/box-green-claim.json";
export const LOCK = "services/.encore/box-green-run.lock";

export function readJson(file) {
  return JSON.parse(readFileSync(file, "utf8"));
}

function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
}

/** Claim `worktree` for (plan, shard), or throw if it serves another shard or plan. */
export function claimWorktree(worktree, plan, shard, by) {
  const file = join(worktree, CLAIM);
  mkdirSync(dirname(file), { recursive: true });
  const claim = {
    planId: plan.id,
    shard,
    by,
    worktree: realpathSync(worktree),
    at: new Date().toISOString(),
  };
  try {
    writeFileSync(file, `${JSON.stringify(claim, null, 2)}\n`, { flag: "wx" });
    return claim;
  } catch (e) {
    if (e.code !== "EEXIST") throw e;
  }
  const held = readJson(file);
  if (held.planId !== plan.id || held.shard !== shard)
    throw new Error(
      `worktree ${claim.worktree} is claimed for shard ${held.shard} of plan ${held.planId}; ` +
        `shard ${shard} of plan ${plan.id} needs its own worktree (two shards in one worktree share one test database)`,
    );
  return held;
}

const ID_FIELD = /"id"\s*:\s*"[^"]*"/;
const BLANK_ID = /"id"\s*:\s*""/;

export function blankAppId(text) {
  if (!ID_FIELD.test(text)) throw new Error('encore.app has no "id" field to blank');
  const out = text.replace(ID_FIELD, '"id": ""');
  if (!BLANK_ID.test(out)) throw new Error("encore.app is still linked after blanking");
  return out;
}

/**
 * Take the run lock of a worktree and blank encore.app's id. Returns release(), which restores the
 * original text and drops the lock (idempotent). A stale lock (dead pid) is repaired first.
 */
export function lockAndUnlink(worktree, log = () => {}) {
  const lock = join(worktree, LOCK);
  const appFile = join(worktree, "services/encore.app");
  mkdirSync(dirname(lock), { recursive: true });
  try {
    mkdirSync(lock);
  } catch (e) {
    if (e.code !== "EEXIST") throw e;
    let pid = 0;
    try {
      pid = Number(readFileSync(join(lock, "pid"), "utf8").trim());
    } catch {}
    if (pidAlive(pid))
      throw new Error(`another box-green run (pid ${pid}) is using ${worktree}`, { cause: e });
    const saved = join(lock, "encore.app.original");
    if (existsSync(saved)) {
      writeFileSync(appFile, readFileSync(saved));
      log(`repaired a stale run lock (pid ${pid || "?"}): encore.app restored`);
    }
    rmSync(lock, { recursive: true, force: true });
    mkdirSync(lock);
  }
  writeFileSync(join(lock, "pid"), `${process.pid}\n`);
  const original = readFileSync(appFile, "utf8");
  writeFileSync(join(lock, "encore.app.original"), original);
  writeFileSync(appFile, blankAppId(original));
  let released = false;
  return function release() {
    if (released) return;
    released = true;
    writeFileSync(appFile, original);
    rmSync(lock, { recursive: true, force: true });
  };
}

export function localAppId(worktree) {
  try {
    return readJson(join(worktree, "services/.encore/manifest.json")).local_id || null;
  } catch {
    return null;
  }
}

/** The test DB containers of this app id and namespace among docker names. */
export function testDbNames(names, appId, namespace) {
  if (!appId) return [];
  const prefix = `sqldb-${appId}-test-${namespace}-`;
  return [...new Set(names.filter((n) => n.startsWith(prefix)))].sort();
}

// ---------------------------------------------------------------------------------------------
// merge

/** Path of a Vitest result relative to services/ of the shard's worktree. */
function resultPath(name, servicesDirs) {
  for (const dir of servicesDirs) {
    if (!dir) continue;
    const rel = relative(dir, name).split("\\").join("/");
    if (!rel.startsWith("../") && !isAbsolute(rel)) return rel;
  }
  return name;
}

export function infraSignatures(log) {
  const lower = (log ?? "").toLowerCase();
  return INFRA_SIGNATURES.filter((s) => lower.includes(s));
}

/**
 * One shard's outcome. `json` is the parsed Vitest report (null when absent or unreadable),
 * `meta` the run's meta (null when the shard never ran), `log` its log text.
 */
export function judgeShard({ index, planned, meta, json, jsonError, log }) {
  const r = {
    shard: index,
    status: "green",
    reasons: [],
    planned: planned.length,
    ran: 0,
    neverRan: [],
    unplanned: [],
    failures: {},
    durations: {},
    tests: { passed: 0, failed: 0, skipped: 0 },
    exitCode: meta?.exitCode ?? null,
    worktree: meta?.worktreeRealpath ?? null,
    appId: meta?.localAppId ?? null,
    db: meta?.dbContainer ?? null,
    minutes: meta?.durationMs != null ? Math.round(meta.durationMs / 6000) / 10 : null,
  };
  const signatures = infraSignatures(log);
  if (!meta) {
    r.status = "infra";
    r.reasons.push("no run recorded (meta file missing)");
    r.neverRan = [...planned];
    return r;
  }
  if (!json) {
    r.status = "infra";
    r.reasons.push(
      `no JSON report${jsonError ? ` (${jsonError})` : ""}, exit ${meta.exitCode ?? meta.signal}`,
    );
    if (signatures.length) r.reasons.push(`log: ${signatures.join(", ")}`);
    r.neverRan = [...planned];
    return r;
  }
  const dirs = [meta.servicesDirRealpath, meta.servicesDir];
  const results = new Map();
  for (const tr of json.testResults ?? []) results.set(resultPath(tr.name, dirs), tr);
  const plannedSet = new Set(planned);
  for (const f of planned) if (!results.has(f)) r.neverRan.push(f);
  for (const [file, tr] of results) {
    if (!plannedSet.has(file)) r.unplanned.push(file);
    else r.ran++;
    const failing = [];
    for (const a of tr.assertionResults ?? []) {
      if (a.status === "passed") r.tests.passed++;
      else if (a.status === "failed") {
        r.tests.failed++;
        failing.push(a.fullName || a.title);
      } else r.tests.skipped++;
    }
    if (tr.status === "failed" && failing.length === 0)
      failing.push(`(file failed: ${(tr.message || "no tests ran").split("\n")[0].slice(0, 200)})`);
    if (failing.length) r.failures[file] = failing;
    if (plannedSet.has(file) && typeof tr.startTime === "number" && typeof tr.endTime === "number")
      r.durations[file] = Math.max(0, tr.endTime - tr.startTime);
  }
  const failed = Object.keys(r.failures).length > 0;
  if (r.neverRan.length) r.reasons.push(`${r.neverRan.length} planned file(s) never ran`);
  if (failed) r.reasons.push(`${Object.keys(r.failures).length} file(s) with failures`);
  if (r.unplanned.length)
    r.reasons.push(`${r.unplanned.length} unplanned file(s) also ran (filter overlap)`);
  if (meta.exitCode !== 0) {
    if (signatures.length) {
      r.status = "infra";
      r.reasons.push(`exit ${meta.exitCode ?? meta.signal}; log: ${signatures.join(", ")}`);
    } else {
      r.status = "red";
      if (!failed && !r.neverRan.length)
        r.reasons.push(
          `exit ${meta.exitCode ?? meta.signal} without a failing test in the report (see the log)`,
        );
    }
  } else if (failed || r.neverRan.length) r.status = "red";
  return r;
}

/** Isolation problems across shards (each one makes the verdict INVALID). */
export function isolationProblems(plan, metas) {
  const problems = [];
  const byWorktree = new Map();
  const byDb = new Map();
  metas.forEach((m, i) => {
    const shard = i + 1;
    if (!m) return;
    if (m.planId !== plan.id)
      problems.push(`shard ${shard}: ran for plan ${m.planId}, not ${plan.id}`);
    if (m.shard !== shard) problems.push(`shard ${shard}: its meta says shard ${m.shard}`);
    if (plan.head && m.head !== plan.head)
      problems.push(`shard ${shard}: ran at ${m.head}, the plan is ${plan.head}`);
    if (!m.worktreeRealpath) problems.push(`shard ${shard}: no worktree recorded`);
    else byWorktree.set(m.worktreeRealpath, [...(byWorktree.get(m.worktreeRealpath) ?? []), shard]);
    if (m.dbContainer) byDb.set(m.dbContainer, [...(byDb.get(m.dbContainer) ?? []), shard]);
    if (m.localAppId && m.dbContainer && !m.dbContainer.startsWith(`sqldb-${m.localAppId}-test-`))
      problems.push(`shard ${shard}: DB ${m.dbContainer} is not of its app id ${m.localAppId}`);
  });
  for (const [w, s] of byWorktree)
    if (s.length > 1) problems.push(`shards ${s.join(", ")} share worktree ${w}`);
  for (const [d, s] of byDb)
    if (s.length > 1) problems.push(`shards ${s.join(", ")} share test database ${d}`);
  return problems;
}

export function verdictOf({ planProblems, isolation, shards, metas, gates }) {
  const invalid = [...planProblems, ...isolation];
  // The gate steps' verdict (judgeGates) is part of every verdict: none given proves nothing.
  if (!gates) invalid.push("no gate-step verdict given");
  else invalid.push(...gates.problems);
  const infra = shards.filter((s) => s.status === "infra").map((s) => s.shard);
  // A shard that ran without a known test database cannot show isolation: INVALID, unless it is
  // already an infra shard (it is rerun anyway).
  metas.forEach((m, i) => {
    const s = shards[i];
    if (m && !m.dbContainer && s.status !== "infra")
      invalid.push(
        `shard ${i + 1}: no test database name recorded (${(m.dbContainers ?? []).length} candidates)`,
      );
  });
  if (invalid.length) return { verdict: "INVALID", problems: invalid, rerun: infra };
  if (infra.length) return { verdict: "INFRA", problems: [], rerun: infra };
  if (shards.some((s) => s.status === "red") || gates.status === "red")
    return { verdict: "RED", problems: [], rerun: [] };
  return { verdict: "GREEN", problems: [], rerun: [] };
}

/** weights.next.json: the previous weights, refreshed with this run's measurements (100 ms grain). */
export function nextWeights(plan, shards, source) {
  const files = { ...plan.previousWeights };
  // A full-suite plan knows every file: weights of files that are gone are dropped.
  if (plan.mode === "full")
    for (const f of Object.keys(files)) if (!plan.files.includes(f)) delete files[f];
  let measured = 0;
  for (const s of shards)
    for (const [f, ms] of Object.entries(s.durations)) {
      files[f] = Math.max(100, Math.round(ms / 100) * 100);
      measured++;
    }
  const sorted = Object.fromEntries(Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1)));
  return { doc: { source, unit: "ms", files: sorted }, measured };
}

function shardLine(s, total) {
  const word = s.status.toUpperCase().padEnd(5);
  const t = s.tests;
  return (
    `shard ${s.shard}/${total} ${word} files ${s.ran}/${s.planned} ran, tests ${t.passed} passed ${t.failed} failed ${t.skipped} skipped` +
    `${s.minutes != null ? `, ${s.minutes} min` : ""}, exit ${s.exitCode ?? "-"}, db ${s.db ?? "-"}, worktree ${s.worktree ?? "-"}` +
    `${s.reasons.length ? ` — ${s.reasons.join("; ")}` : ""}`
  );
}

export function mergeResults(plan, outDir) {
  const planProblems = verifyPlanDoc(plan);
  const metas = [];
  const shards = plan.shards.map((s) => {
    const read = (name) => {
      try {
        return readFileSync(join(outDir, name), "utf8");
      } catch {
        return null;
      }
    };
    const metaText = read(`shard-${s.index}.meta.json`);
    let meta = null;
    try {
      meta = metaText ? JSON.parse(metaText) : null;
    } catch {}
    // A meta left by an interrupted run without an exit code is not a finished run.
    if (meta && meta.exitCode === undefined && meta.signal === undefined) meta = null;
    metas.push(meta);
    const jsonText = read(`shard-${s.index}.json`);
    let json = null;
    let jsonError;
    if (jsonText == null) jsonError = "file missing";
    else
      try {
        json = JSON.parse(jsonText);
      } catch (e) {
        jsonError = `unreadable: ${e.message}`;
      }
    // A report older than this run's start belongs to an earlier run.
    if (
      json &&
      meta?.startedAt &&
      typeof json.startTime === "number" &&
      json.startTime < Date.parse(meta.startedAt) - 1000
    ) {
      json = null;
      jsonError = "the report predates this run";
    }
    return judgeShard({
      index: s.index,
      planned: s.files,
      meta,
      json,
      jsonError,
      log: read(`shard-${s.index}.log`),
    });
  });
  const isolation = isolationProblems(plan, metas);
  let gatesDoc = null;
  try {
    gatesDoc = JSON.parse(readFileSync(join(outDir, GATES_FILE), "utf8"));
  } catch {}
  const gates = judgeGates(plan, gatesDoc);
  const v = verdictOf({ planProblems, isolation, shards, metas, gates });
  const lines = shards.map((s) => shardLine(s, plan.shards.length));
  lines.push(...gates.lines, ...gates.failures);
  const plannedRan = shards.reduce((n, s) => n + s.ran, 0);
  lines.push(
    `accounting: ${plannedRan} of ${plan.files.length} planned files have a result in their own shard`,
  );
  if (v.verdict === "GREEN")
    lines.push(`GREEN: ${plan.files.length} files in ${plan.shards.length} shards, all passed`);
  else if (v.verdict === "INVALID") {
    lines.push("INVALID: this run proves nothing");
    for (const p of v.problems) lines.push(`  ${p}`);
  } else if (v.verdict === "INFRA") {
    lines.push(`INFRA: rerun alone shard(s) ${v.rerun.join(", ")}`);
    for (const s of shards.filter((x) => x.status === "infra"))
      lines.push(`  shard ${s.shard}: ${s.reasons.join("; ")}`);
  } else lines.push("RED:");
  if (v.verdict !== "GREEN")
    for (const s of shards) {
      for (const [f, names] of Object.entries(s.failures)) {
        lines.push(
          `  ${f}${s.unplanned.includes(f) ? ` (ran in shard ${s.shard}, unplanned)` : ""}`,
        );
        for (const n of names) lines.push(`    ✗ ${n}`);
      }
      if (s.status !== "infra")
        for (const f of s.neverRan) lines.push(`  ${f}\n    ✗ file never ran (shard ${s.shard})`);
    }
  const { doc, measured } = nextWeights(
    plan,
    shards,
    `box-green-split merge of plan ${plan.id} at ${plan.head ?? "?"} (${new Date().toISOString().slice(0, 10)})`,
  );
  lines.push(
    `weights: ${measured} files measured → weights.next.json (${Object.keys(doc.files).length} files)`,
  );
  return {
    verdict: v.verdict,
    problems: v.problems,
    rerun: v.rerun,
    shards,
    gates,
    lines,
    weights: doc,
  };
}

// ---------------------------------------------------------------------------------------------
// CLI

export function parseArgs(argv) {
  const [command, ...rest] = argv;
  const opts = {};
  const passthrough = [];
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a === "--") {
      passthrough.push(...rest.slice(i + 1));
      break;
    }
    if (!a.startsWith("--")) throw new Error(`unexpected argument ${a}`);
    const eq = a.indexOf("=");
    if (eq > 0) opts[a.slice(2, eq)] = a.slice(eq + 1);
    else if (["force"].includes(a.slice(2))) opts[a.slice(2)] = true;
    else {
      if (i + 1 >= rest.length) throw new Error(`${a} needs a value`);
      opts[a.slice(2)] = rest[++i];
    }
  }
  return { command, opts, passthrough };
}

function need(opts, name) {
  if (opts[name] === undefined || opts[name] === "") throw new Error(`--${name} is required`);
  return opts[name];
}

function gitHead(dir) {
  const r = spawnSync("git", ["-C", dir, "rev-parse", "HEAD"], { encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : null;
}

async function cmdPlan(opts) {
  const worktree = resolve(need(opts, "worktree"));
  const servicesDir = join(worktree, "services");
  const count = Number(need(opts, "shards"));
  let files;
  let mode = "full";
  let source = `every *.test.ts under ${servicesDir}`;
  if (opts["files-from"]) {
    const parsed = parseFileList(readFileSync(opts["files-from"], "utf8"));
    for (const d of parsed.duplicates)
      console.error(`note: ${d} is listed more than once in ${opts["files-from"]}; planned once`);
    const absent = parsed.files.filter((f) => !existsSync(join(servicesDir, f)));
    if (absent.length) {
      console.error(
        `these listed files do not exist under ${servicesDir}:\n  ${absent.join("\n  ")}`,
      );
      return 1;
    }
    files = parsed.files;
    mode = "files-from";
    source = resolve(opts["files-from"]);
  } else files = listTestFiles(servicesDir);
  const { loadWeights, packShards } = await import(join(servicesDir, "scripts/test-shards.ts"));
  const weights = loadWeights(join(servicesDir, "scripts/test-weights.json"));
  const plan = buildPlan({
    files,
    weights,
    count,
    packShards,
    worktree,
    head: gitHead(worktree),
    mode,
    source,
  });
  const check = checkPlan(
    files,
    plan.shards.map((s) => s.files),
  );
  console.log(describeCheck(check));
  if (!check.ok) return 1;
  if (plan.shardCount < count)
    console.log(`note: ${files.length} files, so ${plan.shardCount} shards, not ${count}`);
  for (const s of plan.shards)
    console.log(
      `shard ${s.index}/${plan.shardCount}: ${s.files.length} files, about ${(s.estimatedMs / 60000).toFixed(1)} min (${s.unweighted} at the median ${plan.medianMs} ms)`,
    );
  console.log(
    `gate steps (shard ${GATE_SHARD} runs them): ${plan.gates.map((g) => g.id).join(", ")}`,
  );
  for (const o of plan.overlaps)
    console.log(
      `note: Vitest's filter ${o.filter} also selects ${o.also} (it runs twice; merge counts it from its own shard)`,
    );
  const out = resolve(opts.out ?? "plan.json");
  writeFileSync(out, `${JSON.stringify(plan, null, 2)}\n`);
  console.log(`plan ${plan.id} at ${plan.head ?? "(no git head)"} → ${out}`);
  return 0;
}

function loadPlan(file) {
  const plan = readJson(file);
  const problems = verifyPlanDoc(plan);
  if (problems.length) throw new Error(`the plan ${file} is not sound:\n${problems.join("\n")}`);
  return plan;
}

function cmdPrepare(opts) {
  const plan = loadPlan(need(opts, "plan"));
  const base = resolve(need(opts, "base"));
  const dir = resolve(need(opts, "dir"));
  const r = spawnSync(
    "git",
    ["-C", base, "rev-parse", "--verify", `${need(opts, "sha")}^{commit}`],
    { encoding: "utf8" },
  );
  if (r.status !== 0) throw new Error(`cannot resolve --sha ${opts.sha} in ${base}`);
  const sha = r.stdout.trim();
  if (plan.head && plan.head !== sha)
    throw new Error(`--sha is ${sha}, but the plan was made at ${plan.head}`);
  mkdirSync(dir, { recursive: true });
  const record = join(dir, "worktrees.json");
  const doc = existsSync(record) ? readJson(record) : { planId: plan.id, sha, base, created: [] };
  if (doc.planId !== plan.id)
    throw new Error(`${record} belongs to plan ${doc.planId}; use another --dir`);
  const save = () => writeFileSync(record, `${JSON.stringify(doc, null, 2)}\n`);
  const pnpm = process.env.BOX_GREEN_PNPM ?? "pnpm";
  for (const s of plan.shards) {
    const w = join(dir, `shard-${s.index}`);
    if (existsSync(w))
      throw new Error(`${w} already exists; prepare never reuses a folder (cleanup first)`);
    const add = spawnSync("git", ["-C", base, "worktree", "add", "--detach", w, sha], {
      stdio: "inherit",
    });
    if (add.status !== 0) throw new Error(`git worktree add ${w} failed`);
    const real = realpathSync(w);
    if (doc.created.some((c) => c.realpath === real))
      throw new Error(`${real} is already a shard's worktree`);
    doc.created.push({ shard: s.index, path: w, realpath: real });
    save();
    claimWorktree(w, plan, s.index, "prepare");
    console.log(`shard ${s.index}: ${w}: installing`);
    const inst = spawnSync(pnpm, ["install", "--frozen-lockfile", "--prefer-offline"], {
      cwd: w,
      stdio: "inherit",
    });
    if (inst.status !== 0) throw new Error(`pnpm install failed in ${w}`);
  }
  const reals = doc.created.map((c) => c.realpath);
  if (new Set(reals).size !== reals.length) throw new Error("two shards resolve to one worktree");
  console.log(`${doc.created.length} worktrees at ${sha} → ${record}`);
  for (const c of doc.created) console.log(`  shard ${c.shard}: ${c.path}`);
  return 0;
}

function dockerNames() {
  const r = spawnSync(
    process.env.BOX_GREEN_DOCKER ?? "docker",
    ["ps", "-a", "--format", "{{.Names}}"],
    { encoding: "utf8" },
  );
  return r.status === 0
    ? r.stdout
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
}

async function cmdRun(opts, passthrough) {
  const planFile = resolve(need(opts, "plan"));
  const plan = loadPlan(planFile);
  const index = Number(need(opts, "shard"));
  const shard = plan.shards.find((s) => s.index === index);
  if (!shard) throw new Error(`the plan has no shard ${opts.shard} (1..${plan.shards.length})`);
  if (shard.files.length === 0)
    throw new Error("refusing an empty shard: encore test with no files runs the whole suite");
  const worktree = resolve(need(opts, "worktree"));
  const real = realpathSync(worktree);
  const servicesDir = join(worktree, "services");
  const outDir = resolve(need(opts, "out"));
  mkdirSync(outDir, { recursive: true });
  const head = gitHead(worktree);
  if (plan.head && head !== plan.head)
    throw new Error(`${worktree} is at ${head}, the plan is at ${plan.head}`);
  const absent = shard.files.filter((f) => !existsSync(join(servicesDir, f)));
  if (absent.length) throw new Error(`missing in ${servicesDir}:\n  ${absent.join("\n  ")}`);
  // One worktree per shard: the claim refuses another shard; the lock refuses a concurrent run.
  claimWorktree(worktree, plan, index, "run");
  // Another shard of this plan already recorded this worktree? (a claim can be deleted by hand)
  for (const s of plan.shards) {
    if (s.index === index) continue;
    try {
      const m = readJson(join(outDir, `shard-${s.index}.meta.json`));
      if (m.worktreeRealpath === real)
        throw new Error(
          `shard ${s.index} already ran in ${real}; shard ${index} needs its own worktree`,
        );
    } catch (e) {
      if (!(e instanceof SyntaxError) && e.code !== "ENOENT") throw e;
    }
  }
  const jsonFile = join(outDir, `shard-${index}.json`);
  const logFile = join(outDir, `shard-${index}.log`);
  const metaFile = join(outDir, `shard-${index}.meta.json`);
  const gatesFile = join(outDir, GATES_FILE);
  for (const f of [jsonFile, metaFile]) rmSync(f, { force: true });
  if (index === GATE_SHARD) rmSync(gatesFile, { force: true });
  const log = createWriteStream(logFile);
  const say = (line) => {
    console.log(line);
    log.write(`${line}\n`);
  };
  // The gate steps (GATE_STEPS), in this shard's worktree before the Encore suite.
  let gatesOk = true;
  if (index === GATE_SHARD) {
    const steps = runGates(worktree, say);
    gatesOk = steps.every((s) => s.ok);
    const doc = {
      schema: 1,
      planId: plan.id,
      head,
      shard: index,
      endedAt: new Date().toISOString(),
      steps,
    };
    writeFileSync(gatesFile, `${JSON.stringify(doc, null, 2)}\n`);
  }
  const release = lockAndUnlink(worktree, say);
  const onExit = () => release();
  process.on("exit", onExit);
  const encore = process.env.BOX_GREEN_ENCORE ?? "encore";
  const nsScript = join(worktree, ".github/actions/encore-cli/own-namespace.sh");
  let namespace = "default";
  const meta = {
    schema: 1,
    planId: plan.id,
    shard: index,
    head,
    worktree,
    worktreeRealpath: real,
    servicesDir,
    servicesDirRealpath: realpathSync(servicesDir),
    files: shard.files.length,
    startedAt: new Date().toISOString(),
  };
  writeFileSync(metaFile, `${JSON.stringify(meta, null, 2)}\n`);
  let child;
  let stopping = null;
  const forward = (sig) => {
    stopping = sig;
    if (child && child.exitCode === null) child.kill(sig);
  };
  for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(sig, forward);
  const before = dockerNames();
  const seen = new Set();
  let poll;
  try {
    if (opts.namespace) {
      const r = spawnSync("bash", [nsScript, "start", opts.namespace, "."], {
        cwd: servicesDir,
        encoding: "utf8",
      });
      say(r.stdout.trim());
      if (r.status !== 0) throw new Error(`own-namespace.sh start failed: ${r.stderr}`);
      namespace = readFileSync(join(servicesDir, ".encore/job-namespace"), "utf8").trim();
    }
    const args = [
      "test",
      ...shard.files,
      "--maxWorkers=2",
      "--reporter=default",
      "--reporter=json",
      `--outputFile=${jsonFile}`,
      ...passthrough,
    ];
    meta.command = `${encore} ${args.join(" ")}`;
    meta.namespace = namespace;
    say(
      `box-green-split: shard ${index}/${plan.shards.length}, ${shard.files.length} files, worktree ${real}, namespace ${namespace}`,
    );
    const env = { ...process.env, npm_config_confirm_modules_purge: "false" };
    // CI's timeouts (services/scripts/test.mjs) for the same strength of evidence as backend.yml.
    env.CI ??= "true";
    for (const k of ["ENCORE_APP", "ENCORE_APP_ID", "VITEST_SHARD"]) delete env[k];
    const watch = () => {
      for (const n of testDbNames(dockerNames(), localAppId(worktree), namespace)) seen.add(n);
    };
    watch();
    poll = setInterval(watch, 5000);
    const started = Date.now();
    const result = await new Promise((done) => {
      child = spawn(encore, args, { cwd: servicesDir, env, stdio: ["ignore", "pipe", "pipe"] });
      child.stdout.on("data", (d) => {
        process.stdout.write(d);
        log.write(d);
      });
      child.stderr.on("data", (d) => {
        process.stderr.write(d);
        log.write(d);
      });
      child.on("error", (e) => {
        log.write(`box-green-split: could not start ${encore}: ${e.message}\n`);
        done({ code: 127, signal: null });
      });
      child.on("close", (code, signal) => done({ code, signal }));
    });
    clearInterval(poll);
    watch();
    meta.exitCode = result.code ?? (result.signal || stopping ? 128 : 1);
    meta.signal = result.signal ?? stopping ?? null;
    meta.durationMs = Date.now() - started;
  } catch (e) {
    clearInterval(poll);
    say(`box-green-split: ${e.message}`);
    meta.exitCode = 1;
    meta.signal = stopping;
    meta.error = e.message;
  } finally {
    if (opts.namespace) {
      const r = spawnSync("bash", [nsScript, "stop", "."], { cwd: servicesDir, encoding: "utf8" });
      say(r.stdout.trim());
    }
    release();
    meta.encoreAppRestored = true;
    meta.endedAt = new Date().toISOString();
    meta.localAppId = localAppId(worktree);
    meta.dbContainers = [...seen].sort();
    // The test DB: the single container of this worktree's app id and namespace.
    meta.dbContainer = meta.dbContainers.length === 1 ? meta.dbContainers[0] : null;
    meta.newSqlContainers = dockerNames().filter(
      (n) => n.startsWith("sqldb-") && !before.includes(n),
    );
    if (!meta.dbContainer)
      say(
        `box-green-split: no single test database seen (${meta.dbContainers.length} candidates): merge will not count this shard as isolated`,
      );
    writeFileSync(metaFile, `${JSON.stringify(meta, null, 2)}\n`);
    say(
      `box-green-split: shard ${index} exit ${meta.exitCode}, db ${meta.dbContainer ?? "-"}, encore.app restored`,
    );
    await new Promise((r) => log.end(r));
  }
  return meta.exitCode === 0 && gatesOk ? 0 : 1;
}

function cmdMerge(opts) {
  const plan = readJson(need(opts, "plan"));
  const outDir = resolve(need(opts, "out"));
  const m = mergeResults(plan, outDir);
  for (const l of m.lines) console.log(l);
  writeFileSync(join(outDir, "weights.next.json"), `${JSON.stringify(m.weights, null, 2)}\n`);
  writeFileSync(
    join(outDir, "merge.json"),
    `${JSON.stringify({ planId: plan.id, head: plan.head, verdict: m.verdict, problems: m.problems, rerun: m.rerun, gates: m.gates, shards: m.shards }, null, 2)}\n`,
  );
  return VERDICT_EXIT[m.verdict];
}

function cmdCleanup(opts) {
  const dir = resolve(need(opts, "dir"));
  const record = join(dir, "worktrees.json");
  const doc = readJson(record);
  let failed = 0;
  // The test databases of these worktrees (exact names recorded by run, of the same worktree).
  if (opts.out) {
    for (const c of doc.created) {
      try {
        const m = readJson(join(resolve(opts.out), `shard-${c.shard}.meta.json`));
        if (
          m.worktreeRealpath === c.realpath &&
          m.dbContainer &&
          m.dbContainer.startsWith(`sqldb-${m.localAppId}-test-`)
        ) {
          const r = spawnSync(
            process.env.BOX_GREEN_DOCKER ?? "docker",
            ["rm", "-f", "--volumes", m.dbContainer],
            { encoding: "utf8" },
          );
          console.log(
            `shard ${c.shard}: ${r.status === 0 ? "removed" : "could not remove"} ${m.dbContainer}`,
          );
        }
      } catch {}
    }
  }
  const remaining = [];
  for (const c of doc.created) {
    if (!existsSync(c.path)) continue;
    let claim = null;
    try {
      claim = readJson(join(c.path, CLAIM));
    } catch {}
    if (
      !claim ||
      claim.planId !== doc.planId ||
      claim.by !== "prepare" ||
      realpathSync(c.path) !== c.realpath
    ) {
      console.error(`shard ${c.shard}: ${c.path} does not carry this prepare's claim; left alone`);
      remaining.push(c);
      failed++;
      continue;
    }
    if (existsSync(join(c.path, LOCK))) {
      console.error(
        `shard ${c.shard}: ${c.path} has a run lock (running, or killed: rerun to repair encore.app); left alone`,
      );
      remaining.push(c);
      failed++;
      continue;
    }
    const args = ["-C", doc.base, "worktree", "remove", ...(opts.force ? ["--force"] : []), c.path];
    const r = spawnSync("git", args, { encoding: "utf8" });
    if (r.status === 0) console.log(`shard ${c.shard}: removed ${c.path}`);
    else {
      console.error(
        `shard ${c.shard}: git worktree remove ${c.path} failed: ${r.stderr.trim()} (--force removes it with its changes)`,
      );
      remaining.push(c);
      failed++;
    }
  }
  doc.created = remaining;
  writeFileSync(record, `${JSON.stringify(doc, null, 2)}\n`);
  return failed ? 1 : 0;
}

async function main(argv) {
  const { command, opts, passthrough } = parseArgs(argv);
  switch (command) {
    case "plan":
      return cmdPlan(opts);
    case "prepare":
      return cmdPrepare(opts);
    case "run":
      return cmdRun(opts, passthrough);
    case "merge":
      return cmdMerge(opts);
    case "cleanup":
      return cmdCleanup(opts);
    default:
      console.error(
        "usage: box-green-split.mjs plan|prepare|run|merge|cleanup … (see the header of this file)",
      );
      return 2;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (e) => {
      console.error(`box-green-split: ${e.message}`);
      process.exit(1);
    },
  );
}
