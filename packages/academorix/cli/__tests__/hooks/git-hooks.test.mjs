// node --test packages/academorix/cli/__tests__/hooks/git-hooks.test.mjs  (pnpm academorix test hooks)
//
// ACA-2147: a lefthook hook baked to a removed worktree, with no lefthook on PATH, falls through lefthook's runner
// chain to `mint run`, which on a Mac is the Mintlify CLI and refuses every push. git-hooks.mjs finds such hooks,
// and `install` moves aside the stale ones lefthook.yml no longer declares.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  declaredHooks,
  findProblems,
  inspectHook,
  staleToMove,
} from "../../src/core/scripts/hooks/git-hooks.script.mjs";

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
