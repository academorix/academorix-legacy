#!/usr/bin/env node
/*
 * The local pre-push gate (lefthook.yml). CI is the gate: backend.yml runs the Encore tests a pull
 * request into integrate/** reaches and the whole suite on pull requests into main and on pushes to
 * main and integrate/**; ci.yml runs `verify` (affected workspaces on pull requests, everything on
 * pushes). Locally a push checks only what it changes:
 *
 *   1. typecheck of the affected workspaces (turbo --affected);
 *   2. the unit tests of the affected workspaces, the Encore suite left out;
 *   3. Encore test files, closest first, up to PRE_PUSH_ENCORE_MAX (default 20), chosen by
 *      planEncoreTests in encore-affected.mjs (the module CI's backend.yml selects with too):
 *        - targeted: every changed test file, the x.test.ts next to a changed x.ts, and the test
 *          files that import a changed file (shared code under services/lib included);
 *        - then every test file of the changed services, when all of it fits under the cap.
 *      Above the cap the targeted files still run; if even they don't fit, CI runs them.
 *
 * "What the push changes" is `git diff <base> <pushed sha>`. <base> is the merge-base with the remote
 * sha git is about to replace (lefthook hands the hook's stdin over: `--stdin`); for a new branch, the
 * merge-base with @{push}, origin/<branch>, origin/integrate/launch, then origin/main. turbo gets the
 * same range (TURBO_SCM_BASE / TURBO_SCM_HEAD): with turbo's default base (`main`) a branch of
 * integrate/launch, hundreds of commits from main, ran every package's tests on every push. A push
 * that changes nothing a workspace depends on (docs, .github) runs no typecheck and no test.
 *
 *   FULL_TESTS=1 git push        everything: typecheck and every test of every workspace, the whole
 *                                Encore suite included (no --affected)
 *   node ci/scripts/pre-push.mjs --dry-run [--base <rev>]   print the plan, run nothing
 *
 * One heavy job at a time on this machine: the run takes the lock of tools/scripts/heavy.sh
 * (HEAVY_SH overrides the script, HEAVY_DIR its lock directory), waiting at most HEAVY_WAIT_MAX
 * seconds (default 2700 = 45 min) as a priority ticket, then runs the checks unlocked with a
 * warning (they are small). It does not take the lock when
 * HEAVY_LOCK_HELD=1 (set by heavy.sh for its command, so a wrapped `heavy.sh git push` doesn't
 * wait for itself), when an ancestor process is a heavy.sh (an older copy that doesn't set it), or
 * on CI; and runs unlocked with a warning when the script is missing.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  planEncoreTests,
  serviceOfFactory,
  testsForFactory,
  testsInFactory,
} from "./encore-affected.mjs";

// The Encore test selection lives in encore-affected.mjs (shared with CI's backend.yml); re-exported
// for this script's tests.
export {
  planEncoreTests,
  relativeImports,
  serviceOfFactory,
  testsForFactory,
  testsInFactory,
} from "./encore-affected.mjs";

const FALLBACK_BASES = ["origin/integrate/launch", "origin/main"];
const ZERO = /^0+$/;
const WAIT_GAVE_UP = 75; // heavy.sh's exit code when HEAVY_WAIT_MAX ran out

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

/** "1", "true", "yes", "on" (any case) → true; anything else, unset included → false. */
export function flag(value) {
  return /^(1|true|yes|on)$/i.test(String(value ?? "").trim());
}

/**
 * Whether this run takes the heavy-job lock: "take", or why not ("held", "ci", "missing").
 * `ancestorHolds` is called last (it walks the process tree).
 */
export function lockDecision({ env, scriptExists, ancestorHolds }) {
  if (env.HEAVY_LOCK_HELD === "1" || env.PRE_PUSH_IN_HEAVY === "1") return "held";
  if (flag(env.CI)) return "ci";
  if (!scriptExists) return "missing";
  if (ancestorHolds()) return "held";
  return "take";
}

/**
 * True when a process command line runs heavy.sh itself: `…/heavy.sh args` or `sh …/heavy.sh args`.
 * A wrapper that merely mentions it (`zsh -c "… heavy.sh …; git push"`) does not count.
 */
export function isHeavyCommand(command) {
  const [exe = "", script = ""] = command.trim().split(/\s+/);
  if (/(^|\/)heavy\.sh$/.test(exe)) return true;
  return /(^|\/)(sh|bash|dash|zsh|ksh)$/.test(exe) && /(^|\/)heavy\.sh$/.test(script);
}

/** `ps` for one pid: { ppid, command } or null. */
function psOne(pid) {
  const r = spawnSync("ps", ["-ww", "-o", "ppid=,command=", "-p", String(pid)], {
    encoding: "utf8",
  });
  // trim(): ps ends with a newline, and without the m flag `$` matches only at the very end.
  const m = /^(\d+)\s+(.*)$/s.exec((r.stdout ?? "").trim());
  return m ? { ppid: Number(m[1]), command: m[2] } : null;
}

/** True when an ancestor process is a heavy.sh (it holds the lock; waiting again would deadlock). */
export function ancestorIsHeavy(startPid = process.ppid, ps = psOne) {
  let pid = startPid;
  for (let i = 0; i < 30 && pid > 1; i++) {
    const p = ps(pid);
    if (!p) return false;
    if (isHeavyCommand(p.command)) return true;
    pid = p.ppid;
  }
  return false;
}

function git(args, cwd) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : null;
}

/**
 * The range a push adds: { ref, base, head, others } (base = a merge-base; others = further refs in
 * the same push, not checked), `{ deleteOnly: true }` when the push only deletes refs, or null.
 */
export function pushRange(cwd, { refs = [], explicit } = {}) {
  const has = (rev) => Boolean(git(["rev-parse", "--verify", "--quiet", `${rev}^{commit}`], cwd));
  const updates = refs.filter((r) => !ZERO.test(r.localSha));
  if (refs.length > 0 && updates.length === 0) return { deleteOnly: true };
  const headSha = git(["rev-parse", "HEAD"], cwd);
  const pushed = updates.find((r) => r.localSha === headSha) ?? updates[0];
  const others = updates.filter((r) => r !== pushed).map((r) => r.localRef);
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
    if (base) return { ref, base, head, others };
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

  const heavy = process.env.HEAVY_SH ?? join(repo, "tools/scripts/heavy.sh");
  const decision = dry
    ? "held"
    : lockDecision({
        env: process.env,
        scriptExists: existsSync(heavy),
        ancestorHolds: () => ancestorIsHeavy(),
      });
  if (decision === "missing")
    console.log(
      `pre-push: warning: no lock script at ${heavy}; running without the heavy-job lock`,
    );
  if (decision === "take") {
    const waitMax = process.env.HEAVY_WAIT_MAX ?? "2700";
    console.log(`pre-push: waiting for the heavy-job lock (${heavy}, at most ${waitMax} s)`);
    const env = {
      ...process.env,
      // A push is short and blocks an agent: it queues ahead of the long jobs.
      HEAVY_PRIORITY: "1",
      HEAVY_WAIT_MAX: waitMax,
      // heavy.sh sets HEAVY_LOCK_HELD for its command; PRE_PUSH_IN_HEAVY covers an older copy.
      PRE_PUSH_IN_HEAVY: "1",
      PRE_PUSH_REFS: refsText ?? "",
    };
    const self = [process.execPath, fileURLToPath(import.meta.url), ...argv];
    const r = spawnSync("sh", [heavy, ...self], { stdio: "inherit", env });
    if (r.status !== WAIT_GAVE_UP) process.exit(r.status ?? 1);
    // The lock stayed busy: the light checks are small, so run them anyway rather than fail the push.
    console.warn(
      `pre-push: warning: the heavy-job lock stayed busy for ${waitMax} s; running the light checks without it`,
    );
    const again = spawnSync(self[0], self.slice(1), { stdio: "inherit", env });
    process.exit(again.status ?? 1);
  }

  if (flag(process.env.FULL_TESTS)) {
    console.log("pre-push: FULL_TESTS — typecheck and every test of every workspace");
    if (dry) return;
    run("pnpm", ["exec", "turbo", "run", "typecheck", "test"], { cwd: repo });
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
    console.log("pre-push: typecheck against turbo's default base only; CI runs the full gate");
    if (!dry) run("pnpm", ["exec", "turbo", "run", "typecheck", "--affected"], { cwd: repo });
    return;
  }
  if (found.others.length)
    console.log(
      `pre-push: warning: this push also updates ${found.others.join(", ")}; only ${found.ref}..${found.head.slice(0, 9)} is checked here`,
    );
  const env = { ...process.env, TURBO_SCM_BASE: found.base, TURBO_SCM_HEAD: found.head };
  // --no-renames: a renamed file counts as its old path removed and its new path added.
  const changed = (git(["diff", "--name-only", "--no-renames", found.base, found.head], repo) ?? "")
    .split("\n")
    .filter(Boolean);
  console.log(
    `pre-push: ${changed.length} files changed since ${found.ref} (merge-base ${found.base.slice(0, 9)})`,
  );

  const servicesDir = join(repo, "services");
  const testsIn = testsInFactory(servicesDir);
  const plan = planEncoreTests(changed, {
    serviceOf: serviceOfFactory(servicesDir),
    testsIn,
    testsFor: testsForFactory(servicesDir, () => testsIn("")),
    exists: (rel) => existsSync(join(servicesDir, rel)),
    max: Number(process.env.PRE_PUSH_ENCORE_MAX ?? 20),
  });
  if (plan.services.length) console.log(`Encore services changed: ${plan.services.join(", ")}`);
  if (plan.shared.length)
    console.log(`Shared backend code changed (${plan.shared.join(", ")}): CI runs the full suite`);
  if (plan.reason) console.log(`Encore tests: ${plan.reason}; CI runs the rest`);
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
