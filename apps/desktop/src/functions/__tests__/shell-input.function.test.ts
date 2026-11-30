// Academorix file contract:
// Purpose: what the console sends the desktop layer is checked against the Tauri shell's limits: a wrong shape is refused,
//          odd ids and control characters are dropped, text and lists are capped, the prefs file keeps its defaults.
// Boundary: pure function tests.
// Runtime: node --test.
// Governing contract: functions/shell-input.function.ts; src-tauri/src/native.rs, prefs.rs.

import assert from "node:assert/strict";
import { test } from "node:test";

import { BridgeInputError } from "../../bridges/bridge.kind.ts";
import { MAX_ACADEMIES, MAX_BADGE, MAX_ENABLED, MAX_LABEL } from "../../constants/menu.constant.ts";
import {
  cleanText,
  DEFAULT_PREFS,
  idOk,
  parseBadgeInput,
  parseMenuState,
  parseMenuText,
  parseNotifyInput,
  parsePrefsFile,
  parsePrefsInput,
  parseSwitchInput,
} from "../shell-input.function.ts";

test("text is cleaned like native.rs: control characters go, it is capped and trimmed", () => {
  assert.equal(cleanText("  Hello\u0007\nworld  ", 80), "Helloworld");
  assert.equal(cleanText("abcdef", 3), "abc");
  assert.equal(cleanText("\u009b\u0000", 10), "");
  assert.equal(cleanText("مرحبا", 3), "مرح");
});

test("an id is short and plain", () => {
  for (const ok of ["palette", "academy:ten_1", "a.b-c"]) assert.ok(idOk(ok), ok);
  for (const bad of ["", "a b", "x".repeat(81), "<script>", 5, null])
    assert.ok(!idOk(bad), String(bad));
});

test("prefs: booleans only; a missing sounds keeps what is stored", () => {
  assert.deepEqual(parsePrefsInput({ tray: false, badge: true }), {
    tray: false,
    badge: true,
    sounds: null,
  });
  assert.deepEqual(parsePrefsInput({ tray: true, badge: false, sounds: false }), {
    tray: true,
    badge: false,
    sounds: false,
  });
  for (const bad of [
    null,
    "x",
    {},
    { tray: 1, badge: true },
    { tray: true, badge: true, sounds: "no" },
  ])
    assert.throws(() => parsePrefsInput(bad), BridgeInputError, JSON.stringify(bad));
});

test("the prefs file: missing, broken or partial keeps the defaults (all on)", () => {
  assert.deepEqual(DEFAULT_PREFS, { tray: true, badge: true, sounds: true });
  assert.deepEqual(parsePrefsFile(null), DEFAULT_PREFS);
  assert.deepEqual(parsePrefsFile("not json"), DEFAULT_PREFS);
  assert.deepEqual(parsePrefsFile("[1]"), DEFAULT_PREFS);
  assert.deepEqual(parsePrefsFile('{"tray":false}'), { ...DEFAULT_PREFS, tray: false });
  assert.deepEqual(parsePrefsFile('{"tray":false,"badge":false,"sounds":false,"dark":true}'), {
    tray: false,
    badge: false,
    sounds: false,
  });
  assert.deepEqual(parsePrefsFile('{"sounds":"off"}'), DEFAULT_PREFS);
});

test("badge: a whole number, capped; anything else is refused", () => {
  assert.equal(parseBadgeInput({ count: 0 }), 0);
  assert.equal(parseBadgeInput({ count: 7 }), 7);
  assert.equal(parseBadgeInput({ count: 10_000_000 }), MAX_BADGE);
  for (const bad of [null, 3, { count: -1 }, { count: 1.5 }, { count: "3" }, { count: Number.NaN }])
    assert.throws(() => parseBadgeInput(bad), BridgeInputError, JSON.stringify(bad));
});

test("notifications: text only, cleaned and capped; an empty title passes as empty (nothing is shown)", () => {
  assert.deepEqual(parseNotifyInput({ title: "New messages", body: "You have 3" }), {
    title: "New messages",
    body: "You have 3",
  });
  assert.deepEqual(parseNotifyInput({ title: "\u0007" }), { title: "", body: "" });
  assert.equal(parseNotifyInput({ title: "x".repeat(300) }).title.length, 120);
  for (const bad of [null, { title: 1 }, { title: "a", body: 2 }, { title: "x".repeat(2000) }])
    assert.throws(() => parseNotifyInput(bad), BridgeInputError, JSON.stringify(bad));
});

test("a one-switch key takes exactly its boolean", () => {
  const parse = parseSwitchInput("menu.set_typing", "typing");
  assert.equal(parse({ typing: true }), true);
  assert.equal(parse({ typing: false }), false);
  for (const bad of [null, true, {}, { typing: "yes" }])
    assert.throws(() => parse(bad), BridgeInputError, JSON.stringify(bad));
});

test("menu words: odd ids and empty labels are dropped, labels capped, a wrong shape refused", () => {
  assert.deepEqual(
    parseMenuText({
      entries: [
        { id: "palette", label: "Befehlszentrale" },
        { id: "bad id", label: "x" },
        { id: "terms", label: "  " },
        { id: "help-site", label: "h".repeat(100) },
      ],
    }),
    { palette: "Befehlszentrale", "help-site": "h".repeat(MAX_LABEL) },
  );
  for (const bad of [
    null,
    { entries: "x" },
    { entries: [1] },
    { entries: [{ id: "a", label: 3 }] },
    { entries: Array.from({ length: 201 }, () => ({ id: "a", label: "b" })) },
  ])
    assert.throws(() => parseMenuText(bad), BridgeInputError);
});

test("menu state: lists are filtered and capped like native.rs; a wrong shape is refused", () => {
  const academies = Array.from({ length: 20 }, (_, i) => ({
    id: `ten_${i}`,
    label: `Academy ${i}`,
    current: i === 0,
  }));
  const state = parseMenuState({
    signedIn: true,
    enabled: ["today", "bad id", ...Array.from({ length: 40 }, (_, i) => `x${i}`)],
    academies: [{ id: "bad id", label: "x", current: false }, ...academies],
    utcOffsetMinutes: 240,
  });
  assert.equal(state.signedIn, true);
  assert.equal(state.enabled[0], "today");
  assert.ok(!state.enabled.includes("bad id"));
  assert.equal(state.enabled.length, MAX_ENABLED);
  assert.equal(state.academies.length, MAX_ACADEMIES);
  assert.deepEqual(state.academies[0], { id: "ten_0", label: "Academy 0", current: true });
  for (const bad of [
    null,
    { signedIn: "yes", enabled: [], academies: [] },
    { signedIn: true, enabled: "today", academies: [] },
    { signedIn: true, enabled: [], academies: [{ id: "a", label: "b", current: "no" }] },
  ])
    assert.throws(() => parseMenuState(bad), BridgeInputError, JSON.stringify(bad));
});
