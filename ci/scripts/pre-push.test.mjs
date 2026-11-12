#!/usr/bin/env node
/* Tests for pre-push.mjs's Encore test plan (pure: the file system is a fixture). */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { insideHeavy, parsePushRefs, planEncoreTests, pushRange } from "./pre-push.mjs";

const here = dirname(fileURLToPath(import.meta.url));

test("the lock counts as held under HEAVY_LOCK_HELD=1 or below a heavy.sh process", () => {
  assert.equal(insideHeavy({ HEAVY_LOCK_HELD: "1" }), true);
  // Not below heavy.sh: the test runner's parents.
  assert.equal(insideHeavy({}), false);
  // Below a heavy.sh that does not export HEAVY_LOCK_HELD (the deadlock of a wrapped push).
  const dir = mkdtempSync(join(tmpdir(), "heavy-"));
  writeFileSync(join(dir, "heavy.sh"), '#!/bin/sh\n"$@"\n');
  const probe = `import(${JSON.stringify(join(here, "pre-push.mjs"))}).then((m) => console.log(m.insideHeavy({})))`;
  const out = execFileSync(
    "sh",
    [join(dir, "heavy.sh"), "sh", "-c", `"${process.execPath}" -e '${probe}'`],
    { encoding: "utf8", env: { ...process.env, HEAVY_LOCK_HELD: "" } },
  );
  assert.equal(out.trim(), "true");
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

test("shared backend code is named and left to CI; a changed shared test still runs", () => {
  const plan = planEncoreTests(["services/lib/errors.ts", "services/lib/errors.test.ts"], io());
  assert.deepEqual(plan.files, ["lib/errors.test.ts"]);
  assert.deepEqual(plan.shared, ["lib/errors.ts"]);
});

test("over the cap: only the changed test files run, the rest is left to CI", () => {
  const plan = planEncoreTests(
    ["services/money/commerce/cart.ts", "services/money/commerce/c3.test.ts"],
    io(),
  );
  assert.deepEqual(plan.files, ["money/commerce/c3.test.ts"]);
  assert.equal(plan.deferred, 29);
  assert.match(plan.reason, /30 test files/);
});

test("over the cap with no changed test file: nothing runs here", () => {
  const plan = planEncoreTests(["services/money/commerce/cart.ts"], io());
  assert.deepEqual(plan.files, []);
  assert.equal(plan.deferred, 30);
  assert.match(plan.reason, /over 20/);
});

test("a deleted test file is not run", () => {
  const plan = planEncoreTests(["services/lib/gone.test.ts"], io());
  assert.deepEqual(plan.files, []);
});
