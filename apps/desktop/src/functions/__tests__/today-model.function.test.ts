// Academorix file contract:
// Purpose: the menu bar model is checked (shape, sizes, characters, console paths) and becomes the right rows.
// Boundary: pure function tests.
// Runtime: node --test.
// Governing contract: functions/today-model.function.ts; ACA-1201.

import assert from "node:assert/strict";
import { test } from "node:test";

import { BridgeInputError } from "../../bridges/bridge.kind.ts";
import {
  LAUNCHER_OFF,
  MAX_ITEMS,
  MAX_SECTIONS,
  parseTodayModel,
  trayEntries,
} from "../today-model.function.ts";

const model = {
  enabled: true,
  tooltip: "Academorix today",
  openLauncher: "Open the launcher",
  openApp: "Show Academorix",
  sections: [
    {
      heading: "Today's sessions",
      empty: "No sessions today",
      items: [{ id: "evt_1", label: "17:00 · U12 Lions", path: "/schedule?event=evt_1" }],
    },
    { heading: "Waiting for you", empty: null, items: [] },
  ],
};

test("a good model passes as it is", () => {
  assert.deepEqual(parseTodayModel(model), model);
});

test("off needs nothing else, and is the off model", () => {
  assert.equal(parseTodayModel({ enabled: false }), LAUNCHER_OFF);
  assert.equal(parseTodayModel({ enabled: false, sections: "junk" }), LAUNCHER_OFF);
  assert.deepEqual(trayEntries(LAUNCHER_OFF), []);
});

test("anything outside the shape is refused", () => {
  const bad: unknown[] = [
    null,
    "x",
    { ...model, enabled: "yes" },
    { ...model, tooltip: "" },
    { ...model, tooltip: "a\nb" },
    { ...model, openApp: "x".repeat(121) },
    { ...model, sections: "x" },
    { ...model, sections: Array.from({ length: MAX_SECTIONS + 1 }, () => model.sections[1]) },
    {
      ...model,
      sections: [
        {
          heading: "h",
          empty: null,
          items: Array.from({ length: MAX_ITEMS + 1 }, () => model.sections[0]?.items[0]),
        },
      ],
    },
    {
      ...model,
      sections: [
        {
          heading: "h",
          empty: null,
          items: [{ id: "a", label: "b", path: "https://evil.example" }],
        },
      ],
    },
    {
      ...model,
      sections: [
        { heading: "h", empty: null, items: [{ id: "a", label: "b", path: "//evil.example" }] },
      ],
    },
    {
      ...model,
      sections: [
        {
          heading: "h",
          empty: null,
          items: [{ id: "a", label: "b", path: "javascript:alert(1)" }],
        },
      ],
    },
    { ...model, sections: [{ heading: "h", empty: 3, items: [] }] },
    { ...model, sections: [null] },
  ];
  for (const input of bad)
    assert.throws(() => parseTodayModel(input), BridgeInputError, JSON.stringify(input));
});

test("the rows: launcher (with its shortcut), show, then each section under its heading", () => {
  assert.deepEqual(trayEntries(model), [
    {
      kind: "item",
      id: "launcher",
      label: "Open the launcher",
      action: { kind: "palette" },
      shortcut: true,
    },
    {
      kind: "item",
      id: "show",
      label: "Show Academorix",
      action: { kind: "show" },
      shortcut: false,
    },
    { kind: "separator" },
    { kind: "heading", label: "Today's sessions" },
    {
      kind: "item",
      id: "Today's sessions:evt_1",
      label: "17:00 · U12 Lions",
      action: { kind: "navigate", path: "/schedule?event=evt_1" },
      shortcut: false,
    },
    { kind: "separator" },
    { kind: "heading", label: "Waiting for you" },
  ]);
  const empty = trayEntries({
    ...model,
    sections: [{ heading: "Today's sessions", empty: "No sessions today", items: [] }],
  });
  assert.deepEqual(empty.at(-1), { kind: "note", label: "No sessions today" });
});

test("menu bar commands sit after Show, each acting by its id alone (ACA-2856)", () => {
  const rows = trayEntries(
    { ...LAUNCHER_OFF, enabled: true, openLauncher: "Open the launcher", openApp: "Show" },
    [{ id: "today", label: "Today's schedule" }],
  );
  assert.deepEqual(rows[2], {
    kind: "item",
    id: "command:today",
    label: "Today's schedule",
    action: { kind: "command", id: "today" },
    shortcut: false,
  });
  assert.deepEqual(trayEntries(LAUNCHER_OFF, [{ id: "today", label: "Today's schedule" }]), []);
});
