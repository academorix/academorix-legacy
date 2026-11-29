#!/usr/bin/env node
/* Backlog 3D.17: one shortcut table for the shell, the sheet and the desktop menu. */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

import { SHORTCUTS_FILE, shortcutsJson } from "../desktop-shortcuts.mjs";
import {
  DESKTOP_HANDLING,
  DESKTOP_MENU_SHORTCUTS,
  DESKTOP_SHORTCUTS,
  MENU_SHORTCUTS,
  SHORTCUTS,
  formatShortcut,
  shortcutText,
  worksOnDesktop,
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
} from "../../src/components/platform/command-center/shortcuts.ts";
import { pickBinding } from "../../src/components/platform/command-center/use-shortcuts.ts";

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
  assert.equal("search" in SHORTCUTS, false, "Shift+Cmd+F is gone: Command K is the one search");
  assert.equal(toAccelerator(SHORTCUTS.preferences), "CmdOrCtrl+,");
  assert.equal(toAccelerator(SHORTCUTS.quickSearch), undefined);
  assert.equal(toAccelerator(SHORTCUTS.shortcuts), undefined);
});

test("Windows / Linux labels spell Ctrl", () => {
  assert.equal(shortcutLabel(SHORTCUTS.palette), "Ctrl+K");
  assert.equal(shortcutLabel(DESKTOP_SHORTCUTS.scheduleWindow), "Ctrl+Shift+N");
  assert.equal(shortcutLabel(SHORTCUTS.shortcuts), "?");
});

test("the shell's copy of the table is up to date (run scripts/desktop-shortcuts.mjs)", () => {
  assert.equal(readFileSync(SHORTCUTS_FILE, "utf8"), shortcutsJson());
  const rust = readFileSync(new URL("../../src-tauri/src/native.rs", import.meta.url), "utf8");
  // Rust keeps no list of keys: the table is the only place a chord is written.
  assert.doesNotMatch(rust.split("#[cfg(test)]")[0], /"(?:CmdOrCtrl|Ctrl|Cmd)\+[^"]*"/);
  for (const { id } of menuAccelerators())
    assert.match(rust, new RegExp(`\\("${id}", "`), `${id} is not a native menu item`);
});

test("every console shortcut is native, the page's, or marked unavailable on desktop", () => {
  // Everything that binds a shortcut, the table and the sheet aside (they only list them).
  const walk = (dir) =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory()
        ? e.name === "command-center"
          ? []
          : walk(new URL(`${e.name}/`, dir))
        : /\.tsx?$/.test(e.name)
          ? [readFileSync(new URL(e.name, dir), "utf8")]
          : [],
    );
  const sources = walk(new URL("../../src/components/", import.meta.url)).join("\n");
  const menu = new Set(Object.values(MENU_SHORTCUTS));
  for (const id of Object.keys(SHORTCUTS)) {
    const how = DESKTOP_HANDLING[id];
    assert.ok(how, `${id} has no desktop handling`);
    if (how === "menu") assert.ok(menu.has(id), `${id} has no native menu item`);
    else if (how === "page")
      assert.ok(
        new RegExp(`(?:SHORTCUTS\\.|["'])${id}\\b`).test(sources),
        `${id} is not bound by the shell or a page`,
      );
    else assert.ok(how.unavailable.length > 10, `${id} needs a reason`);
    assert.equal(worksOnDesktop(id), typeof how === "string");
  }
  for (const id of menu) assert.equal(DESKTOP_HANDLING[id], "menu", id);
});

test("desktop-only shortcuts keep to the operating system's own chords", () => {
  const chord = (s) => `${s.mod ? "mod+" : ""}${s.shift ? "shift+" : ""}${s.key.toLowerCase()}`;
  const consoleChords = new Set(Object.values(SHORTCUTS).map(chord));
  for (const [id, s] of Object.entries(DESKTOP_SHORTCUTS)) {
    assert.ok(s.mod, `${id} must use the modifier: a menu must not eat typing`);
    assert.ok(!consoleChords.has(chord(s)), `${id} reuses a console chord`);
  }
  assert.deepEqual(Object.keys(DESKTOP_MENU_SHORTCUTS).sort(), [
    "reload",
    "schedule-window",
    "zoom-in",
    "zoom-out",
    "zoom-reset",
  ]);
});

test("one formatter: glyphs on macOS, words elsewhere", () => {
  assert.deepEqual(formatShortcut(DESKTOP_SHORTCUTS.scheduleWindow, "mac"), ["⇧", "⌘", "N"]);
  assert.deepEqual(formatShortcut(DESKTOP_SHORTCUTS.scheduleWindow, "other"), [
    "Ctrl",
    "Shift",
    "N",
  ]);
  assert.equal(shortcutText(SHORTCUTS.palette, "mac"), "⌘K");
  assert.equal(shortcutText(SHORTCUTS.palette, "other"), "Ctrl+K");
  assert.equal(shortcutText(SHORTCUTS.primary, "mac"), "⌘↩");
  assert.equal(shortcutText(SHORTCUTS.primary, "other"), "Ctrl+Enter");
  assert.equal(shortcutText({ ctrl: true, mod: true, key: "F" }, "mac"), "⌃⌘F");
  assert.equal(shortcutText({ key: "F11" }, "other"), "F11");
  assert.equal(shortcutText({ key: "Escape" }, "mac"), "⎋");
  assert.equal(shortcutText(SHORTCUTS.quickSearch, "mac"), "/");
  assert.equal(shortcutText(DESKTOP_SHORTCUTS.zoomIn, "other"), "Ctrl+=");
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
  // The operating system's and the standard menus' chords are never taken.
  for (const c of [
    "mod+w",
    "mod+t",
    "mod+q",
    "mod+r",
    "mod+l",
    "mod+a",
    "mod+h",
    "mod+m",
    "mod+0",
    "mod+=",
    "mod+-",
    "mod+c",
    "mod+v",
    "mod+x",
    "mod+z",
  ])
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
  for (const id of ["palette", "create", "assistant", "preferences", "primary"])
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
  assert.equal(shortcutLive(SHORTCUTS.create, false), true);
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
