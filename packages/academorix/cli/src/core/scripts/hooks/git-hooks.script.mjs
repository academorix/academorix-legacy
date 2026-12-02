#!/usr/bin/env node
// Git hooks: lefthook owns them (ACA-2147), through a wrapper that FAILS CLOSED (CTO hook ruling 28 Nov, ACA-2654).
//
//   pnpm hooks:install   write the fail-closed wrapper for every hook lefthook.yml declares, move aside dead stale
//                        hooks, then the check (also `prepare`)
//   pnpm hooks:check     report hooks that would not run lefthook's checks; exits 1 on a FAIL (a hook that skips the
//                        checks or points into another worktree), and with --strict on a warning too
//   --root <dir>         act on another checkout (the tests' temp repositories); default: this repository
//   node packages/academorix/cli/src/core/scripts/hooks/git-hooks.script.mjs guard-hub
//                        build box only: make the shared hub's lefthook hooks call `lefthook run --no-auto-install`
//   node packages/academorix/cli/src/core/scripts/hooks/git-hooks.script.mjs install-lane --root <worktree>
//                        box 2 only (ACA-2974): `install` for a worktree of a BARE lane clone (/work/lanes/academorix.git),
//                        which plain `install` skips; refuses the box-1 shared hub and any non-bare clone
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
// Before lefthook runs, the wrapper REFUSES (exit 1) when lefthook would not read this worktree's lefthook.yml as it
// is: LEFTHOOK_CONFIG set (lefthook reads that file instead), no lefthook.yml at the top of the worktree, or any
// other lefthook config file there or in .config (OVERRIDE_CONFIGS: lefthook-local.yml and .lefthook-local.yml
// above all, whose `pre-commit: skip: true` skipped every check). LEFTHOOK_CONFIG is owner-only like the others: the
// owner bypasses with LEFTHOOK=0, never by pointing lefthook at another file.
// It REFUSES too when lefthook.yml is not exactly HEAD's (in the index or the worktree: an edit, staged or not, could drop
// a check) or is marked skip-worktree / assume-unchanged (which hide such an edit from git status and git diff): a
// change to lefthook.yml is the owner's (LEFTHOOK=0, on the owner's word) and the box scan holds it as REVIEW.
// The wrapper calls `lefthook run --no-auto-install`, so lefthook never rewrites the shared hooks with its own
// fail-open template, whatever the lefthook.yml of the worktree committing says (an older branch's lacks
// no_auto_install, which lefthook.yml now also sets).
//
// install  writes the wrapper for every declared hook (a foreign hook there is moved aside to <hook>.old-<date>,
//          never deleted); moves aside (renames to `<hook>.stale-<yyyy-mm-dd>`) a stock lefthook hook that lefthook.yml
//          does not declare and whose baked binary is gone or inside another worktree; then prints the check. It never
//          fails `pnpm install`: no git checkout (a Docker build, a tarball) is a note, not an error.
//          It changes nothing in the hooks folder (no wrapper written, no move aside, only the check) when the
//          checkout is a worktree of the build box's shared hub (/work/git/academorix.git, or any bare hub: every
//          worktree shares its hooks, and one worktree's install re-pointed them all, twice on 30 Nov, ACA-2864) or
//          when ACADEMORIX_SKIP_HOOK_INSTALL=1 is set. A normal clone (a developer laptop) installs as before.
//          lefthook's own npm postinstall would run `lefthook install` behind this guard, so pnpm-workspace.yaml
//          denies its build (allowBuilds lefthook: false).
// check    FAIL: core.hooksPath is set; a declared hook is missing, foreign, lefthook's stock (fail-open) wrapper, or
//          anything but byte for byte the wrapper this installer writes for that hook (an edited wrapper, an older
//          one, another hook's) or not executable (git skips it, so no check runs); a lefthook hook points at a
//          binary that is gone or inside another worktree; LEFTHOOK_CONFIG is set or a lefthook config file other than
//          lefthook.yml is in the worktree, or lefthook.yml differs from HEAD or is skip-worktree / assume-unchanged
//          (the wrapper refuses every commit then).
//          WARNING: the wrapper cannot reach a lefthook here (commits are refused until it can); pre-push exists and
//          is not lefthook's; in a worktree of the shared hub, a lefthook hook still lets `lefthook run` re-install
//          the hooks.
// guard-hub
//          `install` is not the only path that writes hooks: lefthook 2.x `run` (what a stock hook calls) re-installs
//          them when the committing checkout's lefthook.yml changed since the last install. On the hub that is a
//          commit from any worktree on another branch (30 Nov 04:58, ACA-2864). lefthook.yml sets no_auto_install,
//          which covers branches that carry it; for branches on an older lefthook.yml, guard-hub rewrites each
//          lefthook hook in the hub's hooks folder so its last line reads `call_lefthook run --no-auto-install
//          "<hook>"` (a temp file renamed over the hook, same mode). It refuses outside a hub worktree. The
//          fail-closed wrapper already passes the flag, so guard-hub leaves it as it is.
//
// Only this installer writes git hooks here. No docs tool (Mintlify, Sanity, ...) and no other package script may write
// into the hooks folder or set core.hooksPath.
import { spawnSync } from "node:child_process";
import {
  accessSync,
  chmodSync,
  constants,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../../../../../../..");

/** The first line after the shebang of every wrapper this installer writes; the check tells it apart by this. */
export const WRAPPER_MARKER =
  "# academorix fail-closed lefthook wrapper, written by packages/academorix/cli/src/core/scripts/hooks/git-hooks.script.mjs (pnpm hooks:install).";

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

const CONFIG_DIRS = ["", ".config/"];
const CONFIG_NAMES = ["lefthook", ".lefthook", "lefthook-local", ".lefthook-local"];
const CONFIG_EXTENSIONS = ["yml", "yaml", "json", "jsonc", "toml"];

/**
 * Every lefthook config file other than lefthook.yml, relative to the worktree top. lefthook 2.2.2 reads a
 * lefthook-local file (any of these extensions, with or without the dot, at the top or in .config) OVER lefthook.yml,
 * so `pre-commit: skip: true` in one skipped every check; the other names stand in when lefthook.yml is gone. The
 * wrapper refuses while one exists and the check fails (CTO hook ruling 28 Nov, ACA-2654).
 */
export const OVERRIDE_CONFIGS = CONFIG_DIRS.flatMap((dir) =>
  CONFIG_NAMES.flatMap((name) => CONFIG_EXTENSIONS.map((ext) => `${dir}${name}.${ext}`)),
).filter((path) => path !== "lefthook.yml");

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
# LEFTHOOK_CONFIG and any lefthook config file beside lefthook.yml (a lefthook-local file above all) are REFUSED, and
# so is a lefthook.yml that is not exactly HEAD's or is marked skip-worktree / assume-unchanged.
# --no-auto-install: lefthook never rewrites these shared files, whatever the committing worktree's lefthook.yml says.

if [ "$LEFTHOOK_VERBOSE" = "1" ] || [ "$LEFTHOOK_VERBOSE" = "true" ]; then
  set -x
fi

if [ "$LEFTHOOK" = "0" ]; then
  exit 0
fi

# lefthook reads LEFTHOOK_CONFIG in place of lefthook.yml, and a lefthook-local file over it: either can skip every
# check, so the git command is refused while one is there.
if [ -n "$LEFTHOOK_CONFIG" ]; then
  echo "LEFTHOOK_CONFIG is set: lefthook would read that file instead of lefthook.yml and could skip every check," >&2
  echo "so this git command is refused (owner-only, like LEFTHOOK=0). Unset LEFTHOOK_CONFIG." >&2
  exit 1
fi
worktree="$(git rev-parse --show-toplevel 2>/dev/null)"
if [ -z "$worktree" ] || [ ! -f "$worktree/lefthook.yml" ]; then
  echo "no lefthook.yml at the top of this worktree: the ${hook} checks are unknown, so this git command is refused." >&2
  exit 1
fi
for dir in ${CONFIG_DIRS.map((dir) => `"$worktree${dir ? `/${dir.slice(0, -1)}` : ""}"`).join(" ")}; do
  for name in ${CONFIG_NAMES.join(" ")}; do
    for ext in ${CONFIG_EXTENSIONS.join(" ")}; do
      file="$dir/$name.$ext"
      if [ "$file" != "$worktree/lefthook.yml" ] && { [ -e "$file" ] || [ -L "$file" ]; }; then
        echo "$file is a lefthook config beside lefthook.yml: a local override can skip every check, so this" >&2
        echo "git command is refused. Remove it (the only bypass is LEFTHOOK=0, owner-only)." >&2
        exit 1
      fi
    done
  done
done
# lefthook reads lefthook.yml from this worktree as it is on disk: refused unless it is exactly HEAD's and the index's
# (a staged or unstaged edit could drop a check) and git tracks it as usual (skip-worktree and assume-unchanged hide an
# edit from git status and git diff). A change to lefthook.yml is the owner's: LEFTHOOK=0, on the owner's word.
lefthook_flags="$(git -C "$worktree" ls-files -v lefthook.yml 2>/dev/null)"
lefthook_head="$(GIT_NO_REPLACE_OBJECTS=1 git -C "$worktree" rev-parse --verify --quiet HEAD:lefthook.yml 2>/dev/null)"
lefthook_index="$(git -C "$worktree" rev-parse --verify --quiet :lefthook.yml 2>/dev/null)"
lefthook_file="$(git -C "$worktree" hash-object --no-filters lefthook.yml 2>/dev/null)"
if [ "$lefthook_flags" != "H lefthook.yml" ] || [ -z "$lefthook_head" ] ||
  [ "$lefthook_head" != "$lefthook_index" ] || [ "$lefthook_head" != "$lefthook_file" ]; then
  echo "lefthook.yml is not exactly HEAD's (in the index or the worktree), or is marked skip-worktree /" >&2
  echo "assume-unchanged: lefthook would not run HEAD's ${hook} checks, so this git command is refused. A change to" >&2
  echo "lefthook.yml is the owner's (LEFTHOOK=0, owner-only); else: git update-index --no-skip-worktree lefthook.yml;" >&2
  echo "git update-index --no-assume-unchanged lefthook.yml; git checkout HEAD -- lefthook.yml" >&2
  exit 1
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
  const runs = /\bcall_lefthook run (?:--[a-z-]+ )*"([^"]+)"/.exec(text);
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

/** The `lefthook run` flag that stops it re-installing the hooks when lefthook.yml changed (lefthook 2.x). */
export const NO_AUTO_INSTALL = "--no-auto-install";

const RUN_CALL = /^(\s*call_lefthook run)\b(.*)$/;

/** True when a lefthook hook has a `call_lefthook run` line without --no-auto-install (it can re-install hooks). */
export function hookAutoInstalls(text) {
  if (!inspectHook(text).lefthook) return false;
  return text.split("\n").some((line) => {
    const m = RUN_CALL.exec(line);
    return m !== null && !m[2].split(/\s+/).includes(NO_AUTO_INSTALL);
  });
}

/**
 * A lefthook hook with --no-auto-install on every `call_lefthook run` line; any other text comes back unchanged.
 * Idempotent: a guarded hook is returned as it is.
 */
export function guardHook(text) {
  if (!inspectHook(text).lefthook) return text;
  return text
    .split("\n")
    .map((line) => {
      const m = RUN_CALL.exec(line);
      if (m === null || m[2].split(/\s+/).includes(NO_AUTO_INSTALL)) return line;
      return `${m[1]} ${NO_AUTO_INSTALL}${m[2]}`;
    })
    .join("\n");
}

/**
 * The problems in a hooks folder. Pure: every fact about the machine comes in `env`.
 *
 * @param {object} env
 * @param {string | null} env.hooksPath      core.hooksPath, or null when unset
 * @param {Set<string>} env.declared         hook names lefthook.yml declares
 * @param {Map<string, string>} env.files    hook name -> file text, for the hook files present
 * @param {Set<string>} env.executable       hook names whose file is executable
 * @param {string[]} env.overrides           the OVERRIDE_CONFIGS present in the worktree
 * @param {boolean} env.lefthookConfigEnv    LEFTHOOK_CONFIG is set
 * @param {string | null} [env.lefthookYml]  why lefthook.yml is not exactly HEAD's (or is skip-worktree /
 *                                           assume-unchanged), or null
 * @param {(path: string) => boolean} env.exists
 * @param {string} env.toplevel              the current worktree (git rev-parse --show-toplevel)
 * @param {boolean} env.lefthookOnPath       a `lefthook` executable is on PATH outside node_modules
 * @param {boolean} env.lefthookBinEnv       LEFTHOOK_BIN is set
 * @param {boolean} env.miseLefthook         `mise which lefthook` names an executable
 * @param {boolean} env.localLefthook        <toplevel>/node_modules/.bin/lefthook is executable
 * @param {boolean} env.mintOnPath           a `mint` executable is on PATH
 * @param {boolean} [env.sharedHub]          the checkout is a worktree of the shared hub (or any bare hub)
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
  if (env.lefthookConfigEnv) {
    out.push({
      level: "fail",
      hook: null,
      message:
        "LEFTHOOK_CONFIG is set: lefthook would read that file instead of lefthook.yml, so the wrapper refuses every commit (owner-only, like LEFTHOOK=0). Unset it.",
    });
  }
  if (env.lefthookYml) {
    out.push({
      level: "fail",
      hook: null,
      message: `${env.lefthookYml}: the wrapper refuses every commit until lefthook.yml is HEAD's again (a change to it is the owner's, LEFTHOOK=0). git update-index --no-skip-worktree lefthook.yml; git update-index --no-assume-unchanged lefthook.yml; git checkout HEAD -- lefthook.yml`,
    });
  }
  for (const path of env.overrides) {
    out.push({
      level: "fail",
      hook: null,
      message: `${path} is a lefthook config beside lefthook.yml: a local override can skip every check, so the wrapper refuses every commit. Remove it.`,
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
    } else if (!env.executable.has(name)) {
      // git skips a hook file that is not executable (with only a hint), so every check is skipped.
      out.push({
        level: "fail",
        hook: name,
        message: `${name} is not executable: git skips it, so its checks never run. Run pnpm hooks:install.`,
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
    if (env.sharedHub && hookAutoInstalls(text)) {
      out.push({
        level: "warn",
        hook: name,
        message: `${name} calls lefthook run without ${NO_AUTO_INSTALL}: a commit from any hub worktree whose lefthook.yml differs re-installs the hooks every worktree shares (ACA-2864). Run node packages/academorix/cli/src/core/scripts/hooks/git-hooks.script.mjs guard-hub from one hub worktree.`,
      });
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

/** The build box's shared hub: a bare repository whose worktrees (under /work/worktrees) all share its hooks. */
export const SHARED_HUB = "/work/git/academorix.git";

/** The variable that turns `install` into a no-op for the hooks folder anywhere (`1` only). */
export const SKIP_HOOK_INSTALL_ENV = "ACADEMORIX_SKIP_HOOK_INSTALL";

/**
 * Why `install` must leave the hooks folder alone, or null when it may install. Pure: every fact comes in.
 *
 * A worktree's hooks folder is its common git dir's, so on a shared hub one worktree's install re-points the hooks of
 * every other worktree at its own checkout (ACA-2864). The hub is matched by its path, and also by being bare, so a
 * hub whose core.bare was flipped (29 Nov) or a hub at another path is still caught.
 *
 * @param {object} facts
 * @param {string | null} facts.commonDir  real path of `git rev-parse --git-common-dir`, null when unknown
 * @param {boolean} facts.bare             the common repository is bare (core.bare is true)
 * @param {string | undefined} facts.skipEnv the value of ACADEMORIX_SKIP_HOOK_INSTALL
 * @returns {string | null} the reason to skip, or null to install
 */
export function hookInstallSkip(facts) {
  if (facts.skipEnv === "1") return `${SKIP_HOOK_INSTALL_ENV}=1 is set`;
  if (facts.commonDir === SHARED_HUB) {
    return `this is a worktree of the shared hub ${SHARED_HUB}, whose hooks every worktree shares`;
  }
  if (facts.bare) {
    return `this is a worktree of a bare hub (${facts.commonDir ?? "unknown path"}), whose hooks every worktree shares`;
  }
  return null;
}

/**
 * Why `install-lane` must leave the hooks folder alone, or null when it may install (ACA-2974). Pure: every fact comes in.
 *
 * A box-2 lane clone (/work/lanes/academorix.git) is a bare repository whose worktrees share one hooks folder, so
 * plain `install` skips it like the shared hub and the clone kept only git's sample hooks: no oxfmt, oxlint, gitleaks
 * or commitlint on commit. The fail-closed wrapper bakes in no path (it finds lefthook from the committing worktree),
 * so sharing it is safe; what ACA-2864 forbids is the BUILD BOX's shared hub, which this mode never touches: it refuses
 * that path (and any clone whose common dir is not bare, where plain `install` is right), and honours
 * ACADEMORIX_SKIP_HOOK_INSTALL=1.
 *
 * @param {object} facts the facts `hookInstallFacts` reads
 * @param {string | null} facts.commonDir
 * @param {boolean} facts.bare
 * @param {string | undefined} facts.skipEnv
 * @returns {string | null} the reason to skip, or null to install
 */
export function laneCloneInstallSkip(facts) {
  if (facts.skipEnv === "1") return `${SKIP_HOOK_INSTALL_ENV}=1 is set`;
  if (facts.commonDir === SHARED_HUB) {
    return `this is a worktree of the shared hub ${SHARED_HUB}, whose hooks stay as they are (ACA-2864); install-lane is for a box-2 lane clone`;
  }
  if (!facts.bare) {
    return `${facts.commonDir ?? "this checkout"} is not a bare lane clone; use \`pnpm hooks:install\` there`;
  }
  return null;
}

/** True when the facts name a worktree of the shared hub, or of any bare hub (their hooks folder is shared). */
export function isHubWorktree(facts) {
  return facts.commonDir === SHARED_HUB || facts.bare;
}

/**
 * The facts `hookInstallSkip` needs, read with plain git from `cwd`.
 *
 * @param {string} cwd       a folder inside the checkout
 * @param {NodeJS.ProcessEnv} environ the environment to read ACADEMORIX_SKIP_HOOK_INSTALL from
 * @returns {{ commonDir: string | null, bare: boolean, skipEnv: string | undefined }}
 */
export function hookInstallFacts(cwd, environ) {
  const common = git(cwd, ["rev-parse", "--git-common-dir"]);
  let commonDir = null;
  if (common !== null) {
    try {
      commonDir = realpathSync(resolve(cwd, common));
    } catch {
      commonDir = resolve(cwd, common);
    }
  }
  return {
    commonDir,
    bare: git(cwd, ["config", "--bool", "--get", "core.bare"]) === "true",
    skipEnv: environ[SKIP_HOOK_INSTALL_ENV],
  };
}

function git(root, args, extraEnv = {}) {
  const r = spawnSync("git", args, {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, ...extraEnv },
  });
  return r.status === 0 ? r.stdout.trim() : null;
}

/**
 * Why lefthook.yml is not exactly HEAD's and the index's, or is marked skip-worktree / assume-unchanged (the wrapper
 * refuses then); null when it is, or when there is no lefthook.yml.
 */
function lefthookYmlState(toplevel) {
  if (!existsSync(join(toplevel, "lefthook.yml"))) return null;
  const flags = git(toplevel, ["ls-files", "-v", "lefthook.yml"]);
  if (!flags) return "lefthook.yml is not tracked";
  if (flags !== "H lefthook.yml") {
    return "lefthook.yml is marked skip-worktree or assume-unchanged (git status and git diff hide an edit to it)";
  }
  const head = git(toplevel, ["rev-parse", "--verify", "--quiet", "HEAD:lefthook.yml"], {
    GIT_NO_REPLACE_OBJECTS: "1",
  });
  if (!head) return "lefthook.yml is not in HEAD";
  const index = git(toplevel, ["rev-parse", "--verify", "--quiet", ":lefthook.yml"]);
  const file = git(toplevel, ["hash-object", "--no-filters", "lefthook.yml"]);
  if (head !== index) return "lefthook.yml in the index differs from HEAD's";
  if (head !== file) return "lefthook.yml in the worktree differs from HEAD's";
  return null;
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

/** Something is at `path`, a dangling symlink included. */
function present(path) {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
}

/** `mise which lefthook` names an executable (mise.toml pins lefthook). */
function miseLefthook(root) {
  const r = spawnSync("mise", ["which", "lefthook"], { cwd: root, encoding: "utf8" });
  return r.status === 0 && executable(r.stdout.trim());
}

/** The facts of the checkout at `root` (what `findProblems` reads), or null when it is not a git checkout. */
export function readEnv(root = repoRoot) {
  if (git(root, ["rev-parse", "--is-inside-work-tree"]) !== "true") return null;
  const toplevel = git(root, ["rev-parse", "--show-toplevel"]) ?? root;
  const hooksDir = resolve(root, git(root, ["rev-parse", "--git-path", "hooks"]) ?? ".git/hooks");
  const files = new Map();
  const executableHooks = new Set();
  if (existsSync(hooksDir)) {
    for (const name of readdirSync(hooksDir)) {
      const path = join(hooksDir, name);
      if (!GIT_HOOKS.has(name) || !statSync(path).isFile()) continue;
      files.set(name, readFileSync(path, "utf8"));
      if (executable(path)) executableHooks.add(name);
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
    executable: executableHooks,
    overrides: OVERRIDE_CONFIGS.filter((path) => present(join(toplevel, path))),
    lefthookYml: lefthookYmlState(toplevel),
    lefthookConfigEnv: Boolean(process.env.LEFTHOOK_CONFIG),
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
    sharedHub: isHubWorktree(hookInstallFacts(root, {})),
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

/**
 * `pnpm hooks:install` and `prepare`: write the fail-closed wrapper for every declared hook, move aside dead stale
 * hooks, print the check. On a shared hub worktree, or with ACADEMORIX_SKIP_HOOK_INSTALL=1, it only prints the check
 * and changes nothing in the hooks folder (ACA-2864).
 *
 * @param {object} [options]
 * @param {string} [options.cwd]                 the checkout (default: this repository)
 * @param {NodeJS.ProcessEnv} [options.environ]  the environment (default: process.env)
 * @param {boolean} [options.laneClone]          `install-lane`: install into a bare box-2 lane clone (ACA-2974), never the shared hub
 * @returns {{ code: 0, installed: boolean, skipped: string | null }} skipped is the reason the hooks were left alone
 */
export function install(options = {}) {
  const root = options.cwd ?? repoRoot;
  const environ = options.environ ?? process.env;
  const env = readEnv(root);
  if (env === null) {
    console.log("hooks: not a git checkout; skipped");
    return { code: 0, installed: false, skipped: "not a git checkout" };
  }
  const facts = hookInstallFacts(root, environ);
  const skipped = options.laneClone ? laneCloneInstallSkip(facts) : hookInstallSkip(facts);
  if (skipped !== null) {
    console.log(`hooks: install skipped: ${skipped}; the hooks folder is left as it is (ACA-2864)`);
    print(findProblems(env));
    return { code: 0, installed: false, skipped };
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
  return { code: 0, installed: true, skipped: null };
}

/**
 * `guard-hub`: on the shared hub, rewrite every lefthook hook that lets `lefthook run` re-install the hooks so it
 * passes --no-auto-install (see the header). Each hook is written to a temp file beside it with the same mode, then
 * renamed over it, so a commit running the hook meanwhile reads the old or the new file, never half of one. Foreign
 * hooks and files that are not hooks (`*.sample`, `*.stale-*`, `*.old`) are left alone.
 *
 * @param {object} [options]
 * @param {string} [options.cwd] a folder inside a hub worktree (default: this repository)
 * @returns {{ code: 0 | 1, guarded: string[] }} code 1 outside a hub worktree, where nothing is changed
 */
export function guardHub(options = {}) {
  const cwd = options.cwd ?? repoRoot;
  if (git(cwd, ["rev-parse", "--is-inside-work-tree"]) !== "true") {
    console.log("hooks: guard-hub: not a git checkout; nothing changed");
    return { code: 1, guarded: [] };
  }
  const facts = hookInstallFacts(cwd, {});
  if (!isHubWorktree(facts)) {
    console.log(
      `hooks: guard-hub: ${facts.commonDir ?? cwd} is not the shared hub ${SHARED_HUB} or a bare hub; nothing changed`,
    );
    return { code: 1, guarded: [] };
  }
  const hooksDir = resolve(cwd, git(cwd, ["rev-parse", "--git-path", "hooks"]) ?? "hooks");
  const guarded = [];
  for (const name of existsSync(hooksDir) ? readdirSync(hooksDir).sort() : []) {
    const hookFile = join(hooksDir, name);
    if (!GIT_HOOKS.has(name) || !statSync(hookFile).isFile()) continue;
    const text = readFileSync(hookFile, "utf8");
    if (!hookAutoInstalls(text)) continue;
    const mode = statSync(hookFile).mode & 0o7777;
    const temp = join(hooksDir, `.${name}.guard-hub-${process.pid}`);
    writeFileSync(temp, guardHook(text), { mode });
    chmodSync(temp, mode);
    renameSync(temp, hookFile);
    guarded.push(name);
  }
  console.log(
    guarded.length > 0
      ? `hooks: guard-hub: ${guarded.join(", ")} now call lefthook run ${NO_AUTO_INSTALL} (${hooksDir})`
      : `hooks: guard-hub: every lefthook hook in ${hooksDir} already passes ${NO_AUTO_INSTALL}`,
  );
  return { code: 0, guarded };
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
    if (mode === "install") code = install({ cwd: root }).code;
    else if (mode === "install-lane") code = install({ cwd: root, laneClone: true }).code;
    else if (mode === "guard-hub") code = guardHub({ cwd: root }).code;
    else code = check(root, rest.includes("--strict"));
  } catch (error) {
    // `prepare` must never fail an install over a hook; a check that cannot run fails.
    console.log(`hooks: ${mode} skipped: ${error.message}`);
    code = mode === "install" ? 0 : 1;
  }
  process.exit(code);
}
