#!/usr/bin/env node
/* Tests for pre-push.mjs's Encore test plan (pure: the file system is a fixture). */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  ancestorIsHeavy,
  flag,
  isHeavyCommand,
  lockDecision,
  parsePushRefs,
  planEncoreTests,
  pushRange,
  relativeImports,
  testsForFactory,
} from "./pre-push.mjs";

const here = dirname(fileURLToPath(import.meta.url));

test("lock decision: held, CI, missing script, ancestor heavy.sh, else take it", () => {
  const never = () => assert.fail("the process tree is walked only as the last check");
  const d = (env, scriptExists = true, ancestorHolds = never) =>
    lockDecision({ env, scriptExists, ancestorHolds });
  assert.equal(d({ HEAVY_LOCK_HELD: "1" }), "held");
  assert.equal(d({ PRE_PUSH_IN_HEAVY: "1" }), "held");
  assert.equal(d({ CI: "true" }), "ci");
  assert.equal(d({ CI: "1" }, false), "ci");
  assert.equal(d({}, false), "missing");
  assert.equal(
    d({ CI: "false" }, true, () => true),
    "held",
  );
  assert.equal(
    d({}, true, () => false),
    "take",
  );
});

test("only a process running heavy.sh counts, not a wrapper that mentions it", () => {
  assert.equal(isHeavyCommand("sh /tmp/x/heavy.sh git push"), true);
  assert.equal(isHeavyCommand("/bin/sh tools/scripts/heavy.sh node pre-push.mjs"), true);
  assert.equal(isHeavyCommand("/repo/tools/scripts/heavy.sh git push"), true);
  assert.equal(isHeavyCommand('zsh -c "sh /tmp/x/heavy.sh git push"'), false);
  assert.equal(isHeavyCommand("/bin/zsh -c source snap; sh /x/heavy.sh git push"), false);
  assert.equal(isHeavyCommand("node heavy.sh.bak"), false);
});

test("the ancestor walk stops at the first heavy.sh, or at the root", () => {
  const table = {
    40: { ppid: 30, command: "node ci/scripts/pre-push.mjs" },
    30: { ppid: 20, command: "git push" },
    20: { ppid: 10, command: "sh /x/heavy.sh git push" },
    10: { ppid: 1, command: "zsh -c 'sh /x/heavy.sh git push'" },
    21: { ppid: 11, command: "git push" },
    11: { ppid: 1, command: "zsh -c 'sh /x/heavy.sh git push'" },
  };
  const ps = (pid) => table[pid] ?? null;
  assert.equal(ancestorIsHeavy(40, ps), true);
  assert.equal(ancestorIsHeavy(21, ps), false);
});

test("an ancestor heavy.sh is detected through the real ps (output ends in a newline)", () => {
  const dir = mkdtempSync(join(tmpdir(), "heavy-"));
  writeFileSync(join(dir, "heavy.sh"), '#!/bin/sh\n"$@"\n');
  const probe = `import(${JSON.stringify(join(here, "pre-push.mjs"))}).then((m) => console.log(m.ancestorIsHeavy()))`;
  const out = execFileSync(
    "sh",
    [join(dir, "heavy.sh"), "sh", "-c", `"${process.execPath}" -e '${probe}'`],
    { encoding: "utf8" },
  );
  assert.equal(out.trim(), "true");
});

test("the in-repo heavy.sh is re-entrant and gives up after HEAVY_WAIT_MAX", () => {
  const heavy = join(here, "../../tools/scripts/heavy.sh");
  const dir = mkdtempSync(join(tmpdir(), "heavy-dir-"));
  const env = { ...process.env, HEAVY_DIR: dir, HEAVY_LOCK_HELD: "" };
  // Nested: the inner heavy.sh runs at once under the outer one's lock.
  const out = execFileSync(
    "sh",
    [heavy, "sh", "-c", `echo "outer $HEAVY_LOCK_HELD"; sh "${heavy}" sh -c 'echo inner'`],
    { encoding: "utf8", env, timeout: 30_000 },
  );
  assert.equal(out.trim(), "outer 1\ninner");
  // A held lock and a wait limit: exit 75, the command never runs.
  mkdirSync(join(dir, "heavy.lock"));
  let status = 0;
  try {
    execFileSync("sh", [heavy, "sh", "-c", "echo ran"], {
      encoding: "utf8",
      env: { ...env, HEAVY_WAIT_MAX: "1" },
      stdio: "pipe",
      timeout: 30_000,
    });
  } catch (e) {
    status = e.status;
  }
  assert.equal(status, 75);
});

test("FULL_TESTS and CI values parse as booleans", () => {
  assert.equal(flag("1"), true);
  assert.equal(flag("true"), true);
  assert.equal(flag("false"), false);
  assert.equal(flag("0"), false);
  assert.equal(flag(undefined), false);
});

test("relative imports of a test file resolve to module keys", () => {
  const keys = relativeImports(
    "money/commerce/cart.test.ts",
    `import { a } from "./cart";\nimport { b } from "../../lib/errors.ts";\nconst c = await import("./pdf/index.ts");\nimport x from "vitest";`,
  );
  assert.deepEqual([...keys].sort(), ["lib/errors", "money/commerce/cart", "money/commerce/pdf"]);
});

test("testsFor: the sibling x.test.ts and the test files importing x", () => {
  const dir = mkdtempSync(join(tmpdir(), "svc-"));
  const files = {
    "lib/errors.ts": "export {};\n",
    "lib/errors.test.ts": 'import "./errors";\n',
    "money/commerce/cart.test.ts": 'import { e } from "../../lib/errors";\n',
    "money/commerce/other.test.ts": 'import { x } from "./other";\n',
  };
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), body);
  }
  const testsFor = testsForFactory(dir, () =>
    Object.keys(files).filter((f) => f.endsWith(".test.ts")),
  );
  assert.deepEqual(testsFor("lib/errors.ts").sort(), [
    "lib/errors.test.ts",
    "money/commerce/cart.test.ts",
  ]);
  assert.deepEqual(testsFor("lib/nothing.sql"), []);
});

const ZERO = "0".repeat(40);

/** A throw-away repository: main → integrate/launch (far ahead) → a branch with the given files. */
function repoWith(branchFiles) {
  const dir = mkdtempSync(join(tmpdir(), "pre-push-"));
  const git = (...args) =>
    execFileSync("git", args, {
      cwd: dir,
      encoding: "utf8",
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: "t",
        GIT_AUTHOR_EMAIL: "t@example.invalid",
        GIT_COMMITTER_NAME: "t",
        GIT_COMMITTER_EMAIL: "t@example.invalid",
      },
    }).trim();
  const commit = (files, msg) => {
    for (const [name, body] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, name)), { recursive: true });
      writeFileSync(join(dir, name), body);
    }
    git("add", "-A");
    git("commit", "-q", "--no-verify", "-m", msg);
    return git("rev-parse", "HEAD");
  };
  git("init", "-q", "-b", "main");
  const main = commit({ "packages/a/src/index.ts": "export {};\n" }, "main");
  // integrate/launch: many package changes that main doesn't have.
  for (let i = 0; i < 5; i++)
    commit({ [`packages/a/src/f${i}.ts`]: `export const x${i} = 1;\n` }, `l${i}`);
  const launch = git("rev-parse", "HEAD");
  git("update-ref", "refs/remotes/origin/integrate/launch", launch);
  git("checkout", "-q", "-b", "ci/x");
  const pushedBefore = commit({ "docs/notes.md": "one\n" }, "first push");
  const head = commit(branchFiles, "this push");
  return { dir, main, launch, pushedBefore, head };
}

test("parsePushRefs reads git's pre-push lines", () => {
  const refs = parsePushRefs(`refs/heads/a ${"1".repeat(40)} refs/heads/a ${ZERO}\n\n`);
  assert.equal(refs.length, 1);
  assert.equal(refs[0].remoteRef, "refs/heads/a");
  assert.equal(refs[0].remoteSha, ZERO);
});

test("a push of .github and docs only adds just those files, not integrate/launch's commits", () => {
  const r = repoWith({ ".github/workflows/x.yml": "on: push\n", "docs/more.md": "two\n" });
  const refs = parsePushRefs(`refs/heads/ci/x ${r.head} refs/heads/ci/x ${r.pushedBefore}`);
  const range = pushRange(r.dir, { refs });
  assert.equal(range.base, r.pushedBefore);
  const changed = execFileSync("git", ["diff", "--name-only", range.base, range.head], {
    cwd: r.dir,
    encoding: "utf8",
  })
    .split("\n")
    .filter(Boolean);
  assert.deepEqual(changed, [".github/workflows/x.yml", "docs/more.md"]);
  // …so no workspace and no Encore test is touched.
  assert.ok(!changed.some((f) => f.startsWith("packages/") || f.startsWith("apps/")));
  assert.deepEqual(planEncoreTests(changed, io()).files, []);
});

test("a new branch compares with origin/integrate/launch, never with main", () => {
  const r = repoWith({ ".github/workflows/x.yml": "on: push\n" });
  const refs = parsePushRefs(`refs/heads/ci/x ${r.head} refs/heads/ci/x ${ZERO}`);
  const range = pushRange(r.dir, { refs });
  assert.equal(range.ref, "origin/integrate/launch");
  assert.equal(range.base, r.launch);
});

test("a push that only deletes a branch checks nothing", () => {
  const r = repoWith({ "docs/x.md": "x\n" });
  const refs = parsePushRefs(`(delete) ${ZERO} refs/heads/old ${r.head}`);
  assert.deepEqual(pushRange(r.dir, { refs }), { deleteOnly: true });
});

const servicesTree = {
  "academy/people": ["academy/people/athletes.test.ts", "academy/people/people.test.ts"],
  "money/commerce": Array.from({ length: 30 }, (_, i) => `money/commerce/c${i}.test.ts`),
};
const io = (max = 20) => ({
  max,
  serviceOf: (rel) => Object.keys(servicesTree).find((s) => rel.startsWith(`${s}/`)) ?? null,
  testsIn: (s) => servicesTree[s] ?? [],
  exists: (rel) => Object.values(servicesTree).flat().includes(rel) || rel === "lib/errors.test.ts",
  testsFor: (rel) =>
    ({
      "lib/errors.ts": ["lib/errors.test.ts", "money/commerce/c7.test.ts"],
      "money/commerce/cart.ts": ["money/commerce/c1.test.ts"],
    })[rel] ?? [],
});

test("a change in a service runs that service's test files", () => {
  const plan = planEncoreTests(["services/academy/people/athletes.ts", "apps/web/x.ts"], io());
  assert.deepEqual(plan.files, [
    "academy/people/athletes.test.ts",
    "academy/people/people.test.ts",
  ]);
  assert.deepEqual(plan.services, ["academy/people"]);
  assert.equal(plan.reason, null);
});

test("nothing under services/ runs no Encore test", () => {
  const plan = planEncoreTests(["packages/figentra/i18n/src/index.ts", "README.md"], io());
  assert.deepEqual(plan.files, []);
  assert.equal(plan.reason, null);
});

test("notes in a service run nothing", () => {
  const plan = planEncoreTests(["services/academy/people/AGENTS.md"], io());
  assert.deepEqual(plan.files, []);
  assert.deepEqual(plan.services, []);
});

test("shared backend code runs its own test and the tests importing it", () => {
  const plan = planEncoreTests(["services/lib/errors.ts"], io());
  assert.deepEqual(plan.files, ["lib/errors.test.ts", "money/commerce/c7.test.ts"]);
  assert.deepEqual(plan.shared, ["lib/errors.ts"]);
});

test("over the cap: the changed files' tests and importers still run, the rest is CI's", () => {
  const plan = planEncoreTests(
    ["services/money/commerce/cart.ts", "services/money/commerce/c3.test.ts"],
    io(),
  );
  assert.deepEqual(plan.files, ["money/commerce/c1.test.ts", "money/commerce/c3.test.ts"]);
  assert.equal(plan.deferred, 28);
  assert.match(plan.reason, /30 test files/);
});

test("over the cap even for the targeted files: nothing runs here", () => {
  const plan = planEncoreTests(["services/money/commerce/cart.ts"], io(0));
  assert.deepEqual(plan.files, []);
  assert.match(plan.reason, /over 0/);
});

test("a deleted test file is not run", () => {
  const plan = planEncoreTests(["services/lib/gone.test.ts"], io());
  assert.deepEqual(plan.files, []);
});
