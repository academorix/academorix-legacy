#!/usr/bin/env node
/*
 * A shortcut hint is decoration, never part of a button's accessible name: the pilot import button
 * read "Import Ctrl+Enter", so getByRole("button", { name: /^Import$/ }) failed (items 42 and 46).
 * The shared `ShortcutKbd` marks the hint aria-hidden (the sheet that lists keys passes `always` and
 * stays readable); the button announces the key with its own `aria-keyshortcuts`.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import {
  ariaKeyShortcuts,
  SHORTCUTS,
  shortcutText,
} from "../../src/components/platform/command-center/shortcuts.ts";

const src = new URL("../../src/components/", import.meta.url).pathname;
const read = (rel) => readFileSync(join(src, rel), "utf8");

// The accessible name of a button, from its markup: text of every part not under aria-hidden.
function accessibleName(html) {
  let out = html;
  // Drop each aria-hidden element (the hint is not nested in another element of its own tag).
  out = out.replace(/<(\w+)[^>]*aria-hidden="true"[^>]*>.*?<\/\1>/g, "");
  return out.replace(/<[^>]+>/g, "").trim();
}

test("a button that shows a shortcut hint is named by its label only, and announces the key", () => {
  // 1. The one hint element is aria-hidden unless the key text is the content (`decorative={false}`:
  //    the shortcuts sheet, the desktop list, the welcome tour keep it readable).
  const kbd = read("platform/command-center/shortcut-kbd.tsx");
  assert.match(kbd, /decorative = true/);
  assert.match(kbd, /<Kbd aria-hidden=\{decorative \? true : undefined\}/);
  for (const rel of [
    "platform/command-center/shortcuts-sheet.tsx",
    "platform/command-center/desktop-shortcuts.tsx",
    "onboarding/welcome-tour.tsx",
  ])
    assert.match(read(rel), /decorative=\{false\}/, rel);

  // 2. What the browser then computes for the Import button: "Import", with the key announced.
  const hint = shortcutText(SHORTCUTS.primary, "other");
  const keys = ariaKeyShortcuts(SHORTCUTS.primary);
  assert.equal(hint, "Ctrl+Enter");
  assert.equal(keys, "Meta+Enter Control+Enter");
  const button = `<button aria-keyshortcuts="${keys}"><span>Import</span><kbd aria-hidden="true">${hint}</kbd></button>`;
  assert.equal(accessibleName(button), "Import");
  assert.doesNotMatch(accessibleName(button), /Ctrl/);

  // 3. Every shared button that draws a hint also announces the key (no silent shortcut).
  for (const rel of [
    "dashboard/crud/shortcut-button.tsx",
    "dashboard/crud/page-header.tsx",
    "dashboard/crud/filter-bar.tsx",
    "../../../../../packages/platform/web-ui/src/core/overlays/confirm-dialog.tsx",
    "dashboard/drawer/resource-drawer.tsx",
    "dashboard/drawer/record-pager.tsx",
    "platform/inline-confirm.tsx",
  ])
    assert.match(read(rel), /aria-keyshortcuts/, rel);
});
