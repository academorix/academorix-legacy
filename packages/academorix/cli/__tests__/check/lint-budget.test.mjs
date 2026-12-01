import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  compare,
  countByPackage,
  lowered,
  workspaceDirs,
} from "../../src/core/scripts/check/lint-budget.script.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const warn = (filename) => ({ severity: "warning", filename });
const dirs = ["apps/a", "apps/ab", "services", "packages/x/y"];

test("warnings are counted per package, longest directory first; errors and outside files are ignored", () => {
  const c = countByPackage(
    [
      warn("apps/a/src/one.ts"),
      warn("apps/a/src/two.ts"),
      warn("apps/ab/src/three.ts"),
      warn("services/platform/x.ts"),
      warn("tools/scripts/outside.mjs"),
      warn(".agents/skills/x.mjs"),
      { severity: "error", filename: "apps/a/src/err.ts" },
    ],
    dirs,
  );
  assert.deepEqual(c, { "apps/a": 2, "apps/ab": 1, services: 1, "packages/x/y": 0 });
});

test("over budget fails, under budget passes with a note, a new package starts at 0", () => {
  const budget = { "apps/a": 2, "apps/ab": 5, services: 0 };
  const { problems, notes } = compare(
    { "apps/a": 3, "apps/ab": 4, services: 1, "packages/x/y": 1 },
    budget,
  );
  assert.equal(problems.length, 3);
  assert.match(problems[0], /^apps\/a: 3 warning\(s\), budget 2$/);
  assert.match(
    problems[1],
    /services: 1 warning\(s\), budget 0 \(clean package: every warning is an error\)/,
  );
  assert.match(problems[2], /packages\/x\/y: 1 warning\(s\), budget 0/);
  assert.deepEqual(notes, ["apps/ab: 4 warning(s), budget 5: lower it with --write"]);
  assert.deepEqual(compare({ "apps/a": 2 }, { "apps/a": 2, gone: 1 }).notes, [
    "gone: in the budget file but not a workspace package any more: remove it",
  ]);
});

test("--write lowers a budget to the count and never raises one", () => {
  assert.deepEqual(lowered({ a: 3, b: 9, c: 0, d: 2 }, { a: 5, b: 4, c: 1 }), {
    a: 3,
    b: 4,
    c: 0,
    d: 2,
  });
});

test("the CLI: a recorded run over budget exits 1, within budget exits 0; --write does not raise", () => {
  const diag = (n) =>
    JSON.stringify({
      diagnostics: Array.from({ length: n }, () => warn("apps/academorix/console/src/x.tsx")),
    });
  const dir = mkdtempSync(join(tmpdir(), "lint-budget-"));
  const budget = JSON.parse(
    readFileSync(join(here, "../../src/config/check/lint-budget.json"), "utf8"),
  );
  const run = (n, ...extra) => {
    const f = join(dir, `d${n}.json`);
    writeFileSync(f, diag(n));
    return spawnSync(
      process.execPath,
      [
        join(here, "../../src/core/scripts/check/lint-budget.script.mjs"),
        "--diagnostics",
        f,
        ...extra,
      ],
      {
        encoding: "utf8",
      },
    );
  };
  // Every other package at its budget would be needed; the console alone is over/under: the others read as under.
  const over = run(budget["apps/academorix/console"] + 1);
  assert.equal(over.status, 1);
  assert.match(over.stderr, /apps\/academorix\/console: \d+ warning\(s\), budget \d+/);
  const within = run(budget["apps/academorix/console"]);
  assert.equal(within.status, 0);
  // Every workspace package is counted (the number grows as packages are added).
  assert.match(within.stdout, new RegExp(`in ${workspaceDirs().length} packages`));
});

test("the committed budget names every workspace package and the repository is within it (real oxlint)", () => {
  const dirsNow = workspaceDirs();
  const budget = JSON.parse(
    readFileSync(join(here, "../../src/config/check/lint-budget.json"), "utf8"),
  );
  assert.deepEqual(Object.keys(budget).sort(), dirsNow);
  const r = spawnSync(
    process.execPath,
    [join(here, "../../src/core/scripts/check/lint-budget.script.mjs")],
    { encoding: "utf8" },
  );
  if (/oxlint did not answer/.test(r.stderr)) return; // oxlint not installed here: CI runs it after pnpm install
  assert.equal(r.status, 0, r.stderr + r.stdout);
});

test("workspaceDirs: every depth of `*` in the package globs (apps/<product>/<app>), only folders with a package.json", () => {
  const root = mkdtempSync(join(tmpdir(), "lint-budget-globs-"));
  const pkg = (dir) => {
    mkdirSync(join(root, dir), { recursive: true });
    writeFileSync(join(root, dir, "package.json"), "{}\n");
  };
  writeFileSync(
    join(root, "pnpm-workspace.yaml"),
    'packages:\n  - "apps/*"\n  - "apps/*/*"\n  - "packages/*/*"\n  - "services"\n\ncatalog:\n  x: 1\n',
  );
  for (const d of [
    "apps/academorix/journeys",
    "apps/academorix/console",
    "apps/sites/renderer",
    "packages/figentra/db",
    "services",
  ])
    pkg(d);
  mkdirSync(join(root, "apps/academorix/notes"), { recursive: true }); // no package.json: not a package
  assert.deepEqual(workspaceDirs(root), [
    "apps/academorix/console",
    "apps/academorix/journeys",
    "apps/sites/renderer",
    "packages/figentra/db",
    "services",
  ]);
});
