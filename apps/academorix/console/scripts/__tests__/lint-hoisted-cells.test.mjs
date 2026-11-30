#!/usr/bin/env node
/*
 * Lint pass, group 2 (react/no-unstable-nested-components and react/purity), pinned from the
 * sources: a table's cells are plain functions the table calls, so they are built by a function at
 * module scope (not an arrow defined in the component's render, which the rule counts as a component
 * defined during render), and what they need comes in as props. Impure clock reads live in an event
 * or a state initialiser, never in the render body. Part of `pnpm test`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (p) => readFileSync(new URL(`../../src/components/${p}`, import.meta.url), "utf8");

/** The text of the module-scope function `name` (from its `function` line to the closing brace at column 0). */
function moduleFunction(src, name) {
  const m = new RegExp(`^function ${name}\\(`, "m").exec(src);
  assert.ok(m, `${name} must be a function at module scope`);
  const end = src.indexOf("\n}\n", m.index);
  return src.slice(m.index, end + 3);
}

const BUILDERS = [
  ["website/team-switches.tsx", "teamColumns", ["team", "onSite", "coach", "timetable", "results"]],
  [
    "website/widgets/saved-widgets.tsx",
    "savedWidgetColumns",
    ["name", "style", "saved", "actions"],
  ],
  [
    "website/widgets/usage-tab.tsx",
    "bySiteColumns",
    ["site", "widgets", "views", "requests", "seen"],
  ],
  ["website/widgets/usage-tab.tsx", "byWidgetColumns", ["widget", "views", "then"]],
  [
    "website/widgets/keys-tab.tsx",
    "keyColumns",
    ["key", "kind", "sites", "lastUsed", "madeBy", "status", "actions"],
  ],
  ["website/history.tsx", "compareColumns", ["what", "version", "live"]],
];

test("each table's cells are built by a module-scope function and keep their columns", () => {
  for (const [file, name, ids] of BUILDERS) {
    const src = read(file);
    const body = moduleFunction(src, name);
    for (const id of ids)
      assert.match(body, new RegExp(`id: "${id}"`), `${name} keeps column ${id}`);
    // The component hands its closures in; it does not define the cells itself any more.
    assert.match(src, new RegExp(`columns=\\{${name}\\(|= ${name}\\(`), `${file} calls ${name}`);
    const others = BUILDERS.filter(([f]) => f === file).map(([, n]) => moduleFunction(src, n));
    assert.doesNotMatch(
      others.reduce((rest, b) => rest.replace(b, ""), src),
      /^\s+cell: \(/m,
      `${file} defines no cell outside ${name}`,
    );
  }
});

test("a table's cells still get the same props from the component", () => {
  assert.match(
    read("website/team-switches.tsx"),
    /teamColumns\(t, \{ canEdit: view\.canEdit, busy: isBusy, onStage \}\)/,
  );
  assert.match(
    read("website/widgets/keys-tab.tsx"),
    /keyColumns\(\{ w, when, canManage, onRotate, onRevoke \}\)/,
  );
  assert.match(
    read("website/widgets/usage-tab.tsx"),
    /bySiteColumns\(\{ w, count, widgetName \}\)/,
  );
  assert.match(
    read("website/widgets/usage-tab.tsx"),
    /byWidgetColumns\(\{ w, count, widgetName \}\)/,
  );
  assert.match(read("website/widgets/saved-widgets.tsx"), /onDelete: setDeleting/);
  assert.match(read("website/history.tsx"), /compareColumns\(\{\s*t,\s*versionLabel,\s*liveLabel:/);
});

test("the rotate dialog's grace date starts when Rotate is pressed, not from a clock read in render", () => {
  const keys = read("website/widgets/keys-tab.tsx");
  assert.match(keys, /setRotatedAt\(Date\.now\(\)\);\s*setRotating\(k\);/);
  assert.match(keys, /new Date\(openedAt \+ 7 \* 86_400_000\)/);
  assert.doesNotMatch(moduleFunction(keys, "RotateDialog"), /Date\.now\(\)/);
});

test("the usage tab's 'today / yesterday' reads the clock once, in a state initialiser", () => {
  const body = moduleFunction(read("website/widgets/usage-tab.tsx"), "SeenDay");
  assert.match(body, /const \[now\] = useState\(\(\) => Date\.now\(\)\);/);
  assert.doesNotMatch(body, /new Date\(\)/);
  assert.match(body, /console\.website\.widgets\.when\.today/);
  assert.match(body, /console\.website\.widgets\.when\.yesterday/);
});
