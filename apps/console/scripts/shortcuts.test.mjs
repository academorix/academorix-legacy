#!/usr/bin/env node
/* Backlog 3D.17: one shortcut table for the shell, the sheet and the desktop menu. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  SHORTCUTS,
  codeOf,
  isShortcutEcho,
  markShortcutFired,
  matchesShortcut,
  menuAccelerators,
  shortcutLabel,
  toAccelerator,
} from "../src/components/platform/command-center/shortcuts.ts";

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
  // The rows of PAGE_ITEMS (the items the page acts on): `("id", "label", Some("accelerator"))`.
  const table = rust.slice(rust.indexOf("// shortcuts:begin"), rust.indexOf("// shortcuts:end"));
  assert.ok(table.length > 0, "native.rs lost its shortcuts:begin / shortcuts:end markers");
  const defaults = new Map(
    [...table.matchAll(/\("([^"]+)", "[^"]*", Some\("([^"]+)"\)\)/g)].map((m) => [m[1], m[2]]),
  );
  const wanted = menuAccelerators();
  assert.ok(wanted.length >= 6);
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
