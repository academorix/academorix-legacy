// node --test tools/scripts/git-hooks.test.mjs  (pnpm hooks:test)
//
// ACA-2147: a lefthook hook baked to a removed worktree, with no lefthook on PATH, falls through lefthook's runner
// chain to `mint run`, which on a Mac is the Mintlify CLI and refuses every push. git-hooks.mjs finds such hooks,
// and `install` moves aside the stale ones lefthook.yml no longer declares.
// ACA-2654 (CTO hook ruling 28 Nov): lefthook's stock wrapper exits 0 when it finds no lefthook, so the check FAILS on
// it, on a hook baked into another worktree and on one whose binary is gone; only the fail-closed wrapper passes, and
// only byte for byte: lines added after the marker, an older wrapper or another hook's wrapper fail too.
// The wrapper's behaviour in a real repository is tools/scripts/hooks-wrapper.test.mjs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  declaredHooks,
  findProblems,
  inspectHook,
  staleToMove,
  WRAPPER_MARKER,
  wrapperScript,
} from "./git-hooks.mjs";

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
