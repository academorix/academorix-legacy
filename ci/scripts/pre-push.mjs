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
 * "What the push changes" is `git diff <base> HEAD`, where <base> is the merge-base with the branch's
 * push target (@{push}) or, for a branch not pushed yet, with origin/integrate/launch (then
 * origin/main). turbo gets the same base (TURBO_SCM_BASE), so --affected no longer compares
 * against a stale local `main`.
 *
 *   FULL_TESTS=1 git push              the old hook: typecheck + every test of the affected workspaces
 *                                      (the whole Encore suite when the backend is affected)
 *   node ci/scripts/pre-push.mjs --dry-run [--base <rev>]   print the plan, run nothing
 *
 * One heavy job at a time: when the shared lock script exists (HEAVY_SH, default below), the run
 * waits for it, unless a parent process already holds it (`heavy.sh git push`).
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_HEAVY =
  "/private/tmp/claude-501/-Users-akouta-Projects-figentra-products-academorix-legacy/5fabe35d-155b-4f12-9b4b-220391203f4a/scratchpad/heavy.sh";
const BASE_CANDIDATES = ["@{push}", "origin/integrate/launch", "origin/main"];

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

export function pushBase(cwd, explicit) {
  for (const ref of explicit ? [explicit] : BASE_CANDIDATES) {
    if (!git(["rev-parse", "--verify", "--quiet", `${ref}^{commit}`], cwd)) continue;
    const base = git(["merge-base", ref, "HEAD"], cwd);
    if (base) return { ref, base };
  }
  return null;
}

/** True when a parent process is the lock script (it holds the lock; waiting again would deadlock). */
function insideHeavy() {
  let pid = process.ppid;
  for (let i = 0; i < 30 && pid > 1; i++) {
    const r = spawnSync("ps", ["-o", "ppid=,command=", "-p", String(pid)], { encoding: "utf8" });
    const m = /^\s*(\d+)\s+(.*)$/.exec(r.stdout ?? "");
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
  const full = Boolean(process.env.FULL_TESTS) && process.env.FULL_TESTS !== "0";

  const heavy = process.env.HEAVY_SH ?? DEFAULT_HEAVY;
  if (!dry && !process.env.PRE_PUSH_IN_HEAVY && existsSync(heavy) && !insideHeavy()) {
    console.log(`pre-push: waiting for the shared heavy-job lock (${heavy})`);
    const r = spawnSync("sh", [heavy, process.execPath, fileURLToPath(import.meta.url), ...argv], {
      stdio: "inherit",
      env: { ...process.env, PRE_PUSH_IN_HEAVY: "1" },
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

  const found = pushBase(repo, baseArg);
  const env = { ...process.env };
  let changed = [];
  if (found) {
    env.TURBO_SCM_BASE = found.base;
    env.TURBO_SCM_HEAD = "HEAD";
    changed = (git(["diff", "--name-only", found.base, "HEAD"], repo) ?? "")
      .split("\n")
      .filter(Boolean);
    console.log(
      `pre-push: ${changed.length} files changed since ${found.ref} (merge-base ${found.base.slice(0, 9)})`,
    );
  } else {
    console.log("pre-push: no base found (no @{push}, origin/integrate/launch or origin/main)");
  }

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
  if (dry) {
    console.log("\n--dry-run: would run");
    console.log("  turbo run typecheck --affected");
    console.log("  turbo run test --affected --filter=!@academorix/backend");
    if (plan.files.length) console.log(`  (services) encore test ${plan.files.join(" ")}`);
    return;
  }

  run("pnpm", ["exec", "turbo", "run", "typecheck", "--affected"], { cwd: repo, env });
  run("pnpm", ["exec", "turbo", "run", "test", "--affected", "--filter=!@academorix/backend"], {
    cwd: repo,
    env,
  });
  if (plan.files.length === 0) return;
  if (spawnSync("encore", ["version"], { stdio: "ignore" }).status !== 0) {
    console.log("Encore CLI not found: skipping the local Encore tests (CI runs them)");
    return;
  }
  run("node", ["scripts/test.mjs", ...plan.files], { cwd: servicesDir, env });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
