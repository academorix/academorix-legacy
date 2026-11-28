import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

/*
 * ACA-2645 guard: there is one scope switcher, the header's. No settings page keeps an "Applies to"
 * picker, a scope picker of its own or a stored scope choice; settings read the active scope through
 * `useActiveScope` (the settings scope provider and `useFrameworkScope` both follow it).
 */

const SRC = new URL("../../../", import.meta.url);
const files = readdirSync(SRC, { recursive: true })
  .map(String)
  .filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\.tsx?$/.test(f) && !f.includes("node_modules"))
  .map((f) => ({ path: f.replaceAll("\\", "/"), text: readFileSync(new URL(f, SRC), "utf8") }));

const offenders = (pattern: RegExp, within = (_path: string) => true) =>
  files.filter((f) => within(f.path) && pattern.test(f.text)).map((f) => f.path);

const settingsArea = (path: string) =>
  path.startsWith("components/dashboard/settings/") ||
  path.startsWith("components/platform/settings-window/");

test("no file draws the old 'Applies to' scope picker or its label", () => {
  assert.deepEqual(offenders(/["']console\.settings\.appliesTo["']/), []);
  assert.deepEqual(offenders(/["']console\.settings\.scopePicker["']/), []);
  assert.deepEqual(offenders(/["']settings\.fw\.scope\.label["']/), []);
  assert.deepEqual(offenders(/function ScopePicker\b/, settingsArea), []);
});

test("no settings page keeps a scope choice of its own", () => {
  assert.deepEqual(offenders(/academorix\.settings\.(scope|fwScope)\b/), []);
  assert.deepEqual(offenders(/\bsetScope\s*\(/, settingsArea), []);
  assert.deepEqual(offenders(/\[\s*scope\s*,\s*setScope\s*\]\s*=\s*useFrameworkScope/), []);
});

test("the settings scope and the framework scope follow the header's active scope", () => {
  const scope = files.find((f) => f.path === "components/dashboard/settings/scope.tsx");
  assert.ok(scope, "the settings scope provider exists");
  assert.match(scope.text, /useActiveScope\(\)/);
  assert.match(scope.text, /settingsScopeFor\(/);
  const page = files.find(
    (f) => f.path === "components/dashboard/settings/framework/framework-page.tsx",
  );
  assert.ok(page, "the framework page exists");
  assert.match(page.text, /useActiveScope\(\)/);
  assert.match(page.text, /frameworkSelectorFor\(/);
});

test("the settings header draws the scope line with Change, which opens the header's switcher", () => {
  const line = files.find((f) => f.path === "components/dashboard/settings/scope-line.tsx");
  assert.ok(line, "the scope line exists");
  assert.match(line.text, /<WorkspaceSwitcher\b/);
  assert.match(line.text, /useAllOfLevel\(\)/);
  assert.match(line.text, /useScopeLabel\(\)/);
  const header = files.find(
    (f) => f.path === "components/dashboard/settings/settings-page-header.tsx",
  );
  assert.ok(header);
  assert.match(header.text, /<ScopeEditingLine edited=\{lineTarget\} \/>/);
  // The line names the scope the page edits (the settings scope, or a framework selector), never
  // the raw header scope alone (ACA-2645 r2), and only as the page declares it (r3): the settings
  // scope is read for a page that declares "settings-scope", never as a fallback for one that
  // declares nothing.
  assert.match(line.text, /SettingsScopeContext/);
  assert.match(line.text, /declared === "settings-scope" \? coded : declared/);
  assert.doesNotMatch(line.text, /=== undefined \? coded/);
  assert.match(line.text, /scopeLineFor\(/);
  assert.match(line.text, /<ArrowButton\b/);
});
