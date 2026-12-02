#!/usr/bin/env node
/*
 * Wave 17, the editor's per-person panel memory and the work rail's pin events, pinned from the
 * sources (the hook and the shell helpers need a browser to run). Part of `pnpm test`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (p) => readFileSync(new URL(`../../src/${p}`, import.meta.url), "utf8");
const domain = (p) =>
  readFileSync(
    new URL(`../../../../../packages/academorix/domain/src/core/${p}`, import.meta.url),
    "utf8",
  );

const memory = read("components/website/use-editor-panel-memory.ts");
const rail = read("components/platform/work-surface/work-rail.tsx");

test("the memory hook reads and writes the user setting website.editor.panels", () => {
  assert.match(memory, /useEffectiveSettings\("user"\)/);
  assert.match(memory, /scope: "user", key: EDITOR_PANELS_KEY/);
  assert.match(
    domain("site/site-editor-panels.ts"),
    /EDITOR_PANELS_KEY = "website\.editor\.panels"/,
  );
  // The write carries the row version so a second browser cannot be overwritten blindly.
  assert.match(memory, /expectedVersion: version/);
});

test("the saved choice is applied once and never written back by being applied", () => {
  assert.match(memory, /if \(!loaded \|\| applied\.current\) return;/);
  assert.match(memory, /applied\.current = true;/);
  assert.match(
    memory,
    /lastSaved\.current = stringifyEditorPanels\(\{ \.\.\.currentRef\.current, \.\.\.pref \}\)/,
  );
});

test("a change waits 800 ms, and closing the editor writes what is waiting", () => {
  assert.match(memory, /SAVE_AFTER_MS = 800/);
  assert.match(
    memory,
    /setTimeout\(\(\) => \{\s*pending\.current = null;\s*write\.current\(json\);/,
  );
  assert.match(
    memory,
    /\(\) => \(\) => \{\s*if \(pending\.current\) write\.current\(pending\.current\);/,
  );
});

test("this browser's newer choice is not overwritten by an older server value", () => {
  assert.match(memory, /if \(readUnsent\(\)\) \{/);
  assert.match(memory, /the server's older choice is not applied over it/);
  // The unsent flag is set while a change is waiting and cleared once the write got through.
  assert.match(memory, /writeUnsent\(true\)/);
  assert.match(
    memory,
    /onSuccess: \(\) => \{\s*lastSaved\.current = text;\s*writeUnsent\(false\);/,
  );
  // Nothing is written for a row the person may not edit.
  assert.match(memory, /if \(!editable \|\| text === lastSaved\.current\) return;/);
});

test("the rail pin travels by window events, so the shell and a page never import each other", () => {
  assert.match(rail, /PIN_REQUEST = "academorix:work-rail-pin"/);
  assert.match(rail, /PIN_CHANGED = "academorix:work-rail-pinned"/);
  assert.match(
    rail,
    /export function requestWorkRailPin\(on: boolean\): void \{\s*window\.dispatchEvent\(/,
  );
  assert.match(rail, /export function onWorkRailPinned\(/);
  assert.match(rail, /return \(\) => window\.removeEventListener\(PIN_CHANGED, handler\);/);
  // The editor hears the pin, it does not import the shell's internals.
  assert.match(memory, /onWorkRailPinned\(setRail\)/);
  assert.match(memory, /requestWorkRailPin\(pref\.rail\)/);
});
