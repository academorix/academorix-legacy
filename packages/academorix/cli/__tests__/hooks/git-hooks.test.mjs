// node --test packages/academorix/cli/__tests__/hooks/git-hooks.test.mjs  (pnpm academorix test hooks)
//
// ACA-2147: a lefthook hook baked to a removed worktree, with no lefthook on PATH, falls through lefthook's runner
// chain to `mint run`, which on a Mac is the Mintlify CLI and refuses every push. git-hooks.mjs finds such hooks,
// and `install` moves aside the stale ones lefthook.yml no longer declares.
// ACA-2654 (CTO hook ruling 28 Nov): lefthook's stock wrapper exits 0 when it finds no lefthook, so the check FAILS on
// it, on a hook baked into another worktree and on one whose binary is gone; only the fail-closed wrapper passes, and
// only byte for byte: lines added after the marker, an older wrapper or another hook's wrapper fail too. A declared
// hook that is not executable fails (git skips it); LEFTHOOK_CONFIG set, or a lefthook config file beside lefthook.yml
// (lefthook-local.yml, .lefthook-local.yml ...), fails, and the wrapper refuses every commit then.
// The wrapper's behaviour in a real repository is packages/academorix/cli/__tests__/gen/hooks-wrapper.test.mjs.
//
// ACA-2864: on the build box every worktree shares the hub's hooks folder, so `install` leaves it alone in a worktree
// of the shared hub (or any bare hub) and when ACADEMORIX_SKIP_HOOK_INSTALL=1; a normal clone installs the wrapper.
// The install tests run on throwaway repositories under the OS temp folder, so they never touch this checkout's hooks.
//
// ACA-2864 round 1: `lefthook run` (a stock hook) re-installs the hooks when the committing checkout's lefthook.yml
// changed, so a commit from a hub worktree on another branch re-pointed the hub (30 Nov 04:58). lefthook.yml sets
// no_auto_install, the wrapper passes --no-auto-install, and `guard-hub` makes the hub's stock hooks pass it for
// branches on an older lefthook.yml. The end-to-end tests drive the workspace's real lefthook on a throwaway bare hub.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  NO_AUTO_INSTALL,
  OVERRIDE_CONFIGS,
  SHARED_HUB,
  SKIP_HOOK_INSTALL_ENV,
  WRAPPER_MARKER,
  declaredHooks,
  findProblems,
  guardHook,
  guardHub,
  hookAutoInstalls,
  hookInstallFacts,
  hookInstallSkip,
  inspectHook,
  install,
  isHubWorktree,
  laneCloneInstallSkip,
  readEnv,
  staleToMove,
  wrapperScript,
} from "../../src/core/scripts/hooks/git-hooks.script.mjs";

// A git hook exports the repository it runs in; a fixture must never inherit it (29 Nov: a test rewrote the hub).
for (const name of [
  "GIT_DIR",
  "GIT_WORK_TREE",
  "GIT_INDEX_FILE",
  "GIT_COMMON_DIR",
  "GIT_OBJECT_DIRECTORY",
  "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  "GIT_PREFIX",
]) {
  delete process.env[name];
}

/** A hook as lefthook 2.2.2 writes it (trimmed to the parts the scan reads). */
function lefthookHook(name, baked) {
  return `#!/bin/sh

if [ "$LEFTHOOK" = "0" ]; then
  exit 0
fi

call_lefthook()
{
  if test -n "$LEFTHOOK_BIN"
  then
    "$LEFTHOOK_BIN" "$@"
  elif lefthook -h >/dev/null 2>&1
  then
    lefthook "$@"
${baked ? `  elif ${baked} -h >/dev/null 2>&1\n  then\n    ${baked} "$@"\n` : ""}  else
    if command -v mint >/dev/null 2>&1
    then
      mint run csjones/lefthook-plugin "$@"
    fi
  fi
}

call_lefthook run "${name}" "$@"
`;
}

const DEAD =
  "/work/worktrees/gone/node_modules/.pnpm/lefthook-darwin-arm64@2.2.2/node_modules/lefthook-darwin-arm64/bin/lefthook";
const LIVE =
  "/repo/node_modules/.pnpm/lefthook-darwin-arm64@2.2.2/node_modules/lefthook-darwin-arm64/bin/lefthook";
/** A live binary inside another worktree of the same clone. */
const OTHER =
  "/work/worktrees/other/node_modules/.pnpm/lefthook-linux-x64@2.2.2/node_modules/lefthook-linux-x64/bin/lefthook";

function env(files, overrides = {}) {
  return {
    hooksPath: null,
    declared: new Set(["pre-commit", "commit-msg"]),
    files: new Map(Object.entries(files)),
    executable: new Set(Object.keys(files)),
    overrides: [],
    lefthookConfigEnv: false,
    exists: (path) => path === LIVE || path === OTHER,
    toplevel: "/repo",
    lefthookOnPath: false,
    lefthookBinEnv: false,
    miseLefthook: false,
    localLefthook: true,
    mintOnPath: true,
    ...overrides,
  };
}

const wrapped = () => ({
  "pre-commit": wrapperScript("pre-commit"),
  "commit-msg": wrapperScript("commit-msg"),
});

test("declaredHooks reads this repository's lefthook.yml: pre-commit and commit-msg, no pre-push", () => {
  const text = readFileSync(new URL("../../../../../lefthook.yml", import.meta.url), "utf8");
  const declared = declaredHooks(text);
  assert.ok(declared.has("pre-commit"));
  assert.ok(declared.has("commit-msg"));
  assert.ok(
    !declared.has("pre-push"),
    "no pre-push by policy: the gate runs on the testbed and in CI",
  );
  assert.deepEqual(
    [...declaredHooks("min_version: 2\npre-push:\n  jobs: []\nremotes:\n")],
    ["pre-push"],
  );
});

test("inspectHook tells lefthook's hook from a foreign one and reads the baked binary", () => {
  assert.deepEqual(inspectHook(lefthookHook("pre-push", DEAD)), {
    lefthook: true,
    failClosed: false,
    bakedBin: DEAD,
    runs: "pre-push",
  });
  assert.deepEqual(inspectHook(lefthookHook("pre-commit", null)), {
    lefthook: true,
    failClosed: false,
    bakedBin: null,
    runs: "pre-commit",
  });
  assert.deepEqual(inspectHook(wrapperScript("commit-msg")), {
    lefthook: true,
    failClosed: true,
    bakedBin: null,
    runs: "commit-msg",
  });
  assert.equal(inspectHook("#!/bin/sh\nmint validate\n").lefthook, false);
});

test("the fail-closed wrapper bakes in no path and refuses when no lefthook is found", () => {
  for (const hook of ["pre-commit", "commit-msg"]) {
    const text = wrapperScript(hook);
    assert.doesNotMatch(text, /node_modules\/\.pnpm|\/work\/|\/Users\/|\/home\//, hook);
    assert.match(text, /\$LEFTHOOK_BIN/);
    assert.match(text, /mise which lefthook/);
    assert.match(text, /git rev-parse --show-toplevel/);
    assert.match(text, /node_modules\/\.bin\/lefthook/);
    assert.match(
      text,
      /if \[ "\$LEFTHOOK" = "0" \]; then\n {2}exit 0\nfi/,
      "LEFTHOOK=0 stays the owner-only bypass",
    );
    assert.match(text, /return 1\n\}/, "no lefthook: exit 1");
    assert.doesNotMatch(text, /Can't find lefthook in PATH/);
    assert.ok(
      text.trimEnd().endsWith(`call_lefthook run --no-auto-install "${hook}" "$@"`),
      "lefthook never rewrites the shared hooks, whatever the committing worktree's lefthook.yml says",
    );
  }
  // The resolution order: LEFTHOOK_BIN, PATH, mise, this worktree's node_modules.
  const text = wrapperScript("pre-commit");
  const order = [
    '"$LEFTHOOK_BIN" "$@"',
    "if lefthook -h >/dev/null 2>&1",
    'lefthook_bin="$(mise which lefthook',
    '"$worktree/node_modules/.bin/lefthook" "$@"',
  ];
  const at = order.map((needle) => text.indexOf(needle));
  assert.ok(
    at.every((i) => i > 0),
    JSON.stringify(at),
  );
  assert.deepEqual(
    [...at].sort((a, b) => a - b),
    at,
  );
  assert.throws(() => wrapperScript("not-a-hook"));
});

test("the wrapper refuses LEFTHOOK_CONFIG, a worktree without lefthook.yml and every other lefthook config file", () => {
  for (const hook of ["pre-commit", "commit-msg"]) {
    const text = wrapperScript(hook);
    // The refusals come after the owner's LEFTHOOK=0 and before lefthook is called.
    const bypass = text.indexOf('if [ "$LEFTHOOK" = "0" ]; then');
    const config = text.indexOf('if [ -n "$LEFTHOOK_CONFIG" ]; then\n');
    const yml = text.indexOf('[ ! -f "$worktree/lefthook.yml" ]');
    const local = text.indexOf('for dir in "$worktree" "$worktree/.config"; do');
    const call = text.indexOf("call_lefthook()");
    assert.ok(bypass > 0 && bypass < config && config < yml && yml < local && local < call, hook);
    assert.match(text.slice(config, call), /LEFTHOOK_CONFIG is set[^]*?exit 1\n/);
    assert.match(text, /for name in lefthook \.lefthook lefthook-local \.lefthook-local; do/);
    assert.match(text, /for ext in yml yaml json jsonc toml; do/);
    assert.match(text, /if \[ "\$file" != "\$worktree\/lefthook\.yml" \]/);
  }
  // The wrapper's loops cover exactly OVERRIDE_CONFIGS: every name lefthook 2.2.2 reads besides lefthook.yml.
  const covered = ["", ".config/"].flatMap((dir) =>
    ["lefthook", ".lefthook", "lefthook-local", ".lefthook-local"].flatMap((name) =>
      ["yml", "yaml", "json", "jsonc", "toml"].map((ext) => `${dir}${name}.${ext}`),
    ),
  );
  assert.deepEqual(
    OVERRIDE_CONFIGS,
    covered.filter((path) => path !== "lefthook.yml"),
  );
  for (const path of [
    "lefthook-local.yml",
    ".lefthook-local.yml",
    ".config/lefthook-local.toml",
    ".lefthook.yml",
  ]) {
    assert.ok(OVERRIDE_CONFIGS.includes(path), path);
  }
  assert.ok(!OVERRIDE_CONFIGS.includes("lefthook.yml"));
});

test("hooks:check fails on LEFTHOOK_CONFIG and on a lefthook config file beside lefthook.yml", () => {
  const set = findProblems(env(wrapped(), { lefthookConfigEnv: true }));
  assert.deepEqual(
    set.map((p) => p.level),
    ["fail"],
  );
  assert.match(set[0].message, /LEFTHOOK_CONFIG is set/);
  const local = findProblems(
    env(wrapped(), { overrides: ["lefthook-local.yml", ".lefthook-local.yml"] }),
  );
  assert.deepEqual(
    local.map((p) => p.level),
    ["fail", "fail"],
  );
  assert.match(local[0].message, /^lefthook-local\.yml is a lefthook config beside lefthook\.yml/);
  assert.match(local[1].message, /^\.lefthook-local\.yml is a lefthook config/);
});

test("a declared wrapper that is not executable fails: git skips it, so no check runs", () => {
  const problems = findProblems(env(wrapped(), { executable: new Set(["commit-msg"]) }));
  assert.deepEqual(
    problems.map((p) => [p.hook, p.level]),
    [["pre-commit", "fail"]],
  );
  assert.match(problems[0].message, /pre-commit is not executable/);
});

test("the ACA-2147 case: a stale pre-push baked to a removed worktree fails and names mint", () => {
  const problems = findProblems(
    env({
      ...wrapped(),
      "pre-push": lefthookHook("pre-push", DEAD),
    }),
  );
  const fail = problems.find((p) => p.level === "fail" && p.hook === "pre-push");
  assert.ok(fail, "a dead pre-push fails the check");
  assert.match(fail.message, /mint run/);
  assert.ok(problems.some((p) => p.level === "stale" && p.hook === "pre-push"));
  assert.deepEqual(staleToMove(env({ "pre-push": lefthookHook("pre-push", DEAD) })), ["pre-push"]);
});

test("a declared hook baked into another worktree, or at a binary that is gone, fails however lefthook resolves", () => {
  for (const way of [
    {},
    { lefthookOnPath: true },
    { lefthookBinEnv: true },
    { miseLefthook: true },
  ]) {
    const problems = findProblems(
      env(
        {
          "pre-commit": lefthookHook("pre-commit", OTHER),
          "commit-msg": lefthookHook("commit-msg", DEAD),
        },
        way,
      ),
    );
    const label = JSON.stringify(way);
    const other = problems.find((p) => p.hook === "pre-commit");
    assert.equal(other?.level, "fail", label);
    assert.match(other.message, /another worktree/, label);
    const dead = problems.find((p) => p.hook === "commit-msg");
    assert.equal(dead?.level, "fail", label);
    assert.match(dead.message, /gone/, label);
  }
});

test("lefthook's stock wrapper fails the check even with a live binary in this worktree: it exits 0 without lefthook", () => {
  const problems = findProblems(
    env({
      "pre-commit": lefthookHook("pre-commit", LIVE),
      "commit-msg": lefthookHook("commit-msg", null),
    }),
  );
  assert.deepEqual(
    problems.map((p) => [p.hook, p.level]),
    [
      ["pre-commit", "fail"],
      ["commit-msg", "fail"],
    ],
  );
  assert.match(problems[0].message, /stock wrapper/);
});

test("the fail-closed wrapper passes; with no lefthook reachable it warns that commits are refused", () => {
  assert.deepEqual(findProblems(env(wrapped())), []);
  for (const way of ["lefthookOnPath", "lefthookBinEnv", "miseLefthook", "localLefthook"]) {
    const only = {
      lefthookOnPath: false,
      lefthookBinEnv: false,
      miseLefthook: false,
      localLefthook: false,
    };
    assert.deepEqual(findProblems(env(wrapped(), { ...only, [way]: true })), [], way);
  }
  const none = findProblems(env(wrapped(), { localLefthook: false }));
  assert.deepEqual(
    none.map((p) => p.level),
    ["warn", "warn"],
  );
  assert.match(none[0].message, /refused/);
});

test("a declared hook that is not byte for byte its wrapper fails: lines added after the marker", () => {
  for (const tampered of [
    wrapperScript("pre-commit").replace(WRAPPER_MARKER, `${WRAPPER_MARKER}\nexit 0`),
    `${wrapperScript("pre-commit")}exit 0\n`,
    wrapperScript("pre-commit").replace(" --no-auto-install", ""),
  ]) {
    const files = { ...wrapped(), "pre-commit": tampered };
    assert.equal(inspectHook(tampered).failClosed, true, "it still looks like the wrapper");
    const problems = findProblems(env(files));
    assert.deepEqual(
      problems.map((p) => [p.hook, p.level]),
      [["pre-commit", "fail"]],
      tampered,
    );
    assert.match(problems[0].message, /not exactly the fail-closed wrapper/);
  }
});

test("a declared hook that is not byte for byte its wrapper fails: commit-msg's wrapper installed as pre-commit", () => {
  const problems = findProblems(
    env({ "pre-commit": wrapperScript("commit-msg"), "commit-msg": wrapperScript("commit-msg") }),
  );
  assert.deepEqual(
    problems.map((p) => [p.hook, p.level]),
    [["pre-commit", "fail"]],
  );
  assert.match(problems[0].message, /another hook's/);
});

test("install moves aside an undeclared stock hook that is dead or baked into another worktree", () => {
  assert.deepEqual(
    staleToMove(env({ "pre-push": lefthookHook("pre-push", DEAD) }, { lefthookOnPath: true })),
    ["pre-push"],
  );
  assert.deepEqual(staleToMove(env({ "post-merge": lefthookHook("post-merge", OTHER) })), [
    "post-merge",
  ]);
  assert.deepEqual(staleToMove(env({ "post-merge": wrapperScript("post-merge") })), []);
});

test("install never moves a declared hook, a live stale hook, or a foreign hook", () => {
  const files = {
    "pre-commit": lefthookHook("pre-commit", DEAD),
    "post-merge": lefthookHook("post-merge", LIVE),
    "pre-push": "#!/bin/sh\nexec mint run something\n",
  };
  assert.deepEqual(staleToMove(env(files)), []);
});

test("a foreign pre-push warns; a foreign declared hook fails; a missing declared hook fails", () => {
  const problems = findProblems(
    env({ "pre-commit": "#!/bin/sh\nexit 0\n", "pre-push": "#!/bin/sh\nmint\n" }),
  );
  assert.ok(
    problems.some(
      (p) => p.hook === "pre-push" && p.level === "warn" && /not lefthook's/.test(p.message),
    ),
  );
  assert.ok(
    problems.some(
      (p) => p.hook === "pre-commit" && p.level === "fail" && /not lefthook's/.test(p.message),
    ),
  );
  assert.ok(
    problems.some(
      (p) => p.hook === "commit-msg" && p.level === "fail" && /not installed/.test(p.message),
    ),
  );
});

test("core.hooksPath set fails (no hook runs); a clean folder has no problems", () => {
  assert.deepEqual(findProblems(env(wrapped())), []);
  const problems = findProblems(env(wrapped(), { hooksPath: ".githooks" }));
  assert.equal(problems.length, 1);
  assert.equal(problems[0].level, "fail");
  assert.match(problems[0].message, /core\.hooksPath/);
});

test("package.json: prepare runs the hooks installer, and no script installs another hook manager", () => {
  const pkg = JSON.parse(
    readFileSync(new URL("../../../../../package.json", import.meta.url), "utf8"),
  );
  assert.match(pkg.scripts.prepare, /academorix\.mjs hooks install/);
  for (const [name, run] of Object.entries(pkg.scripts)) {
    assert.doesNotMatch(
      run,
      /husky|simple-git-hooks|core\.hooksPath|\.git\/hooks|\bmint\b/,
      `script ${name}`,
    );
  }
});

test("hookInstallSkip: a worktree of the shared hub path skips, even when core.bare reads false", () => {
  const reason = hookInstallSkip({ commonDir: SHARED_HUB, bare: false, skipEnv: undefined });
  assert.ok(reason, "the shared hub is never re-pointed");
  assert.match(reason, /shared hub \/work\/git\/academorix\.git/);
  assert.equal(SHARED_HUB, "/work/git/academorix.git");
});

test("hookInstallSkip: ACADEMORIX_SKIP_HOOK_INSTALL=1 skips in a normal clone; other values do not", () => {
  const clone = { commonDir: "/home/dev/academorix/.git", bare: false };
  assert.equal(SKIP_HOOK_INSTALL_ENV, "ACADEMORIX_SKIP_HOOK_INSTALL");
  assert.match(hookInstallSkip({ ...clone, skipEnv: "1" }) ?? "", /ACADEMORIX_SKIP_HOOK_INSTALL=1/);
  for (const value of [undefined, "", "0"]) {
    assert.equal(hookInstallSkip({ ...clone, skipEnv: value }), null, `value ${String(value)}`);
  }
});

test("hookInstallSkip: a worktree of a bare hub at another path skips", () => {
  const reason = hookInstallSkip({ commonDir: "/srv/hub.git", bare: true, skipEnv: undefined });
  assert.match(reason ?? "", /bare hub \(\/srv\/hub\.git\)/);
});

test("hookInstallSkip: a normal clone installs", () => {
  assert.equal(
    hookInstallSkip({ commonDir: "/home/dev/academorix/.git", bare: false, skipEnv: undefined }),
    null,
  );
});

test("lefthook.yml turns off lefthook run's implicit install (no_auto_install: true at the top level)", () => {
  const text = readFileSync(new URL("../../../../../lefthook.yml", import.meta.url), "utf8");
  assert.match(text, /^no_auto_install: true$/m, "a commit must never rewrite the hooks folder");
  assert.doesNotMatch(text, /^no_auto_install: false$/m);
});

test("guardHook adds --no-auto-install to lefthook's run line, keeps the rest, and is idempotent", () => {
  const hook = lefthookHook("pre-commit", LIVE);
  assert.equal(NO_AUTO_INSTALL, "--no-auto-install");
  assert.equal(hookAutoInstalls(hook), true, "lefthook 2.2.2's template re-installs on run");
  const guarded = guardHook(hook);
  assert.match(guarded, /^call_lefthook run --no-auto-install "pre-commit" "\$@"$/m);
  assert.equal(guarded.replace(" --no-auto-install", ""), hook, "only the flag is added");
  assert.equal(hookAutoInstalls(guarded), false);
  assert.equal(guardHook(guarded), guarded, "a guarded hook stays as it is");
  assert.deepEqual(inspectHook(guarded), {
    lefthook: true,
    failClosed: false,
    bakedBin: LIVE,
    runs: "pre-commit",
  });
  const foreign = "#!/bin/sh\ncall_lefthook run pre-commit\n";
  assert.equal(guardHook(foreign), foreign, "a hook that is not lefthook's is never rewritten");
  assert.equal(hookAutoInstalls(foreign), false);
});

test("isHubWorktree: the shared hub path or a bare hub, never a normal clone", () => {
  assert.equal(isHubWorktree({ commonDir: SHARED_HUB, bare: false }), true);
  assert.equal(isHubWorktree({ commonDir: "/srv/hub.git", bare: true }), true);
  assert.equal(isHubWorktree({ commonDir: "/home/dev/academorix/.git", bare: false }), false);
});

test("check warns in a hub worktree when a hook still lets lefthook run re-install, and not on a laptop", () => {
  const unguarded = {
    "pre-commit": lefthookHook("pre-commit", LIVE),
    "commit-msg": lefthookHook("commit-msg", LIVE),
  };
  // A stock hook also FAILS the check (it exits 0 without lefthook, ACA-2654); this test reads the hub warning only.
  const warnings = (problems) => problems.filter((p) => p.level === "warn");
  const problems = warnings(findProblems(env(unguarded, { sharedHub: true })));
  assert.deepEqual(problems.map((p) => [p.level, p.hook]).sort(), [
    ["warn", "commit-msg"],
    ["warn", "pre-commit"],
  ]);
  assert.match(problems[0].message, /--no-auto-install/);
  assert.match(problems[0].message, /guard-hub/);
  const guarded = Object.fromEntries(
    Object.entries(unguarded).map(([name, text]) => [name, guardHook(text)]),
  );
  assert.deepEqual(warnings(findProblems(env(guarded, { sharedHub: true }))), []);
  assert.deepEqual(
    warnings(findProblems(env(unguarded, { sharedHub: false }))),
    [],
    "a laptop clone",
  );
  assert.deepEqual(
    findProblems(env(wrapped(), { sharedHub: true })),
    [],
    "the wrapper passes the flag",
  );
});

// --- throwaway repositories -------------------------------------------------------------------------------------

const scratch = mkdtempSync(join(tmpdir(), "git-hooks-test-"));
after(() => {
  const target = realpathSync(scratch);
  // Delete guard: only the folder this file made, under the OS temp folder, with its prefix.
  if (target.startsWith(realpathSync(tmpdir())) && basename(target).startsWith("git-hooks-test-")) {
    rmSync(target, { recursive: true, force: true });
  }
});

const fixtureEnv = {
  ...process.env,
  GIT_AUTHOR_NAME: "fixture",
  GIT_AUTHOR_EMAIL: "fixture@example.invalid",
  GIT_COMMITTER_NAME: "fixture",
  GIT_COMMITTER_EMAIL: "fixture@example.invalid",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: join(scratch, "no-global-gitconfig"),
};

function sh(cwd, args) {
  const r = spawnSync("git", args, { cwd, env: fixtureEnv, encoding: "utf8" });
  assert.equal(r.status, 0, `git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout.trim();
}

const LEFTHOOK_YML = readFileSync(new URL("../../../../../lefthook.yml", import.meta.url), "utf8");

/** A normal clone with one commit holding lefthook.yml, plus a bare hub cloned from it with one worktree. */
function fixtures(name) {
  const base = join(scratch, name);
  const clone = join(base, "clone");
  mkdirSync(clone, { recursive: true });
  sh(clone, ["init", "-q"]);
  writeFileSync(join(clone, "lefthook.yml"), LEFTHOOK_YML);
  sh(clone, ["add", "lefthook.yml"]);
  sh(clone, ["commit", "-q", "-m", "init"]);
  const hub = join(base, "hub.git");
  sh(base, ["clone", "-q", "--bare", clone, hub]);
  const worktree = join(base, "worktree");
  sh(hub, ["worktree", "add", "-q", "--detach", worktree, "HEAD"]);
  const linked = join(base, "clone-linked");
  sh(clone, ["worktree", "add", "-q", "--detach", linked, "HEAD"]);
  return { clone, hub, worktree, linked };
}

/** Every hook file in a hooks folder, name -> text. */
function snapshot(hooksDir) {
  const out = {};
  for (const name of readdirSync(hooksDir).sort()) {
    out[name] = readFileSync(join(hooksDir, name), "utf8");
  }
  return out;
}

test("hookInstallFacts reads real repositories: a clone and its linked worktree are not bare, a hub worktree is", () => {
  const { clone, hub, worktree, linked } = fixtures("facts");
  const noSkip = {};
  assert.deepEqual(hookInstallFacts(clone, noSkip), {
    commonDir: realpathSync(join(clone, ".git")),
    bare: false,
    skipEnv: undefined,
  });
  assert.deepEqual(hookInstallFacts(linked, noSkip), {
    commonDir: realpathSync(join(clone, ".git")),
    bare: false,
    skipEnv: undefined,
  });
  assert.deepEqual(hookInstallFacts(worktree, { [SKIP_HOOK_INSTALL_ENV]: "1" }), {
    commonDir: realpathSync(hub),
    bare: true,
    skipEnv: "1",
  });
  assert.equal(hookInstallSkip(hookInstallFacts(clone, noSkip)), null);
  assert.equal(hookInstallSkip(hookInstallFacts(linked, noSkip)), null);
  assert.ok(hookInstallSkip(hookInstallFacts(worktree, noSkip)));
});

test("install in a worktree of a bare hub writes no wrapper and leaves the hub's hooks byte for byte", () => {
  const { hub, worktree } = fixtures("hub");
  const hooksDir = join(hub, "hooks");
  writeFileSync(join(hooksDir, "pre-push"), lefthookHook("pre-push", DEAD));
  writeFileSync(join(hooksDir, "pre-commit"), lefthookHook("pre-commit", LIVE));
  const before = snapshot(hooksDir);
  const result = install({ cwd: worktree, environ: {} });
  assert.equal(result.installed, false, "nothing written from a hub worktree");
  assert.match(result.skipped ?? "", /bare hub/);
  assert.deepEqual(snapshot(hooksDir), before, "not even the stale pre-push is moved aside");
  assert.equal(result.code, 0);
});

test("install with ACADEMORIX_SKIP_HOOK_INSTALL=1 in a normal clone writes no wrapper", () => {
  const { clone } = fixtures("env");
  const hooksDir = join(clone, ".git", "hooks");
  writeFileSync(join(hooksDir, "pre-push"), lefthookHook("pre-push", DEAD));
  const before = snapshot(hooksDir);
  const result = install({ cwd: clone, environ: { [SKIP_HOOK_INSTALL_ENV]: "1" } });
  assert.equal(result.installed, false);
  assert.match(result.skipped ?? "", /ACADEMORIX_SKIP_HOOK_INSTALL=1/);
  assert.deepEqual(snapshot(hooksDir), before);
});

test("install in a normal clone (and its linked worktree) writes the wrappers and moves a dead stale hook aside", () => {
  const { clone, linked } = fixtures("clone");
  const hooksDir = join(clone, ".git", "hooks");
  writeFileSync(join(hooksDir, "pre-push"), lefthookHook("pre-push", DEAD));
  const result = install({ cwd: clone, environ: {} });
  assert.deepEqual(result, { code: 0, installed: true, skipped: null });
  for (const name of ["pre-commit", "commit-msg"]) {
    assert.equal(readFileSync(join(hooksDir, name), "utf8"), wrapperScript(name), name);
  }
  const names = readdirSync(hooksDir);
  assert.ok(!names.includes("pre-push"), "the dead stale pre-push is moved aside");
  assert.ok(names.some((n) => n.startsWith("pre-push.stale-")));

  const linkedResult = install({ cwd: linked, environ: {} });
  assert.equal(linkedResult.installed, true, "a laptop worktree of a normal clone still installs");
  assert.equal(linkedResult.skipped, null);
});

// ACA-2974: box 2's bare lane clone kept only git's sample hooks (plain `install` skips every bare hub), so no
// oxfmt / oxlint / gitleaks / commitlint ran on commit there. `install-lane` writes the wrapper into a bare lane clone.
test("laneCloneInstallSkip: a bare lane clone installs; the shared hub, a normal clone and the env skip", () => {
  assert.equal(
    laneCloneInstallSkip({
      commonDir: "/work/lanes/academorix.git",
      bare: true,
      skipEnv: undefined,
    }),
    null,
  );
  assert.match(
    laneCloneInstallSkip({ commonDir: SHARED_HUB, bare: true, skipEnv: undefined }) ?? "",
    /shared hub/,
    "the box-1 hub is never re-pointed (ACA-2864)",
  );
  assert.match(
    laneCloneInstallSkip({ commonDir: SHARED_HUB, bare: false, skipEnv: undefined }) ?? "",
    /shared hub/,
    "even when core.bare reads false",
  );
  assert.match(
    laneCloneInstallSkip({
      commonDir: "/home/dev/academorix/.git",
      bare: false,
      skipEnv: undefined,
    }) ?? "",
    /not a bare lane clone/,
  );
  assert.match(
    laneCloneInstallSkip({ commonDir: "/work/lanes/academorix.git", bare: true, skipEnv: "1" }) ??
      "",
    /ACADEMORIX_SKIP_HOOK_INSTALL=1/,
  );
});

test("install-lane in a worktree of a bare lane clone writes the wrappers; plain install there still does not", () => {
  const { hub, worktree } = fixtures("lane");
  const hooksDir = join(hub, "hooks");
  const plain = install({ cwd: worktree, environ: {} });
  assert.equal(plain.installed, false, "plain install keeps skipping a bare clone");
  assert.ok(!existsSync(join(hooksDir, "pre-commit")), "no hook written by plain install");

  const lane = install({ cwd: worktree, environ: {}, laneClone: true });
  assert.deepEqual(lane, { code: 0, installed: true, skipped: null });
  for (const name of ["pre-commit", "commit-msg"]) {
    assert.equal(readFileSync(join(hooksDir, name), "utf8"), wrapperScript(name), name);
    assert.equal(statSync(join(hooksDir, name)).mode & 0o777, 0o755, `${name} is executable`);
  }
  const again = snapshot(hooksDir);
  assert.equal(install({ cwd: worktree, environ: {}, laneClone: true }).installed, true);
  assert.deepEqual(snapshot(hooksDir), again, "a second run changes nothing");
});

test("install-lane in a normal clone writes nothing", () => {
  const { clone } = fixtures("lane-clone");
  const hooksDir = join(clone, ".git", "hooks");
  const before = snapshot(hooksDir);
  const result = install({ cwd: clone, environ: {}, laneClone: true });
  assert.equal(result.installed, false);
  assert.match(result.skipped ?? "", /not a bare lane clone/);
  assert.deepEqual(snapshot(hooksDir), before);
});

test("pnpm-workspace.yaml denies lefthook's postinstall, which would run lefthook install behind the guard", () => {
  const text = readFileSync(new URL("../../../../../pnpm-workspace.yaml", import.meta.url), "utf8");
  const block = /^allowBuilds:\n((?:[ ]{2}.*\n)+)/m.exec(text);
  assert.ok(block, "pnpm-workspace.yaml has an allowBuilds block");
  assert.match(block[1], /^ {2}lefthook: false$/m);
  assert.doesNotMatch(block[1], /^ {2}lefthook: true$/m);
});

test("guard-hub in a hub worktree guards every lefthook hook, keeps the mode, and leaves the rest alone", () => {
  const { hub, worktree } = fixtures("guard");
  const hooksDir = join(hub, "hooks");
  writeFileSync(join(hooksDir, "pre-commit"), lefthookHook("pre-commit", LIVE), { mode: 0o755 });
  writeFileSync(join(hooksDir, "commit-msg"), lefthookHook("commit-msg", LIVE), { mode: 0o755 });
  writeFileSync(join(hooksDir, "post-merge"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  writeFileSync(join(hooksDir, "pre-commit.old"), lefthookHook("pre-commit", DEAD), {
    mode: 0o755,
  });
  const untouched = ["post-merge", "pre-commit.old"].map((n) =>
    readFileSync(join(hooksDir, n), "utf8"),
  );
  const result = guardHub({ cwd: worktree });
  assert.deepEqual(result, { code: 0, guarded: ["commit-msg", "pre-commit"] });
  for (const name of ["pre-commit", "commit-msg"]) {
    const text = readFileSync(join(hooksDir, name), "utf8");
    assert.equal(text, guardHook(lefthookHook(name, LIVE)), name);
    assert.equal(statSync(join(hooksDir, name)).mode & 0o777, 0o755, `${name} stays executable`);
  }
  assert.deepEqual(
    ["post-merge", "pre-commit.old"].map((n) => readFileSync(join(hooksDir, n), "utf8")),
    untouched,
  );
  assert.ok(
    !readdirSync(hooksDir).some((n) => n.includes(".guard-hub-")),
    "no temp file is left behind",
  );
  assert.deepEqual(
    guardHub({ cwd: worktree }),
    { code: 0, guarded: [] },
    "a second run changes nothing",
  );
});

test("the check knows a hub worktree from a clone, so the unguarded-hook warning reaches pnpm hooks:check", () => {
  const { clone, linked, worktree } = fixtures("check-hub");
  assert.equal(readEnv(worktree)?.sharedHub, true);
  assert.equal(readEnv(clone)?.sharedHub, false);
  assert.equal(readEnv(linked)?.sharedHub, false);
});

test("guard-hub refuses in a normal clone and changes nothing there", () => {
  const { clone } = fixtures("guard-clone");
  const hooksDir = join(clone, ".git", "hooks");
  writeFileSync(join(hooksDir, "pre-commit"), lefthookHook("pre-commit", LIVE), { mode: 0o755 });
  const before = snapshot(hooksDir);
  assert.deepEqual(guardHub({ cwd: clone }), { code: 1, guarded: [] });
  assert.deepEqual(snapshot(hooksDir), before);
});

// --- the real lefthook on a throwaway hub -----------------------------------------------------------------------

const WORKSPACE_LEFTHOOK = fileURLToPath(
  new URL("../../../../../node_modules/lefthook/bin/index.js", import.meta.url),
);

/** The environment a fixture commit runs its hooks in: the workspace lefthook, no inherited lefthook switches. */
function lefthookEnv() {
  const out = { ...fixtureEnv, LEFTHOOK_BIN: WORKSPACE_LEFTHOOK };
  for (const name of ["LEFTHOOK", "LEFTHOOK_CONFIG", "LEFTHOOK_VERBOSE", "LEFTHOOK_EXCLUDE"]) {
    delete out[name];
  }
  return out;
}

const E2E_YML = "pre-commit:\n  jobs:\n    - name: marker\n      run: echo e2e-pre-commit-ran\n";
/** Another branch's lefthook.yml: different content, so `lefthook run` sees a changed config. */
const OTHER_BRANCH_YML = `${E2E_YML}    - name: other\n      run: echo other-branch\n`;
const REPO_NO_AUTO_INSTALL = /^no_auto_install: .*$/m.exec(LEFTHOOK_YML)?.[0] ?? "";

/**
 * A bare hub with two worktrees: `installer` ran the real `lefthook install`, `committer` is on another branch whose
 * lefthook.yml is `committerYml`. Returns what the committer's commit did to the hub's hooks.
 */
function e2e(name, committerYml, prepareHub) {
  assert.ok(
    existsSync(WORKSPACE_LEFTHOOK),
    "the workspace lefthook (pnpm install --frozen-lockfile --offline)",
  );
  const base = join(scratch, name);
  const clone = join(base, "clone");
  mkdirSync(clone, { recursive: true });
  sh(clone, ["init", "-q"]);
  writeFileSync(join(clone, "lefthook.yml"), E2E_YML);
  sh(clone, ["add", "lefthook.yml"]);
  sh(clone, ["commit", "-q", "-m", "init"]);
  const hub = join(base, "hub.git");
  sh(base, ["clone", "-q", "--bare", clone, hub]);
  const installer = join(base, "installer");
  const committer = join(base, "committer");
  sh(hub, ["worktree", "add", "-q", "--detach", installer, "HEAD"]);
  sh(hub, ["worktree", "add", "-q", "--detach", committer, "HEAD"]);
  const installed = spawnSync(WORKSPACE_LEFTHOOK, ["install"], {
    cwd: installer,
    env: lefthookEnv(),
    encoding: "utf8",
  });
  assert.equal(installed.status, 0, `lefthook install: ${installed.stderr}`);
  prepareHub(installer);
  const checksumFile = join(hub, "info", "lefthook.checksum");
  const before = {
    hooks: snapshot(join(hub, "hooks")),
    checksum: readFileSync(checksumFile, "utf8"),
  };
  writeFileSync(join(committer, "lefthook.yml"), committerYml);
  // A later mtime than the installed config, as a branch checked out after the install has.
  const later = new Date(Date.now() + 120_000);
  utimesSync(join(committer, "lefthook.yml"), later, later);
  writeFileSync(join(committer, "change.txt"), "change\n");
  sh(committer, ["add", "lefthook.yml", "change.txt"]);
  const commit = spawnSync("git", ["commit", "-m", "other branch commit"], {
    cwd: committer,
    env: lefthookEnv(),
    encoding: "utf8",
  });
  assert.equal(commit.status, 0, `git commit: ${commit.stdout}${commit.stderr}`);
  return {
    before,
    after: { hooks: snapshot(join(hub, "hooks")), checksum: readFileSync(checksumFile, "utf8") },
    output: `${commit.stdout}${commit.stderr}`,
  };
}

test("control: an unguarded hub is re-installed by a commit from a worktree with another lefthook.yml", () => {
  const run = e2e("e2e-control", OTHER_BRANCH_YML, () => {});
  assert.notEqual(
    run.after.checksum,
    run.before.checksum,
    "lefthook run re-installed the hub's hooks",
  );
});

test("guard-hub: a commit from a worktree on an older lefthook.yml no longer touches the hub's hooks", () => {
  const run = e2e("e2e-guarded", OTHER_BRANCH_YML, (installer) => {
    assert.deepEqual(guardHub({ cwd: installer }).guarded, ["pre-commit"]);
  });
  assert.equal(run.after.checksum, run.before.checksum, "no re-install");
  assert.deepEqual(run.after.hooks, run.before.hooks, "the hub's hooks stay byte for byte");
  assert.match(run.output, /e2e-pre-commit-ran/, "the guarded hook still runs the jobs");
});

test("no_auto_install from this lefthook.yml: a commit with it never re-installs the hub's hooks", () => {
  assert.equal(REPO_NO_AUTO_INSTALL, "no_auto_install: true");
  const run = e2e("e2e-config", `${REPO_NO_AUTO_INSTALL}\n${OTHER_BRANCH_YML}`, () => {});
  assert.equal(run.after.checksum, run.before.checksum, "no re-install");
  assert.deepEqual(run.after.hooks, run.before.hooks);
  assert.match(run.output, /e2e-pre-commit-ran/);
});
