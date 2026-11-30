#!/usr/bin/env node
// Git hooks: lefthook owns them (ACA-2147).
//
//   pnpm hooks:install   lefthook install, then move aside dead stale hooks, then the check (also `prepare`)
//   pnpm hooks:check     report hooks that would not run lefthook; --strict exits 1 when there is one
//   node tools/scripts/git-hooks.mjs guard-hub
//                        build box only: make the shared hub's lefthook hooks call `lefthook run --no-auto-install`
//
// Why: `lefthook install` writes one shell script per hook into the hooks folder that every worktree of a clone
// shares (`git rev-parse --git-path hooks`). Each script bakes in the absolute path of the lefthook binary of the
// checkout it was installed from, then falls back through a chain of runners. When that checkout is gone (a removed
// worktree) and no `lefthook` is on PATH, the chain reaches `mint run csjones/lefthook-plugin` (the Swift "Mint"
// runner). On a Mac with the Mintlify docs CLI installed, which is also called `mint`, that prints the Mintlify help
// and refuses every push. A hook whose name lefthook.yml no longer declares (pre-push was dropped: no pre-push by
// policy) is never rewritten by `lefthook install`, so it keeps its dead path for good.
//
// install  runs `lefthook install`; moves aside (renames to `<hook>.stale-<yyyy-mm-dd>`, never deletes) a lefthook
//          hook that lefthook.yml does not declare and whose baked binary is gone; then prints the check. It never
//          fails `pnpm install`: no git checkout (a Docker build, a tarball) or no lefthook is a note, not an error.
//          It changes nothing in the hooks folder (no `lefthook install`, no move aside, only the check) when the
//          checkout is a worktree of the build box's shared hub (/work/git/academorix.git, or any bare hub: every
//          worktree shares its hooks, and one worktree's install re-pointed them all, twice on 30 Nov, ACA-2864) or
//          when ACADEMORIX_SKIP_HOOK_INSTALL=1 is set. A normal clone (a developer laptop) installs as before.
//          lefthook's own npm postinstall would run `lefthook install` behind this guard, so pnpm-workspace.yaml
//          denies its build (allowBuilds lefthook: false).
// check    warns when: core.hooksPath is set (lefthook's hooks folder is bypassed); a declared hook is missing or is
//          not lefthook's; a lefthook hook cannot find a lefthook binary (the chain would fall through, to `mint`
//          when it is on PATH); pre-push exists and is not lefthook's; in a worktree of the shared hub, a lefthook
//          hook still lets `lefthook run` re-install the hooks.
// guard-hub
//          `install` is not the only path that writes hooks: lefthook 2.x `run` (what every hook calls) re-installs
//          them when the committing checkout's lefthook.yml changed since the last install. On the hub that is a
//          commit from any worktree on another branch (30 Nov 04:58, ACA-2864). lefthook.yml sets no_auto_install,
//          which covers branches that carry it; for branches on an older lefthook.yml, guard-hub rewrites each
//          lefthook hook in the hub's hooks folder so its last line reads `call_lefthook run --no-auto-install
//          "<hook>"` (a temp file renamed over the hook, same mode). It refuses outside a hub worktree. A
//          deliberate re-sync is `lefthook install` from one chosen hub worktree, then guard-hub again.
//
// Only lefthook installs git hooks here. No docs tool (Mintlify, Sanity, ...) and no other package script may write
// into the hooks folder or set core.hooksPath.
import { spawnSync } from "node:child_process";
import {
  accessSync,
  chmodSync,
  constants,
  existsSync,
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
const root = resolve(here, "../..");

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
 * What a hook file is. A lefthook hook defines `call_lefthook` and ends `call_lefthook run "<hook>"`; its baked
 * binary is the absolute path in the `elif /abs/path/lefthook -h` branch (absent when lefthook was installed from a
 * global binary).
 */
export function inspectHook(text) {
  const lefthook = /\bcall_lefthook\s*\(\)/.test(text) && /\bcall_lefthook run\b/.test(text);
  const baked = /^\s*elif (\/\S*lefthook) -h >\/dev\/null 2>&1\s*$/m.exec(text);
  const runs = /\bcall_lefthook run (?:--[a-z-]+ )*"([^"]+)"/.exec(text);
  return { lefthook, bakedBin: baked ? baked[1] : null, runs: runs ? runs[1] : null };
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
 * @param {(path: string) => boolean} env.exists
 * @param {boolean} env.lefthookOnPath       a `lefthook` executable is on PATH (the hook's first fallback)
 * @param {boolean} env.lefthookBinEnv       LEFTHOOK_BIN is set
 * @param {boolean} env.localLefthook        <checkout>/node_modules/lefthook/bin/index.js exists (a later fallback)
 * @param {boolean} env.mintOnPath           a `mint` executable is on PATH
 * @param {boolean} [env.sharedHub]          the checkout is a worktree of the shared hub (or any bare hub)
 * @returns {{ level: "warn" | "stale", hook: string | null, message: string }[]}
 */
export function findProblems(env) {
  const out = [];
  if (env.hooksPath) {
    out.push({
      level: "warn",
      hook: null,
      message: `core.hooksPath is set to ${env.hooksPath}: git ignores lefthook's hooks. Unset it (git config --unset core.hooksPath) and run pnpm hooks:install.`,
    });
  }
  const resolvesElsewhere = env.lefthookBinEnv || env.lefthookOnPath || env.localLefthook;
  for (const name of env.declared) {
    const text = env.files.get(name);
    if (text === undefined) {
      out.push({
        level: "warn",
        hook: name,
        message: `${name} is declared in lefthook.yml but not installed. Run pnpm hooks:install.`,
      });
    } else if (!inspectHook(text).lefthook) {
      out.push({
        level: "warn",
        hook: name,
        message: `${name} is not lefthook's hook. Move it aside and run pnpm hooks:install.`,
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
        message: `${name} calls lefthook run without ${NO_AUTO_INSTALL}: a commit from any hub worktree whose lefthook.yml differs re-installs the hooks every worktree shares (ACA-2864). Run node tools/scripts/git-hooks.mjs guard-hub from one hub worktree.`,
      });
    }
    const dead = hook.bakedBin !== null && !env.exists(hook.bakedBin);
    if (dead && !resolvesElsewhere) {
      const fallThrough = env.mintOnPath
        ? " Its fallback chain ends at `mint run`, which here is the Mintlify CLI and refuses the git command."
        : "";
      out.push({
        level: "warn",
        hook: name,
        message: `${name} points at a lefthook that is gone (${hook.bakedBin}) and no lefthook is on PATH.${fallThrough} Run pnpm hooks:install.`,
      });
    }
    if (!env.declared.has(name)) {
      out.push({
        level: "stale",
        hook: name,
        message: `${name} is a lefthook hook that lefthook.yml no longer declares${dead ? ", and its lefthook is gone" : ""}.`,
      });
    }
  }
  return out;
}

/** The stale hooks `install` moves aside: lefthook's, not declared, baked binary gone. */
export function staleToMove(env) {
  const names = [];
  for (const [name, text] of env.files) {
    const hook = inspectHook(text);
    if (
      hook.lefthook &&
      !env.declared.has(name) &&
      hook.bakedBin !== null &&
      !env.exists(hook.bakedBin)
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
 * A worktree's hooks folder is its common git dir's, so on a shared hub one worktree's `lefthook install` re-points
 * the hooks of every other worktree at its own checkout (ACA-2864). The hub is matched by its path, and also by being
 * bare, so a hub whose core.bare was flipped (29 Nov) or a hub at another path is still caught.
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
  const common = git(["rev-parse", "--git-common-dir"], cwd);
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
    bare: git(["config", "--bool", "--get", "core.bare"], cwd) === "true",
    skipEnv: environ[SKIP_HOOK_INSTALL_ENV],
  };
}

function git(args, cwd = root) {
  const r = spawnSync("git", args, { cwd, encoding: "utf8" });
  return r.status === 0 ? r.stdout.trim() : null;
}

function onPath(command) {
  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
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

/** The facts of the checkout at `cwd` (what `findProblems` reads), or null when it is not a git checkout. */
export function readEnv(cwd = root) {
  if (git(["rev-parse", "--is-inside-work-tree"], cwd) !== "true") return null;
  const hooksDir = resolve(cwd, git(["rev-parse", "--git-path", "hooks"], cwd) ?? ".git/hooks");
  const files = new Map();
  if (existsSync(hooksDir)) {
    for (const name of readdirSync(hooksDir)) {
      const path = join(hooksDir, name);
      if (!GIT_HOOKS.has(name) || !statSync(path).isFile()) continue;
      files.set(name, readFileSync(path, "utf8"));
    }
  }
  const lefthookYml = existsSync(join(cwd, "lefthook.yml"))
    ? readFileSync(join(cwd, "lefthook.yml"), "utf8")
    : "";
  return {
    hooksDir,
    hooksPath: git(["config", "--get", "core.hooksPath"], cwd),
    declared: declaredHooks(lefthookYml),
    files,
    exists: existsSync,
    // A pnpm script puts node_modules/.bin on PATH; a git hook does not, so look past it.
    lefthookOnPath: onPathOutsideNodeModules("lefthook"),
    lefthookBinEnv: Boolean(process.env.LEFTHOOK_BIN),
    localLefthook: existsSync(
      join(git(["rev-parse", "--show-toplevel"], cwd) ?? cwd, "node_modules/lefthook/bin/index.js"),
    ),
    mintOnPath: onPath("mint"),
    sharedHub: isHubWorktree(hookInstallFacts(cwd, {})),
  };
}

function onPathOutsideNodeModules(command) {
  const saved = process.env.PATH;
  try {
    process.env.PATH = (saved ?? "")
      .split(delimiter)
      .filter((dir) => !dir.includes("node_modules"))
      .join(delimiter);
    return onPath(command);
  } finally {
    process.env.PATH = saved;
  }
}

function print(problems) {
  for (const p of problems)
    console.log(`hooks: ${p.level === "warn" ? "WARNING" : "note"}: ${p.message}`);
  if (problems.length === 0) console.log("hooks: ok (lefthook owns the git hooks)");
}

function runLefthookInstall(cwd) {
  const r = spawnSync("lefthook", ["install"], { cwd, stdio: "inherit" });
  return !r.error && r.status === 0;
}

/**
 * `pnpm hooks:install` and `prepare`: lefthook install, move aside dead stale hooks, print the check. On a shared hub
 * worktree, or with ACADEMORIX_SKIP_HOOK_INSTALL=1, it only prints the check and changes nothing in the hooks folder.
 *
 * @param {object} [options]
 * @param {string} [options.cwd]                 the checkout (default: this repository)
 * @param {NodeJS.ProcessEnv} [options.environ]  the environment (default: process.env)
 * @param {(cwd: string) => boolean} [options.lefthookInstall] runs `lefthook install`, true when it ran
 * @returns {{ code: 0, installed: boolean, skipped: string | null }} skipped is the reason the hooks were left alone
 */
export function install(options = {}) {
  const cwd = options.cwd ?? root;
  const environ = options.environ ?? process.env;
  const lefthookInstall = options.lefthookInstall ?? runLefthookInstall;
  const before = readEnv(cwd);
  if (before === null) {
    console.log("hooks: not a git checkout; skipped");
    return { code: 0, installed: false, skipped: "not a git checkout" };
  }
  const skipped = hookInstallSkip(hookInstallFacts(cwd, environ));
  if (skipped !== null) {
    console.log(
      `hooks: lefthook install skipped: ${skipped}; the hooks folder is left as it is (ACA-2864)`,
    );
    print(findProblems(before));
    return { code: 0, installed: false, skipped };
  }
  const installed = lefthookInstall(cwd);
  if (!installed) {
    console.log(
      "hooks: lefthook install did not run (pnpm install puts it in node_modules/.bin); hooks unchanged",
    );
  }
  const env = readEnv(cwd);
  const stamp = new Date().toISOString().slice(0, 10);
  for (const name of staleToMove(env)) {
    const from = join(env.hooksDir, name);
    const to = `${from}.stale-${stamp}`;
    try {
      renameSync(from, to);
      console.log(
        `hooks: moved aside ${name} (lefthook.yml does not declare it and its lefthook is gone) -> ${to}`,
      );
      env.files.delete(name);
    } catch (error) {
      console.log(`hooks: could not move aside ${name}: ${error.message}`);
    }
  }
  print(findProblems(env));
  return { code: 0, installed, skipped: null };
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
  const cwd = options.cwd ?? root;
  if (git(["rev-parse", "--is-inside-work-tree"], cwd) !== "true") {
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
  const hooksDir = resolve(cwd, git(["rev-parse", "--git-path", "hooks"], cwd) ?? "hooks");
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

function check(strict) {
  const env = readEnv();
  if (env === null) {
    console.log("hooks: not a git checkout; nothing to check");
    return 0;
  }
  const problems = findProblems(env);
  print(problems);
  return strict && problems.some((p) => p.level === "warn") ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [mode = "check", ...rest] = process.argv.slice(2);
  let code = 0;
  try {
    if (mode === "install") code = install().code;
    else if (mode === "guard-hub") code = guardHub().code;
    else code = check(rest.includes("--strict"));
  } catch (error) {
    // `prepare` must never fail an install over a hook.
    console.log(`hooks: ${mode} skipped: ${error.message}`);
    code = mode === "install" ? 0 : 1;
  }
  process.exit(code);
}
