#!/usr/bin/env node
// Git hooks: lefthook owns them (ACA-2147), through a wrapper that FAILS CLOSED (CTO hook ruling 28 Nov, ACA-2654).
//
//   pnpm hooks:install   write the fail-closed wrapper for every hook lefthook.yml declares, move aside dead stale
//                        hooks, then the check (also `prepare`)
//   pnpm hooks:check     report hooks that would not run lefthook's checks; exits 1 on a FAIL (a hook that skips the
//                        checks or points into another worktree), and with --strict on a warning too
//   --root <dir>         act on another checkout (the tests' temp repositories); default: this repository
//
// Why a wrapper of our own: `lefthook install` writes one shell script per hook into the hooks folder that every
// worktree of a clone shares (`git rev-parse --git-path hooks`). Each script bakes in the absolute path of the lefthook
// binary of the checkout it was installed from (another worktree, once that one is the installer), then falls back
// through a chain of runners and, when none answers, prints "Can't find lefthook in PATH" and EXITS 0: every check,
// the secret scan among them, is skipped and the commit lands. On a Mac with the Mintlify CLI (also called `mint`) the
// chain instead reaches `mint run` and refuses every push (ACA-2147).
//
// The wrapper (wrapperScript) bakes in no path. It finds lefthook in this order: $LEFTHOOK_BIN, `lefthook` on PATH,
// `mise which lefthook` (pinned in mise.toml), then <the CURRENT worktree>/node_modules/.bin/lefthook
// (git rev-parse --show-toplevel). With none it exits 1 and says how to get one. LEFTHOOK=0 still skips every job:
// the owner-only bypass (AGENTS.md rule 12), like LEFTHOOK_EXCLUDE, which lefthook itself reads, and LEFTHOOK_BIN
// (any program named there runs in lefthook's place).
// The wrapper calls `lefthook run --no-auto-install`, so lefthook never rewrites the shared hooks with its own
// fail-open template, whatever the lefthook.yml of the worktree committing says (an older branch's lacks
// no_auto_install, which lefthook.yml now also sets).
//
// install  writes the wrapper for every declared hook (a foreign hook there is moved aside to <hook>.old-<date>,
//          never deleted); moves aside (renames to `<hook>.stale-<yyyy-mm-dd>`) a stock lefthook hook that lefthook.yml
//          does not declare and whose baked binary is gone or inside another worktree; then prints the check. It never
//          fails `pnpm install`: no git checkout (a Docker build, a tarball) is a note, not an error.
// check    FAIL: core.hooksPath is set; a declared hook is missing, foreign, lefthook's stock (fail-open) wrapper, or
//          anything but byte for byte the wrapper this installer writes for that hook (an edited wrapper, an older
//          one, another hook's); a lefthook hook points at a binary that is gone or inside another worktree.
//          WARNING: the wrapper cannot reach a lefthook here (commits are refused until it can); pre-push exists and
//          is not lefthook's.
//
// Only this installer writes git hooks here. No docs tool (Mintlify, Sanity, ...) and no other package script may write
// into the hooks folder or set core.hooksPath.
import { spawnSync } from "node:child_process";
import {
  accessSync,
  chmodSync,
  constants,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../..");

/** The first line after the shebang of every wrapper this installer writes; the check tells it apart by this. */
export const WRAPPER_MARKER =
  "# academorix fail-closed lefthook wrapper, written by tools/scripts/git-hooks.mjs (pnpm hooks:install).";

/** Every hook name git runs (githooks(5)); anything else in the hooks folder is not a hook. */
export const GIT_HOOKS = new Set([
  "applypatch-msg",
  "pre-applypatch",
  "post-applypatch",
  "pre-commit",
  "pre-merge-commit",
  "prepare-commit-msg",
  "commit-msg",
  "post-commit",
  "pre-rebase",
  "post-checkout",
  "post-merge",
  "pre-push",
  "pre-receive",
  "update",
  "proc-receive",
  "post-receive",
  "post-update",
  "reference-transaction",
  "push-to-checkout",
  "pre-auto-gc",
  "post-rewrite",
  "sendemail-validate",
  "fsmonitor-watchman",
  "post-index-change",
]);

/** The git hook names lefthook.yml declares (its top-level keys that are hook names). */
export function declaredHooks(lefthookYml) {
  const names = new Set();
  for (const line of lefthookYml.split("\n")) {
    const m = /^([a-z][a-z0-9-]*):/.exec(line);
    if (m && GIT_HOOKS.has(m[1])) names.add(m[1]);
  }
  return names;
}

/**
 * The fail-closed wrapper for one hook: POSIX sh, no absolute path, exit 1 when no lefthook is found. `call_lefthook`
 * keeps lefthook's own name so other tools still see a lefthook hook.
 */
export function wrapperScript(hook) {
  if (!GIT_HOOKS.has(hook)) throw new Error(`not a git hook: ${hook}`);
  return `#!/bin/sh
${WRAPPER_MARKER}
# CTO hook ruling 28 Nov (ACA-2654): when no lefthook binary is found, the git command is REFUSED (exit 1). lefthook's
# stock wrapper only printed a note and exited 0, so every check was skipped. No absolute path is baked in: every
# worktree of the clone shares this hooks folder.
# Order: $LEFTHOOK_BIN, lefthook on PATH, mise which lefthook, <this worktree>/node_modules/.bin/lefthook.
# LEFTHOOK=0, LEFTHOOK_EXCLUDE and LEFTHOOK_BIN can skip checks: owner-only, on the owner's word (AGENTS.md rule 12).
# --no-auto-install: lefthook never rewrites these shared files, whatever the committing worktree's lefthook.yml says.

if [ "$LEFTHOOK_VERBOSE" = "1" ] || [ "$LEFTHOOK_VERBOSE" = "true" ]; then
  set -x
fi

if [ "$LEFTHOOK" = "0" ]; then
  exit 0
fi

call_lefthook()
{
  if [ -n "$LEFTHOOK_BIN" ]; then
    "$LEFTHOOK_BIN" "$@"
    return
  fi
  if lefthook -h >/dev/null 2>&1; then
    lefthook "$@"
    return
  fi
  if command -v mise >/dev/null 2>&1; then
    lefthook_bin="$(mise which lefthook 2>/dev/null)"
    if [ -n "$lefthook_bin" ] && [ -x "$lefthook_bin" ]; then
      "$lefthook_bin" "$@"
      return
    fi
  fi
  worktree="$(git rev-parse --show-toplevel 2>/dev/null)"
  if [ -n "$worktree" ] && [ -x "$worktree/node_modules/.bin/lefthook" ]; then
    "$worktree/node_modules/.bin/lefthook" "$@"
    return
  fi
  echo "lefthook not found: the ${hook} checks cannot run, so this git command is refused (hooks fail closed)." >&2
  echo "Get lefthook: pnpm install --frozen-lockfile --offline in this worktree (node_modules/.bin/lefthook)," >&2
  echo "or mise install (lefthook is pinned in mise.toml) with mise's shims on PATH," >&2
  echo "or LEFTHOOK_BIN=/path/to/lefthook." >&2
  return 1
}

call_lefthook run --no-auto-install "${hook}" "$@"
`;
}

/**
 * What a hook file is. A lefthook hook defines `call_lefthook` and ends `call_lefthook run [--no-auto-install]
 * "<hook>"`; lefthook's stock wrapper bakes its binary into the `elif /abs/path/lefthook -h` branch (absent when
 * installed from a global binary) and fails open; this installer's wrapper carries WRAPPER_MARKER and fails closed.
 * Only the exact text of wrapperScript(<hook>) passes the check (findProblems).
 */
export function inspectHook(text) {
  const lefthook = /\bcall_lefthook\s*\(\)/.test(text) && /\bcall_lefthook run\b/.test(text);
  const baked = /^\s*elif (\/\S*lefthook) -h >\/dev\/null 2>&1\s*$/m.exec(text);
  const runs = /\bcall_lefthook run (?:--no-auto-install )?"([^"]+)"/.exec(text);
  return {
    lefthook,
    failClosed: lefthook && text.includes(WRAPPER_MARKER),
    bakedBin: baked ? baked[1] : null,
    runs: runs ? runs[1] : null,
  };
}

/** True when `path` lies inside the worktree `toplevel`. */
function inside(path, toplevel) {
  return Boolean(toplevel) && (path === toplevel || path.startsWith(`${toplevel}/`));
}

/**
 * The problems in a hooks folder. Pure: every fact about the machine comes in `env`.
 *
 * @param {object} env
 * @param {string | null} env.hooksPath      core.hooksPath, or null when unset
 * @param {Set<string>} env.declared         hook names lefthook.yml declares
 * @param {Map<string, string>} env.files    hook name -> file text, for the hook files present
 * @param {(path: string) => boolean} env.exists
 * @param {string} env.toplevel              the current worktree (git rev-parse --show-toplevel)
 * @param {boolean} env.lefthookOnPath       a `lefthook` executable is on PATH outside node_modules
 * @param {boolean} env.lefthookBinEnv       LEFTHOOK_BIN is set
 * @param {boolean} env.miseLefthook         `mise which lefthook` names an executable
 * @param {boolean} env.localLefthook        <toplevel>/node_modules/.bin/lefthook is executable
 * @param {boolean} env.mintOnPath           a `mint` executable is on PATH
 * @returns {{ level: "fail" | "warn" | "stale", hook: string | null, message: string }[]}
 */
export function findProblems(env) {
  const out = [];
  if (env.hooksPath) {
    out.push({
      level: "fail",
      hook: null,
      message: `core.hooksPath is set to ${env.hooksPath}: git ignores lefthook's hooks, so no check runs. Unset it (git config --unset core.hooksPath) and run pnpm hooks:install.`,
    });
  }
  const reachable =
    env.lefthookBinEnv || env.lefthookOnPath || env.miseLefthook || env.localLefthook;
  for (const name of env.declared) {
    const text = env.files.get(name);
    if (text === undefined) {
      out.push({
        level: "fail",
        hook: name,
        message: `${name} is declared in lefthook.yml but not installed, so its checks never run. Run pnpm hooks:install.`,
      });
    } else if (!inspectHook(text).lefthook) {
      out.push({
        level: "fail",
        hook: name,
        message: `${name} is not lefthook's hook, so lefthook's checks never run. Run pnpm hooks:install (it moves the old one aside).`,
      });
    } else if (inspectHook(text).failClosed && text !== wrapperScript(name)) {
      // Anything but the exact wrapper: lines added after the marker (an `exit 0` skips every check), an older
      // wrapper (without --no-auto-install), or another hook's wrapper (commit-msg's checks under pre-commit).
      out.push({
        level: "fail",
        hook: name,
        message: `${name} is not exactly the fail-closed wrapper this installer writes for ${name} (edited, out of date, or another hook's), so its checks are not guaranteed. Run pnpm hooks:install.`,
      });
    }
  }
  for (const [name, text] of env.files) {
    const hook = inspectHook(text);
    if (!hook.lefthook) {
      if (name === "pre-push" && !env.declared.has(name)) {
        out.push({
          level: "warn",
          hook: name,
          message:
            "pre-push is not lefthook's hook (this repository has no pre-push). Move it aside: mv .git/hooks/pre-push .git/hooks/pre-push.old",
        });
      }
      continue;
    }
    const declared = env.declared.has(name);
    if (hook.failClosed) {
      if (declared && !reachable) {
        out.push({
          level: "warn",
          hook: name,
          message: `${name} cannot reach a lefthook here (no LEFTHOOK_BIN, none on PATH, none from mise, no node_modules/.bin/lefthook in this worktree): commits are refused until one is reachable. Run pnpm install --frozen-lockfile --offline or mise install.`,
        });
      }
    } else {
      const dead = hook.bakedBin !== null && !env.exists(hook.bakedBin);
      const elsewhere = hook.bakedBin !== null && !inside(hook.bakedBin, env.toplevel);
      if (dead) {
        const fallThrough = env.mintOnPath
          ? " Its fallback chain ends at `mint run`, which here is the Mintlify CLI and refuses the git command."
          : "";
        out.push({
          level: "fail",
          hook: name,
          message: `${name} points at a lefthook that is gone (${hook.bakedBin}).${fallThrough} Run pnpm hooks:install.`,
        });
      } else if (elsewhere) {
        out.push({
          level: "fail",
          hook: name,
          message: `${name} points into another worktree (${hook.bakedBin}): it breaks when that worktree goes. Run pnpm hooks:install.`,
        });
      } else if (declared) {
        out.push({
          level: "fail",
          hook: name,
          message: `${name} is lefthook's stock wrapper, which exits 0 when it cannot find lefthook (every check skipped). Run pnpm hooks:install for the fail-closed wrapper.`,
        });
      }
    }
    if (!declared) {
      const dead = hook.bakedBin !== null && !env.exists(hook.bakedBin);
      out.push({
        level: "stale",
        hook: name,
        message: `${name} is a lefthook hook that lefthook.yml no longer declares${dead ? ", and its lefthook is gone" : ""}.`,
      });
    }
  }
  return out;
}

/**
 * The stale hooks `install` moves aside: lefthook's stock wrapper, not declared, baked binary gone or inside another
 * worktree.
 */
export function staleToMove(env) {
  const names = [];
  for (const [name, text] of env.files) {
    const hook = inspectHook(text);
    if (
      hook.lefthook &&
      !hook.failClosed &&
      !env.declared.has(name) &&
      hook.bakedBin !== null &&
      (!env.exists(hook.bakedBin) || !inside(hook.bakedBin, env.toplevel))
    ) {
      names.push(name);
    }
  }
  return names;
}

function git(root, args) {
  const r = spawnSync("git", args, { cwd: root, encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : null;
}

function onPath(command, path = process.env.PATH ?? "") {
  for (const dir of path.split(delimiter)) {
    if (!dir) continue;
    try {
      accessSync(join(dir, command), constants.X_OK);
      return true;
    } catch {
      // not in this folder
    }
  }
  return false;
}

function executable(path) {
  try {
    accessSync(path, constants.X_OK);
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/** `mise which lefthook` names an executable (mise.toml pins lefthook). */
function miseLefthook(root) {
  const r = spawnSync("mise", ["which", "lefthook"], { cwd: root, encoding: "utf8" });
  return r.status === 0 && executable(r.stdout.trim());
}

/** The facts of a checkout, or null when it is not a git checkout. */
function readEnv(root) {
  if (git(root, ["rev-parse", "--is-inside-work-tree"]) !== "true") return null;
  const toplevel = git(root, ["rev-parse", "--show-toplevel"]) ?? root;
  const hooksDir = resolve(root, git(root, ["rev-parse", "--git-path", "hooks"]) ?? ".git/hooks");
  const files = new Map();
  if (existsSync(hooksDir)) {
    for (const name of readdirSync(hooksDir)) {
      const path = join(hooksDir, name);
      if (!GIT_HOOKS.has(name) || !statSync(path).isFile()) continue;
      files.set(name, readFileSync(path, "utf8"));
    }
  }
  const lefthookYml = existsSync(join(toplevel, "lefthook.yml"))
    ? readFileSync(join(toplevel, "lefthook.yml"), "utf8")
    : "";
  return {
    hooksDir,
    toplevel,
    hooksPath: git(root, ["config", "--get", "core.hooksPath"]),
    declared: declaredHooks(lefthookYml),
    files,
    exists: existsSync,
    // A pnpm script puts node_modules/.bin on PATH; a git hook does not, so look past it.
    lefthookOnPath: onPath(
      "lefthook",
      (process.env.PATH ?? "")
        .split(delimiter)
        .filter((dir) => !dir.includes("node_modules"))
        .join(delimiter),
    ),
    lefthookBinEnv: Boolean(process.env.LEFTHOOK_BIN),
    miseLefthook: miseLefthook(toplevel),
    localLefthook: executable(join(toplevel, "node_modules/.bin/lefthook")),
    mintOnPath: onPath("mint"),
  };
}

function print(problems) {
  const label = { fail: "FAIL", warn: "WARNING", stale: "note" };
  for (const p of problems) console.log(`hooks: ${label[p.level]}: ${p.message}`);
  if (problems.length === 0) console.log("hooks: ok (lefthook owns the git hooks, fail-closed)");
}

/** Rename `from` to the first free `<from>.<suffix>-<date>[-n]`; never deletes. */
function moveAside(from, suffix) {
  const stamp = new Date().toISOString().slice(0, 10);
  let to = `${from}.${suffix}-${stamp}`;
  for (let n = 2; existsSync(to); n++) to = `${from}.${suffix}-${stamp}-${n}`;
  renameSync(from, to);
  return to;
}

export function install(root = repoRoot) {
  const env = readEnv(root);
  if (env === null) {
    console.log("hooks: not a git checkout; skipped");
    return 0;
  }
  mkdirSync(env.hooksDir, { recursive: true });
  for (const name of [...env.declared].sort()) {
    const path = join(env.hooksDir, name);
    const existing = env.files.get(name);
    try {
      if (existing !== undefined && !inspectHook(existing).lefthook) {
        console.log(
          `hooks: moved aside ${name} (not lefthook's hook) -> ${moveAside(path, "old")}`,
        );
      }
      writeFileSync(path, wrapperScript(name));
      chmodSync(path, 0o755);
      console.log(`hooks: ${name} -> fail-closed lefthook wrapper`);
    } catch (error) {
      console.log(`hooks: could not write ${name}: ${error.message}`);
    }
  }
  const after = readEnv(root);
  for (const name of staleToMove(after)) {
    try {
      const to = moveAside(join(after.hooksDir, name), "stale");
      console.log(
        `hooks: moved aside ${name} (lefthook.yml does not declare it and its lefthook is gone or in another worktree) -> ${to}`,
      );
      after.files.delete(name);
    } catch (error) {
      console.log(`hooks: could not move aside ${name}: ${error.message}`);
    }
  }
  print(findProblems(after));
  return 0;
}

export function check(root = repoRoot, strict = false) {
  const env = readEnv(root);
  if (env === null) {
    console.log("hooks: not a git checkout; nothing to check");
    return 0;
  }
  const problems = findProblems(env);
  print(problems);
  if (problems.some((p) => p.level === "fail")) return 1;
  return strict && problems.some((p) => p.level === "warn") ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [mode = "check", ...rest] = process.argv.slice(2);
  const at = rest.indexOf("--root");
  const root = at === -1 ? repoRoot : resolve(rest[at + 1] ?? ".");
  let code = 0;
  try {
    code = mode === "install" ? install(root) : check(root, rest.includes("--strict"));
  } catch (error) {
    // `prepare` must never fail an install over a hook; a check that cannot run fails.
    console.log(`hooks: ${mode} skipped: ${error.message}`);
    code = mode === "install" ? 0 : 1;
  }
  process.exit(code);
}
