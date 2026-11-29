// The CI plumbing's wiring: the protections the shell tests prove exist only if the workflow still calls them (follow-up 18).
// Deleting the slot step, the image pre-pull or the daemon step from the YAML would leave every shell test green and bring back
// the 17 Nov failures, so this test reads the YAML and the action and checks they are still there.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../..");
const read = (p) => readFileSync(resolve(root, p), "utf8");
const backend = read(".github/workflows/backend.yml");
const action = read(".github/actions/encore-cli/action.yml");

/** The text of the `test:` job (the Encore shards) of backend.yml: from `\n  test:` to the next top-level job. */
function testJob() {
  const start = backend.indexOf("\n  test:\n");
  assert.ok(start > 0, "backend.yml has a `test:` job");
  const rest = backend.slice(start + 1);
  const next = rest.search(/\n  [a-z][a-z-]*:\n/);
  return next > 0 ? rest.slice(0, next + 1) : rest;
}

test("the shard job takes a slot, pre-pulls the image and uses the shared encore-cli action", () => {
  const job = testJob();
  assert.match(job, /uses: \.\/\.github\/actions\/encore-cli\b/);
  assert.match(job, /test-slot\.sh acquire/);
  assert.match(job, /Pull the Postgres image once per machine/);
  assert.match(job, /Unlink the Encore app/);
});

test("the slot step comes before the first `encore test` of the shard job", () => {
  const job = testJob();
  const command = job.indexOf('encore test "${files[@]}"');
  assert.ok(command > 0, "the shard job runs encore test on its file list");
  assert.ok(job.indexOf("test-slot.sh acquire") > 0);
  assert.ok(
    job.indexOf("test-slot.sh acquire") < command,
    "the slot is taken before encore test starts",
  );
});

test("the shard job's limit covers its written worst case (90 minutes)", () => {
  assert.match(testJob(), /timeout-minutes: 90\b/);
});

test("the image tag is read without `head` (a pipe closed early fails under GitHub's pipefail)", () => {
  // `grep ... | head -n 1` exits 141 when the binary holds two matches (head closes the pipe while grep still
  // writes); with `-eo pipefail` the assignment then stops the step (check-2's follow-up on the slots fix round).
  const line = testJob()
    .split("\n")
    .find((l) => l.includes("encoredotdev/postgres:[0-9]"));
  assert.ok(line, "the pre-pull step reads the tag from the encore binary");
  assert.doesNotMatch(line, /\|\s*head\b/);
});

test("a binary without the tag reaches the :18 fallback (grep's no-match exit is caught under pipefail)", () => {
  // grep exits 1 when it finds nothing (2 when the binary is missing); under GitHub's `bash -eo pipefail` the
  // assignment then stops the step before the fallback line can run, so the read ends in `|| true`.
  const line = testJob()
    .split("\n")
    .find((l) => l.includes("encoredotdev/postgres:[0-9]"));
  assert.ok(line, "the pre-pull step reads the tag from the encore binary");
  assert.match(line, /\|\|\s*true\)\s*$/);
});

test("the encore-cli action still starts the shared daemon", () => {
  assert.match(action, /ensure-daemon\.sh/);
});

test("every encore-cli script the workflow or the action calls exists", () => {
  const refs = new Set();
  for (const text of [backend, action]) {
    for (const m of text.matchAll(/\.github\/actions\/encore-cli\/([a-z0-9-]+\.sh)/g))
      refs.add(m[1]);
    for (const m of text.matchAll(/\$\{\{ github\.action_path \}\}\/([a-z0-9-]+\.sh)/g))
      refs.add(m[1]);
  }
  assert.ok(refs.size > 0, "found at least one script reference");
  for (const name of refs)
    assert.ok(existsSync(resolve(root, ".github/actions/encore-cli", name)), `${name} exists`);
});

test("the slot count default is still derived from the machine's memory (the formula the measured count will sit beside)", () => {
  assert.match(read(".github/actions/encore-cli/test-slot.sh"), /\(gib - 8\) \/ 10/);
});
