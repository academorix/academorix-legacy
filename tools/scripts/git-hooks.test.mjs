// node --test tools/scripts/git-hooks.test.mjs  (pnpm hooks:test)
//
// ACA-2147: a lefthook hook baked to a removed worktree, with no lefthook on PATH, falls through lefthook's runner
// chain to `mint run`, which on a Mac is the Mintlify CLI and refuses every push. git-hooks.mjs finds such hooks,
// and `install` moves aside the stale ones lefthook.yml no longer declares.
//
// ACA-2864: on the build box every worktree shares the hub's hooks folder, so `install` leaves it alone in a worktree
// of the shared hub (or any bare hub) and when ACADEMORIX_SKIP_HOOK_INSTALL=1; a normal clone installs as before.
// The install tests run on throwaway repositories under the OS temp folder with a fake `lefthook install`, so they
// never touch this checkout's hooks.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { after, test } from "node:test";
import {
  SHARED_HUB,
  SKIP_HOOK_INSTALL_ENV,
  declaredHooks,
  findProblems,
  hookInstallFacts,
  hookInstallSkip,
  inspectHook,
  install,
  staleToMove,
} from "./git-hooks.mjs";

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

function env(files, overrides = {}) {
  return {
    hooksPath: null,
    declared: new Set(["pre-commit", "commit-msg"]),
    files: new Map(Object.entries(files)),
    exists: (path) => path === LIVE,
    lefthookOnPath: false,
    lefthookBinEnv: false,
    localLefthook: false,
    mintOnPath: true,
    ...overrides,
  };
}

test("declaredHooks reads this repository's lefthook.yml: pre-commit and commit-msg, no pre-push", () => {
  const text = readFileSync(new URL("../../lefthook.yml", import.meta.url), "utf8");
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
    bakedBin: DEAD,
    runs: "pre-push",
  });
  assert.deepEqual(inspectHook(lefthookHook("pre-commit", null)), {
    lefthook: true,
    bakedBin: null,
    runs: "pre-commit",
  });
  assert.equal(inspectHook("#!/bin/sh\nmint validate\n").lefthook, false);
});

test("the ACA-2147 case: a stale pre-push baked to a removed worktree warns and names mint", () => {
  const problems = findProblems(
    env({
      "pre-commit": lefthookHook("pre-commit", LIVE),
      "commit-msg": lefthookHook("commit-msg", LIVE),
      "pre-push": lefthookHook("pre-push", DEAD),
    }),
  );
  const warn = problems.find((p) => p.level === "warn" && p.hook === "pre-push");
  assert.ok(warn, "a dead pre-push is a warning");
  assert.match(warn.message, /mint run/);
  assert.ok(problems.some((p) => p.level === "stale" && p.hook === "pre-push"));
  assert.deepEqual(staleToMove(env({ "pre-push": lefthookHook("pre-push", DEAD) })), ["pre-push"]);
});

test("a dead baked path is fine when lefthook resolves another way, but a stale hook is still moved aside", () => {
  for (const way of ["lefthookOnPath", "lefthookBinEnv", "localLefthook"]) {
    const problems = findProblems(
      env(
        {
          "pre-commit": lefthookHook("pre-commit", DEAD),
          "commit-msg": lefthookHook("commit-msg", LIVE),
        },
        { [way]: true },
      ),
    );
    assert.deepEqual(problems, [], way);
  }
  assert.deepEqual(
    staleToMove(env({ "pre-push": lefthookHook("pre-push", DEAD) }, { lefthookOnPath: true })),
    ["pre-push"],
  );
});

test("install never moves a declared hook, a live stale hook, or a foreign hook", () => {
  const files = {
    "pre-commit": lefthookHook("pre-commit", DEAD),
    "post-merge": lefthookHook("post-merge", LIVE),
    "pre-push": "#!/bin/sh\nexec mint run something\n",
  };
  assert.deepEqual(staleToMove(env(files)), []);
});

test("a foreign pre-push warns; a foreign declared hook warns; a missing declared hook warns", () => {
  const problems = findProblems(
    env({ "pre-commit": "#!/bin/sh\nexit 0\n", "pre-push": "#!/bin/sh\nmint\n" }),
  );
  assert.ok(problems.some((p) => p.hook === "pre-push" && /not lefthook's/.test(p.message)));
  assert.ok(problems.some((p) => p.hook === "pre-commit" && /not lefthook's/.test(p.message)));
  assert.ok(problems.some((p) => p.hook === "commit-msg" && /not installed/.test(p.message)));
});

test("core.hooksPath set is a warning; a clean folder has no problems", () => {
  const clean = {
    "pre-commit": lefthookHook("pre-commit", LIVE),
    "commit-msg": lefthookHook("commit-msg", LIVE),
  };
  assert.deepEqual(findProblems(env(clean)), []);
  const problems = findProblems(env(clean, { hooksPath: ".githooks" }));
  assert.equal(problems.length, 1);
  assert.match(problems[0].message, /core\.hooksPath/);
});

test("package.json: prepare runs the hooks installer, and no script installs another hook manager", () => {
  const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
  assert.match(pkg.scripts.prepare, /tools\/scripts\/git-hooks\.mjs install/);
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

const LEFTHOOK_YML = readFileSync(new URL("../../lefthook.yml", import.meta.url), "utf8");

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

function fakeLefthook() {
  const calls = [];
  return {
    calls,
    run: (cwd) => {
      calls.push(cwd);
      return true;
    },
  };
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

test("install in a worktree of a bare hub runs no lefthook install and leaves the hub's hooks byte for byte", () => {
  const { hub, worktree } = fixtures("hub");
  const hooksDir = join(hub, "hooks");
  writeFileSync(join(hooksDir, "pre-push"), lefthookHook("pre-push", DEAD));
  writeFileSync(join(hooksDir, "pre-commit"), lefthookHook("pre-commit", LIVE));
  const before = snapshot(hooksDir);
  const lefthook = fakeLefthook();
  const result = install({ cwd: worktree, environ: {}, lefthookInstall: lefthook.run });
  assert.deepEqual(lefthook.calls, [], "no lefthook install from a hub worktree");
  assert.equal(result.installed, false);
  assert.match(result.skipped ?? "", /bare hub/);
  assert.deepEqual(snapshot(hooksDir), before, "not even the stale pre-push is moved aside");
  assert.equal(result.code, 0);
});

test("install with ACADEMORIX_SKIP_HOOK_INSTALL=1 in a normal clone runs no lefthook install", () => {
  const { clone } = fixtures("env");
  const hooksDir = join(clone, ".git", "hooks");
  writeFileSync(join(hooksDir, "pre-push"), lefthookHook("pre-push", DEAD));
  const before = snapshot(hooksDir);
  const lefthook = fakeLefthook();
  const result = install({
    cwd: clone,
    environ: { [SKIP_HOOK_INSTALL_ENV]: "1" },
    lefthookInstall: lefthook.run,
  });
  assert.deepEqual(lefthook.calls, []);
  assert.match(result.skipped ?? "", /ACADEMORIX_SKIP_HOOK_INSTALL=1/);
  assert.deepEqual(snapshot(hooksDir), before);
});

test("install in a normal clone (and its linked worktree) runs lefthook install and moves a dead stale hook aside", () => {
  const { clone, linked } = fixtures("clone");
  const hooksDir = join(clone, ".git", "hooks");
  writeFileSync(join(hooksDir, "pre-push"), lefthookHook("pre-push", DEAD));
  const lefthook = fakeLefthook();
  const result = install({ cwd: clone, environ: {}, lefthookInstall: lefthook.run });
  assert.deepEqual(lefthook.calls, [clone]);
  assert.deepEqual(result, { code: 0, installed: true, skipped: null });
  const names = readdirSync(hooksDir);
  assert.ok(!names.includes("pre-push"), "the dead stale pre-push is moved aside");
  assert.ok(names.some((n) => n.startsWith("pre-push.stale-")));

  const linkedRun = fakeLefthook();
  const linkedResult = install({ cwd: linked, environ: {}, lefthookInstall: linkedRun.run });
  assert.deepEqual(linkedRun.calls, [linked], "a laptop worktree of a normal clone still installs");
  assert.equal(linkedResult.skipped, null);
});

test("pnpm-workspace.yaml denies lefthook's postinstall, which would run lefthook install behind the guard", () => {
  const text = readFileSync(new URL("../../pnpm-workspace.yaml", import.meta.url), "utf8");
  const block = /^allowBuilds:\n((?:[ ]{2}.*\n)+)/m.exec(text);
  assert.ok(block, "pnpm-workspace.yaml has an allowBuilds block");
  assert.match(block[1], /^ {2}lefthook: false$/m);
  assert.doesNotMatch(block[1], /^ {2}lefthook: true$/m);
});
