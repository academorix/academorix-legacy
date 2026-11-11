#!/usr/bin/env node
/* Backlog 3D.17: one shortcut table for the shell, the sheet and the desktop menu. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  SHORTCUTS,
  codeOf,
  isShortcutEcho,
  isSingleKeyShortcut,
  markShortcutFired,
  matchesShortcut,
  menuAccelerators,
  setSingleKeyShortcuts,
  shortcutLabel,
  shortcutLive,
  singleKeyShortcutsOn,
  toAccelerator,
} from "../src/components/platform/command-center/shortcuts.ts";
import { pickBinding } from "../src/components/platform/command-center/use-shortcuts.ts";

const key = (over) => ({
  code: "",
  key: "",
  metaKey: false,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  ...over,
});

test("codeOf maps glyphs to physical keys", () => {
  assert.equal(codeOf("K"), "KeyK");
  assert.equal(codeOf("k"), "KeyK");
  assert.equal(codeOf("1"), "Digit1");
  assert.equal(codeOf("/"), "Slash");
  assert.equal(codeOf("?"), "Slash");
  assert.equal(codeOf(","), "Comma");
  assert.equal(codeOf("Escape"), "Escape");
});

test("Mod+K binds by physical key, so an Arabic layout still opens the palette", () => {
  assert.ok(matchesShortcut(key({ code: "KeyK", key: "ن", ctrlKey: true }), SHORTCUTS.palette));
  assert.ok(matchesShortcut(key({ code: "KeyK", key: "k", metaKey: true }), SHORTCUTS.palette));
  assert.ok(!matchesShortcut(key({ code: "KeyK", key: "k" }), SHORTCUTS.palette));
  assert.ok(
    !matchesShortcut(
      key({ code: "KeyK", key: "k", ctrlKey: true, shiftKey: true }),
      SHORTCUTS.palette,
    ),
  );
});

test("AltGr (Ctrl+Alt) never fires a shortcut", () => {
  assert.ok(
    !matchesShortcut(
      key({ code: "KeyK", key: "k", ctrlKey: true, altKey: true }),
      SHORTCUTS.palette,
    ),
  );
});

test("? needs shift; the produced glyph is the fallback on other layouts", () => {
  assert.ok(matchesShortcut(key({ code: "Slash", key: "?", shiftKey: true }), SHORTCUTS.shortcuts));
  assert.ok(matchesShortcut(key({ code: "Comma", key: "?", shiftKey: true }), SHORTCUTS.shortcuts));
  assert.ok(matchesShortcut(key({ code: "Slash", key: "؟", shiftKey: true }), SHORTCUTS.shortcuts));
  assert.ok(!matchesShortcut(key({ code: "Slash", key: "/" }), SHORTCUTS.shortcuts));
  assert.ok(matchesShortcut(key({ code: "Slash", key: "/" }), SHORTCUTS.quickSearch));
});

test("only openers fire while typing", () => {
  assert.equal(SHORTCUTS.palette.whileTyping, true);
  assert.equal(SHORTCUTS.assistant.whileTyping, true);
  for (const id of ["quickSearch", "sidebar", "shortcuts", "create"]) {
    assert.equal("whileTyping" in SHORTCUTS[id], false, id);
  }
});

test("accelerators: CmdOrCtrl for Mod, none for plain keys", () => {
  assert.equal(toAccelerator(SHORTCUTS.palette), "CmdOrCtrl+K");
  assert.equal(toAccelerator(SHORTCUTS.search), "CmdOrCtrl+Shift+F");
  assert.equal(toAccelerator(SHORTCUTS.preferences), "CmdOrCtrl+,");
  assert.equal(toAccelerator(SHORTCUTS.quickSearch), undefined);
  assert.equal(toAccelerator(SHORTCUTS.shortcuts), undefined);
});

test("Windows / Linux labels spell Ctrl", () => {
  assert.equal(shortcutLabel(SHORTCUTS.palette), "Ctrl+K");
  assert.equal(shortcutLabel(SHORTCUTS.search), "Ctrl+Shift+F");
  assert.equal(shortcutLabel(SHORTCUTS.shortcuts), "?");
});

test("the native menu's default accelerators match the table", () => {
  const rust = readFileSync(new URL("../src-tauri/src/native.rs", import.meta.url), "utf8");
  const defaults = new Map(
    [...rust.matchAll(/item\(h, inner, "([^"]+)", "[^"]*", Some\("([^"]+)"\)\)/g)].map((m) => [
      m[1],
      m[2],
    ]),
  );
  const wanted = menuAccelerators();
  assert.ok(wanted.length >= 4);
  for (const { id, accelerator } of wanted) assert.equal(defaults.get(id), accelerator, id);
  for (const id of defaults.keys()) {
    assert.ok(
      wanted.some((w) => w.id === id),
      `${id} has an accelerator outside the table`,
    );
  }
});

test("a native menu echo of a shortcut the page just ran is dropped", () => {
  markShortcutFired("palette", 1000);
  assert.ok(isShortcutEcho("palette", 1200));
  assert.ok(!isShortcutEcho("palette", 2000));
  assert.ok(!isShortcutEcho("create", 1200));
});

test("no two shortcuts share a chord, and none takes a browser chord (#61)", () => {
  const chord = (s) =>
    `${s.mod ? "mod+" : ""}${s.shift || s.key === "?" ? "shift+" : ""}${s.key.toLowerCase()}`;
  const seen = new Map();
  for (const [id, s] of Object.entries(SHORTCUTS)) {
    const c = chord(s);
    assert.ok(!seen.has(c), `${id} and ${seen.get(c)} share ${c}`);
    seen.set(c, id);
  }
  for (const c of ["mod+w", "mod+t", "mod+q", "mod+r", "mod+l", "mod+a"])
    assert.ok(!seen.has(c), c);
});

test("plain-key shortcuts never fire while typing (#61)", () => {
  for (const [id, s] of Object.entries(SHORTCUTS)) {
    if (!s.mod) assert.equal("whileTyping" in s, false, id);
  }
});

test("single-key shortcuts: no ⌘ / Ctrl means single-key, ⇧ does not count (WCAG 2.1.4)", () => {
  for (const id of ["rowNext", "rowPrev", "quickSearch", "shortcuts", "sidebarAlt", "addFilter"])
    assert.equal(isSingleKeyShortcut(SHORTCUTS[id]), true, id);
  for (const id of ["palette", "search", "create", "assistant", "preferences", "primary"])
    assert.equal(isSingleKeyShortcut(SHORTCUTS[id]), false, id);
  // J / K stay the record keys (the common standard); only the preference turns them off.
  assert.equal(SHORTCUTS.rowNext.key, "J");
  assert.equal(SHORTCUTS.rowPrev.key, "K");
});

test("turning single-key shortcuts off leaves modifier shortcuts working", () => {
  assert.equal(shortcutLive(SHORTCUTS.rowNext, true), true);
  assert.equal(shortcutLive(SHORTCUTS.rowNext, false), false);
  assert.equal(shortcutLive(SHORTCUTS.shortcuts, false), false);
  assert.equal(shortcutLive(SHORTCUTS.palette, false), true);
  assert.equal(shortcutLive(SHORTCUTS.search, false), true);
  // The module flag the preference provider sets is the default.
  assert.equal(singleKeyShortcutsOn(), true);
  setSingleKeyShortcuts(false);
  try {
    assert.equal(singleKeyShortcutsOn(), false);
    assert.equal(shortcutLive(SHORTCUTS.rowPrev), false);
    assert.equal(shortcutLive(SHORTCUTS.palette), true);
  } finally {
    setSingleKeyShortcuts(true);
  }
  assert.equal(shortcutLive(SHORTCUTS.rowPrev), true);
});

test("the global listener skips a single-key binding while they are off", () => {
  const event = (over) => ({ repeat: false, isComposing: false, target: null, ...key(over) });
  const bindings = [
    { id: "rowNext", shortcut: SHORTCUTS.rowNext, run() {} },
    { id: "palette", shortcut: SHORTCUTS.palette, run() {} },
    { id: "shortcuts", shortcut: SHORTCUTS.shortcuts, run() {} },
  ];
  const j = event({ code: "KeyJ", key: "j" });
  const help = event({ code: "Slash", key: "?", shiftKey: true });
  const modK = event({ code: "KeyK", key: "k", metaKey: true });
  assert.equal(pickBinding(bindings, j, true)?.id, "rowNext");
  assert.equal(pickBinding(bindings, j, false), null);
  assert.equal(pickBinding(bindings, help, false), null);
  assert.equal(pickBinding(bindings, modK, false)?.id, "palette");
  setSingleKeyShortcuts(false);
  try {
    assert.equal(pickBinding(bindings, j), null);
    assert.equal(pickBinding(bindings, modK)?.id, "palette");
  } finally {
    setSingleKeyShortcuts(true);
  }
  assert.equal(pickBinding(bindings, j)?.id, "rowNext");
});
