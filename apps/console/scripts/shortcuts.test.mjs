#!/usr/bin/env node
/* Row 20.31: one shortcut registry drives both the handlers and the HeroUI `Kbd` hints. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  ariaKeyShortcuts,
  comboGlyphs,
  createDispatcher,
  isApplePlatform,
  isTypingTarget,
  matchesCombo,
  SHORTCUT_ORDER,
  SHORTCUTS,
} from "../src/components/platform/shortcuts/shortcuts.ts";

const key = (k, mods = {}) => ({
  key: k,
  metaKey: false,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  target: null,
  defaultPrevented: false,
  ...mods,
});
const input = { tagName: "INPUT", isContentEditable: false };

test("mod matches ⌘ and Ctrl, case-insensitively, and nothing else", () => {
  const k = SHORTCUTS.palette.combo;
  assert.equal(matchesCombo(key("k", { metaKey: true }), k), true);
  assert.equal(matchesCombo(key("K", { ctrlKey: true }), k), true);
  assert.equal(matchesCombo(key("k"), k), false);
  assert.equal(matchesCombo(key("k", { metaKey: true, altKey: true }), k), false);
  assert.equal(matchesCombo(key("k", { metaKey: true, shiftKey: true }), k), false);
  assert.equal(matchesCombo(key("Enter", { metaKey: true }), SHORTCUTS.primary.combo), true);
  assert.equal(matchesCombo(key("Enter"), SHORTCUTS.primary.combo), false);
});

test('"?" needs Shift on most layouts, so Shift does not stop it', () => {
  assert.equal(matchesCombo(key("?", { shiftKey: true }), SHORTCUTS.help.combo), true);
  assert.equal(matchesCombo(key("?"), SHORTCUTS.help.combo), true);
  assert.equal(matchesCombo(key("?", { ctrlKey: true }), SHORTCUTS.help.combo), false);
});

test("aria-keyshortcuts names both modifiers", () => {
  assert.equal(ariaKeyShortcuts(SHORTCUTS.palette.combo), "Meta+K Control+K");
  assert.equal(ariaKeyShortcuts(SHORTCUTS.primary.combo), "Meta+Enter Control+Enter");
  assert.equal(ariaKeyShortcuts(SHORTCUTS.close.combo), "Escape");
});

test("hints draw ⌘ on Apple, Ctrl elsewhere; named keys become glyphs", () => {
  assert.deepEqual(comboGlyphs(SHORTCUTS.primary.combo, true), {
    glyphs: ["command", "enter"],
    text: null,
  });
  assert.deepEqual(comboGlyphs(SHORTCUTS.palette.combo, false), { glyphs: ["ctrl"], text: "K" });
  assert.deepEqual(comboGlyphs(SHORTCUTS.close.combo, true), { glyphs: ["escape"], text: null });
  assert.deepEqual(comboGlyphs(SHORTCUTS.help.combo, true), { glyphs: [], text: "?" });
  assert.equal(isApplePlatform("MacIntel"), true);
  assert.equal(isApplePlatform("iPad"), true);
  assert.equal(isApplePlatform("Win32"), false);
  assert.equal(isApplePlatform(undefined), false);
});

test("typing targets: inputs, textareas, selects, contenteditable", () => {
  assert.equal(isTypingTarget(input), true);
  assert.equal(isTypingTarget({ tagName: "TEXTAREA" }), true);
  assert.equal(isTypingTarget({ tagName: "DIV", isContentEditable: true }), true);
  assert.equal(isTypingTarget({ tagName: "BUTTON" }), false);
  assert.equal(isTypingTarget(null), false);
});

test("the innermost binding owns the chord; removing it hands the chord back", () => {
  const d = createDispatcher();
  const ran = [];
  d.add({ id: "primary", run: () => ran.push("page.add"), isEnabled: () => true });
  const removeDrawer = d.add({
    id: "primary",
    run: () => ran.push("drawer.save"),
    isEnabled: () => true,
  });
  assert.equal(d.handle(key("Enter", { metaKey: true })), true);
  assert.deepEqual(ran, ["drawer.save"]);
  removeDrawer();
  d.handle(key("Enter", { ctrlKey: true }));
  assert.deepEqual(ran, ["drawer.save", "page.add"]);
});

test("a disabled innermost binding swallows the key instead of falling through", () => {
  const d = createDispatcher();
  const ran = [];
  d.add({ id: "primary", run: () => ran.push("page.add"), isEnabled: () => true });
  d.add({ id: "primary", run: () => ran.push("drawer.save"), isEnabled: () => false });
  assert.equal(d.handle(key("Enter", { metaKey: true })), true);
  assert.deepEqual(ran, []);
});

test("single keys wait while typing; chords and a field's own handling are respected", () => {
  const d = createDispatcher();
  const ran = [];
  d.add({ id: "help", run: () => ran.push("help"), isEnabled: () => true });
  d.add({ id: "primary", run: () => ran.push("save"), isEnabled: () => true });
  assert.equal(d.handle(key("?", { shiftKey: true, target: input })), false);
  assert.equal(d.handle(key("Enter", { metaKey: true, target: input })), true);
  // A comment box already used ⌘↵ (preventDefault): the registry leaves it alone.
  assert.equal(d.handle(key("Enter", { metaKey: true, defaultPrevented: true })), false);
  assert.equal(d.handle(key("?", { shiftKey: true })), true);
  assert.deepEqual(ran, ["save", "help"]);
});

test("every listed shortcut has a label in en, ar and ru", () => {
  const catalogs = ["en", "ar", "ru"].map((l) =>
    JSON.parse(
      readFileSync(new URL(`../../../packages/figentra/i18n/locales/${l}.json`, import.meta.url)),
    ),
  );
  assert.deepEqual([...SHORTCUT_ORDER].sort(), Object.keys(SHORTCUTS).sort());
  for (const id of SHORTCUT_ORDER)
    for (const c of catalogs) assert.ok(c[SHORTCUTS[id].label], `${id}: ${SHORTCUTS[id].label}`);
});

test("no console screen hand-draws ⌘K / ⌘J outside the registry", () => {
  for (const f of [
    "../src/components/dashboard/shell.tsx",
    "../src/components/platform/command-center/shortcuts-sheet.tsx",
    "../src/components/platform/command-center/use-commands.tsx",
  ]) {
    const src = readFileSync(new URL(f, import.meta.url), "utf8");
    assert.doesNotMatch(src, /key: "[A-Z?]"/, f);
    assert.doesNotMatch(src, /e\.key\.toLowerCase\(\) === "[kj]"/, f);
  }
});
