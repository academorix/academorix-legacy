#!/usr/bin/env node
/*
 * The local pre-push gate (lefthook.yml). CI is the full gate: backend.yml runs every Encore test
 * over its shards and ci.yml runs `verify`. Locally a push checks only what it changes:
 *
 *   1. typecheck of the affected workspaces (turbo --affected);
 *   2. the unit tests of the affected workspaces, the Encore suite left out;
 *   3. the Encore test files of the services the push changes (and any test file it changes),
 *      up to PRE_PUSH_ENCORE_MAX files (default 20); above that, CI runs them.
 *
 * "What the push changes" is `git diff <base> <pushed sha>`. <base> is the merge-base with the remote
 * sha git is about to replace (lefthook hands the hook's stdin over: `--stdin`); for a new branch, the
 * merge-base with @{push}, origin/<branch>, origin/integrate/launch, then origin/main. turbo gets the
 * same range (TURBO_SCM_BASE / TURBO_SCM_HEAD): with turbo's default base (`main`) a branch of
 * integrate/launch, hundreds of commits from main, ran every package's tests on every push. A push
 * that changes nothing a workspace depends on (docs, .github) runs no typecheck and no test; with
 * no base at all the hook checks nothing and leaves it to CI.
 *
 *   FULL_TESTS=1 git push              the old hook: typecheck + every test of the affected workspaces
 *                                      (the whole Encore suite when the backend is affected)
 *   node ci/scripts/pre-push.mjs --dry-run [--base <rev>]   print the plan, run nothing
 *
 * One heavy job at a time: when the shared lock script exists (HEAVY_SH, default below), the run
 * takes the lock through it. Re-entrant, so a wrapped push (`heavy.sh git push`) and a bare
 * `git push` both work: the lock counts as held when HEAVY_LOCK_HELD=1 is set (a heavy.sh that
 * exports it to its command) or when any ancestor process is heavy.sh (one that doesn't). Waiting
 * for a lock our own parent holds would never end.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_HEAVY =
  "/private/tmp/claude-501/-Users-akouta-Projects-figentra-products-academorix-legacy/5fabe35d-155b-4f12-9b4b-220391203f4a/scratchpad/heavy.sh";
const FALLBACK_BASES = ["origin/integrate/launch", "origin/main"];
const ZERO = /^0+$/;

/** The lines git hands a pre-push hook: `<local ref> <local sha> <remote ref> <remote sha>`. */
export function parsePushRefs(text) {
  return (text ?? "")
    .split("\n")
    .map((l) => l.trim().split(/\s+/))
    .filter((f) => f.length === 4)
    .map(([localRef, localSha, remoteRef, remoteSha]) => ({
      localRef,
      localSha,
      remoteRef,
      remoteSha,
    }));
}

/**
 * Which Encore test files a change set should run locally.
 * @param {string[]} changed repo-relative paths (forward slashes)
 * @param {{ serviceOf: (servicesPath: string) => string | null,
 *           testsIn: (serviceDir: string) => string[],
 *           exists: (servicesPath: string) => boolean,
 *           max: number }} io paths below are relative to services/
 * @returns {{ files: string[], services: string[], shared: string[], deferred: number, reason: string | null }}
 */
export function planEncoreTests(changed, io) {
  const services = new Set();
  const direct = new Set();
  const shared = new Set();
  for (const file of changed) {
    if (!file.startsWith("services/")) continue;
    const rel = file.slice("services/".length);
    if (rel.endsWith(".md")) continue; // notes and AGENTS.md change no test outcome
    if (rel.endsWith(".test.ts") && io.exists(rel)) direct.add(rel);
    const service = io.serviceOf(rel);
    if (service) services.add(service);
    else if (!rel.endsWith(".test.ts")) shared.add(rel.split("/").slice(0, 2).join("/"));
  }
  const all = new Set(direct);
  for (const s of services) for (const t of io.testsIn(s)) all.add(t);
  const sorted = (set) => [...set].sort();
  const base = { services: sorted(services), shared: sorted(shared) };
  if (all.size <= io.max) return { ...base, files: sorted(all), deferred: 0, reason: null };
  if (direct.size > 0 && direct.size <= io.max)
    return {
      ...base,
      files: sorted(direct),
      deferred: all.size - direct.size,
      reason: `the changed services have ${all.size} test files (over ${io.max}), so only the ${direct.size} changed test file(s) run here`,
    };
  return {
    ...base,
    files: [],
    deferred: all.size,
    reason: `${all.size} Encore test files touched (over ${io.max})`,
  };
}

/** The nearest directory (relative to services/) holding an encore.service.ts, or null. */
export function serviceOfFactory(servicesDir) {
  const cache = new Map();
  return (rel) => {
    let dir = posix.dirname(rel);
    while (dir && dir !== ".") {
      if (!cache.has(dir)) cache.set(dir, existsSync(join(servicesDir, dir, "encore.service.ts")));
      if (cache.get(dir)) return dir;
      dir = posix.dirname(dir);
    }
    return null;
  };
}

export function testsInFactory(servicesDir) {
  const walk = (dir) => {
    const abs = join(servicesDir, dir);
    if (!existsSync(abs)) return [];
    return readdirSync(abs, { withFileTypes: true }).flatMap((e) => {
      if (e.name === "node_modules" || e.name.startsWith(".")) return [];
      const rel = `${dir}/${e.name}`;
      if (e.isDirectory()) return walk(rel);
      return e.name.endsWith(".test.ts") ? [rel] : [];
    });
  };
  return walk;
}

function git(args, cwd) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : null;
}

/**
 * The range a push adds: { ref, base, head } (base = a merge-base), `{ deleteOnly: true }` when the
 * push only deletes refs, or null when no base can be found.
 */
export function pushRange(cwd, { refs = [], explicit } = {}) {
  const has = (rev) => Boolean(git(["rev-parse", "--verify", "--quiet", `${rev}^{commit}`], cwd));
  const updates = refs.filter((r) => !ZERO.test(r.localSha));
  if (refs.length > 0 && updates.length === 0) return { deleteOnly: true };
  const headSha = git(["rev-parse", "HEAD"], cwd);
  const pushed = updates.find((r) => r.localSha === headSha) ?? updates[0];
  const head = pushed?.localSha ?? "HEAD";
  const candidates = [];
  if (explicit) candidates.push(explicit);
  else {
    if (pushed && !ZERO.test(pushed.remoteSha)) candidates.push(pushed.remoteSha);
    const branch = pushed?.localRef?.startsWith("refs/heads/")
      ? pushed.localRef.slice("refs/heads/".length)
      : git(["rev-parse", "--abbrev-ref", "HEAD"], cwd);
    candidates.push(branch && branch !== "HEAD" ? `${branch}@{push}` : "@{push}");
    if (branch && branch !== "HEAD") candidates.push(`origin/${branch}`);
    candidates.push(...FALLBACK_BASES);
  }
  for (const ref of candidates) {
    if (!has(ref)) continue;
    const base = git(["merge-base", ref, head], cwd);
    if (base) return { ref, base, head };
  }
  return null;
}

/** Workspaces turbo would run `task` in for this range, or null if turbo could not say. */
function affected(repo, env, task, extra = []) {
  const r = spawnSync(
    "pnpm",
    ["exec", "turbo", "run", task, "--affected", ...extra, "--dry=json"],
    {
      cwd: repo,
      env,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    },
  );
  if (r.status !== 0) return null;
  try {
    const tasks = JSON.parse(r.stdout.slice(r.stdout.indexOf("{"))).tasks ?? [];
    return [...new Set(tasks.filter((t) => t.task === task).map((t) => t.package))].sort();
  } catch {
    return null;
  }
}

/** True when a parent process is the lock script (it holds the lock; waiting again would deadlock). */
export function insideHeavy(env = process.env, startPid = process.ppid) {
  if (env.HEAVY_LOCK_HELD === "1") return true;
  let pid = startPid;
  for (let i = 0; i < 30 && pid > 1; i++) {
    const r = spawnSync("ps", ["-ww", "-o", "ppid=,command=", "-p", String(pid)], {
      encoding: "utf8",
    });
    // trim(): ps ends with a newline, and without the m flag `$` matches only at the very end.
    const m = /^(\d+)\s+(.*)$/s.exec((r.stdout ?? "").trim());
    if (!m) return false;
    if (m[2].includes("heavy.sh")) return true;
    pid = Number(m[1]);
  }
  return false;
}

function run(cmd, args, opts = {}) {
  console.log(`\n▶ ${cmd} ${args.join(" ")}`);
  const r = spawnSync(cmd, args, { stdio: "inherit", ...opts });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

function main() {
  const repo = join(dirname(fileURLToPath(import.meta.url)), "../..");
  const argv = process.argv.slice(2);
  const dry = argv.includes("--dry-run");
  const baseArg = argv.includes("--base") ? argv[argv.indexOf("--base") + 1] : undefined;
  // git writes the pushed refs to the hook's stdin; lefthook passes them on (use_stdin). Read them
  // once, before the lock re-runs this script, and hand them over in the environment.
  let refsText = process.env.PRE_PUSH_REFS;
  if (refsText === undefined && argv.includes("--stdin") && !process.stdin.isTTY) {
    try {
      refsText = readFileSync(0, "utf8");
    } catch {
      refsText = "";
    }
  }
  const full = Boolean(process.env.FULL_TESTS) && process.env.FULL_TESTS !== "0";

  const heavy = process.env.HEAVY_SH ?? DEFAULT_HEAVY;
  if (!dry && !process.env.PRE_PUSH_IN_HEAVY && existsSync(heavy) && !insideHeavy()) {
    console.log(`pre-push: waiting for the shared heavy-job lock (${heavy})`);
    const r = spawnSync("sh", [heavy, process.execPath, fileURLToPath(import.meta.url), ...argv], {
      stdio: "inherit",
      env: {
        ...process.env,
        // Not HEAVY_LOCK_HELD: that would tell heavy.sh the lock is already ours.
        PRE_PUSH_IN_HEAVY: "1",
        PRE_PUSH_REFS: refsText ?? "",
      },
    });
    process.exit(r.status ?? 1);
  }

  if (full) {
    console.log("pre-push: FULL_TESTS set — typecheck and every test of the affected workspaces");
    if (dry) return;
    run("pnpm", ["exec", "turbo", "run", "typecheck", "--affected"], { cwd: repo });
    run("pnpm", ["exec", "turbo", "run", "test", "--affected"], { cwd: repo });
    return;
  }

  const found = pushRange(repo, { refs: parsePushRefs(refsText), explicit: baseArg });
  if (found?.deleteOnly) {
    console.log("pre-push: the push only deletes refs; nothing to check");
    return;
  }
  if (!found) {
    console.log(
      "pre-push: no base to compare with (no remote ref, @{push} or origin/integrate/launch)",
    );
    console.log("pre-push: nothing checked here; CI runs the full gate");
    return;
  }
  const env = { ...process.env, TURBO_SCM_BASE: found.base, TURBO_SCM_HEAD: found.head };
  const changed = (git(["diff", "--name-only", found.base, found.head], repo) ?? "")
    .split("\n")
    .filter(Boolean);
  console.log(
    `pre-push: ${changed.length} files changed since ${found.ref} (merge-base ${found.base.slice(0, 9)})`,
  );

  const servicesDir = join(repo, "services");
  const max = Number(process.env.PRE_PUSH_ENCORE_MAX ?? 20);
  const plan = planEncoreTests(changed, {
    serviceOf: serviceOfFactory(servicesDir),
    testsIn: testsInFactory(servicesDir),
    exists: (rel) => existsSync(join(servicesDir, rel)),
    max,
  });
  if (plan.services.length) console.log(`Encore services changed: ${plan.services.join(", ")}`);
  if (plan.shared.length)
    console.log(`Shared backend code changed (${plan.shared.join(", ")}): CI runs the full suite`);
  if (plan.reason) console.log(`Encore tests: ${plan.reason} — CI runs the full suite`);
  else if (plan.deferred) console.log(`Encore tests: ${plan.deferred} more run in CI`);
  if (plan.files.length) console.log(`Encore test files to run here (${plan.files.length}):`);
  for (const f of plan.files) console.log(`  services/${f}`);
  const noBackend = ["--filter=!@academorix/backend"];
  const typecheck = affected(repo, env, "typecheck");
  const tests = affected(repo, env, "test", noBackend);
  const say = (task, list) =>
    console.log(
      list === null
        ? `${task}: turbo could not list the affected workspaces; running turbo --affected`
        : list.length
          ? `${task} (${list.length}): ${list.join(", ")}`
          : `${task}: no workspace affected`,
    );
  say("typecheck", typecheck);
  say("unit tests", tests);
  if (dry) {
    console.log("\n--dry-run: nothing run");
    if (plan.files.length)
      console.log(`  would run (services) encore test ${plan.files.join(" ")}`);
    return;
  }

  if (typecheck === null || typecheck.length)
    run("pnpm", ["exec", "turbo", "run", "typecheck", "--affected"], { cwd: repo, env });
  if (tests === null || tests.length)
    run("pnpm", ["exec", "turbo", "run", "test", "--affected", ...noBackend], { cwd: repo, env });
  if (plan.files.length === 0) return;
  if (spawnSync("encore", ["version"], { stdio: "ignore" }).status !== 0) {
    console.log("Encore CLI not found: skipping the local Encore tests (CI runs them)");
    return;
  }
  run("node", ["scripts/test.mjs", ...plan.files], { cwd: servicesDir, env });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
