// node --test tools/scripts/hooks-config.test.mjs  (pnpm hooks:test)
//
// The pre-commit hook (lefthook.yml) runs oxfmt and oxlint on the staged files only. A commit
// that stages nothing those tools read (a regenerated client, which .oxlintrc.jsonc ignores)
// hands them no file they accept, and without --no-error-on-unmatched-pattern they fail the
// commit for it (O8). The hook also only CHECKS: it never rewrites or re-stages, because
// several sessions share one working tree.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { overlayCatalogue, parseEncoreClient, parseType } from "./hooks-generator.mjs";

const text = readFileSync(new URL("../../lefthook.yml", import.meta.url), "utf8");

/** The `run:` line of `<hook>.commands.<name>` (plain text scan; the file is two levels deep). */
function runOf(hook, name) {
  const lines = text.split("\n");
  const start = lines.findIndex((l) => l === `${hook}:`);
  assert.notEqual(start, -1, `lefthook.yml has a ${hook} hook`);
  let inCommand = false;
  for (const line of lines.slice(start + 1)) {
    if (/^\S/.test(line)) break; // the next hook
    if (/^ {4}\S/.test(line)) inCommand = line.trim() === `${name}:`;
    const run = inCommand && line.match(/^ {6}run:\s*(.+)$/);
    if (run) return run[1].trim();
  }
  assert.fail(`lefthook.yml has no ${hook}.commands.${name}.run`);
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

test("the scan reads this file's shape (a planted command is found, a missing one fails)", () => {
  assert.equal(
    runOf("pre-commit", "oxlint"),
    "pnpm exec oxlint -c .oxlintrc.jsonc --no-error-on-unmatched-pattern {staged_files}",
  );
  assert.throws(() => runOf("pre-commit", "nope"));
});

// F15: resource and invalidations come from the action catalogue where a row has them.
const registry = {
  "a.list": { method: "GET", path: "/a", resource: "a" },
  "a.save": { method: "PUT", path: "/a/:id", resource: "a", invalidates: ["a"], idempotent: true },
  "b.list": { method: "GET", path: "/b", resource: "b", invalidates: ["b"] },
};

test("overlayCatalogue changes nothing when the catalogue agrees with the registry", () => {
  const catalogue = {
    actions: [
      { key: "a.list", resource: "a", invalidates: [] },
      { key: "a.save", resource: "a", invalidates: ["a"] },
    ],
  };
  const { registry: out, changed } = overlayCatalogue(registry, catalogue);
  assert.deepEqual(out, registry);
  assert.deepEqual(changed, []);
});

test("overlayCatalogue lets a row's resource and non-empty invalidations win, and reports it", () => {
  const catalogue = { actions: [{ key: "a.save", resource: "z", invalidates: ["z", "a"] }] };
  const { registry: out, changed } = overlayCatalogue(registry, catalogue);
  assert.equal(out["a.save"].resource, "z");
  assert.deepEqual(out["a.save"].invalidates, ["z", "a"]);
  assert.equal(out["a.save"].idempotent, true, "other registry fields are kept");
  assert.deepEqual(changed, ["a.save"]);
  assert.equal(registry["a.save"].resource, "a", "the input registry is not changed");
});

test("overlayCatalogue falls back to the registry for a missing row, a null resource or empty invalidations", () => {
  const catalogue = {
    actions: [
      { key: "a.list", resource: null, invalidates: ["x"] },
      { key: "b.list", resource: "b", invalidates: [] },
      { key: "not.in.registry", resource: "q", invalidates: [] },
    ],
  };
  const { registry: out, changed } = overlayCatalogue(registry, catalogue);
  assert.deepEqual(out, registry);
  assert.deepEqual(changed, []);
  assert.deepEqual(overlayCatalogue(registry, undefined).registry, registry);
});

test("an object alias, and a union of object members over several lines, are read whole", () => {
  const client = [
    "export namespace wearables {",
    "    export type SessionMatchWire = {",
    '        kind: "event"',
    "        eventId: string",
    "    } | {",
    '        kind: "own_training"',
    "    }",
    "",
    "    export type One = {",
    "        a: string",
    "    }",
    "",
    "    export interface SessionsQuery {",
    "        teamId?: string",
    "    }",
    "}",
    "",
  ].join("\n");
  const types = parseEncoreClient(client).services.wearables.types;
  const union = parseType(types.SessionMatchWire);
  assert.equal(union.k, "union");
  assert.equal(union.of.length, 2);
  assert.equal(parseType(types.One).k, "obj");
});
