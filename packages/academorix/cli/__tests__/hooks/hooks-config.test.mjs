// node --test packages/academorix/cli/__tests__/hooks/hooks-config.test.mjs  (pnpm academorix test hooks)
//
// The pre-commit hook (lefthook.yml, the Stackra neutral repository standard: `jobs` list, tools through
// `mise exec npm:<tool>`) runs oxfmt and oxlint on the staged files only. A commit that stages nothing those tools
// read (a regenerated client, which .oxlintrc.jsonc ignores) hands them no file they accept, and without
// --no-error-on-unmatched-pattern they fail the commit for it (O8). The hook also only CHECKS: it never rewrites or
// re-stages, because several sessions share one working tree.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const text = readFileSync(new URL("../../../../../lefthook.yml", import.meta.url), "utf8");

/**
 * The `run:` text of the job called `name` in `<hook>.jobs` (plain text scan: the file is a hook, `jobs:`, then a
 * list of `- name:` entries). A folded or literal block (`run: >-` or `run: |`) is joined from its indented lines.
 */
function runOf(hook, name) {
  const lines = text.split("\n");
  const start = lines.findIndex((l) => l === `${hook}:`);
  assert.notEqual(start, -1, `lefthook.yml has a ${hook} hook`);
  const hookLines = [];
  for (const line of lines.slice(start + 1)) {
    if (/^\S/.test(line)) break; // the next hook
    hookLines.push(line);
  }
  const first = hookLines.findIndex((l) => l.trim() === `- name: ${name}`);
  assert.notEqual(first, -1, `lefthook.yml has no ${hook}.jobs entry named ${name}`);
  const job = [];
  for (const line of hookLines.slice(first + 1)) {
    if (/^\s*- name:/.test(line)) break; // the next job
    job.push(line);
  }
  const at = job.findIndex((l) => /^\s+run:/.test(l));
  assert.notEqual(at, -1, `lefthook.yml ${hook} job ${name} has no run`);
  const inline = job[at].replace(/^\s+run:\s*/, "").trim();
  if (!/^[>|]-?$/.test(inline)) return inline;
  const indent = job[at].match(/^\s*/)[0].length;
  const body = [];
  for (const line of job.slice(at + 1)) {
    if (line.trim() !== "" && line.match(/^\s*/)[0].length <= indent) break;
    body.push(line.trim());
  }
  return body.filter(Boolean).join(inline.startsWith(">") ? " " : "\n");
}

for (const tool of ["oxlint", "oxfmt"]) {
  test(`pre-commit ${tool} runs on the staged files and tolerates none matching (O8)`, () => {
    const run = runOf("pre-commit", tool);
    assert.match(run, new RegExp(`\\b${tool}\\b`));
    assert.match(run, /\{staged_files\}/);
    assert.match(run, /(^|\s)--no-error-on-unmatched-pattern(\s|$)/);
  });
}

test("pre-commit checks and never rewrites or re-stages", () => {
  assert.match(runOf("pre-commit", "oxfmt"), /(^|\s)--check(\s|$)/);
  assert.doesNotMatch(runOf("pre-commit", "oxlint"), /(^|\s)--fix\b/);
  assert.doesNotMatch(text, /^\s*stage_fixed:\s*true/m);
});

test("the scan reads this file's shape (a planted job is found, a missing one fails)", () => {
  const oxlint = runOf("pre-commit", "oxlint");
  assert.match(
    oxlint,
    /mise exec npm:oxlint -- oxlint -c \.oxlintrc\.jsonc --no-error-on-unmatched-pattern/,
  );
  assert.match(runOf("pre-commit", "oxfmt"), /mise exec npm:oxfmt -- oxfmt --check/);
  assert.throws(() => runOf("pre-commit", "nope"));
});
