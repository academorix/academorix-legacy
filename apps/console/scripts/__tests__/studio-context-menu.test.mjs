#!/usr/bin/env node
/* Test suite for the Coach Studio context menu model (spec 056 §23). */
import assert from "node:assert/strict";
import { test } from "node:test";

import { menuItems } from "../../src/components/studio/context-menu-model.ts";

/** Bottom → top. Players sit above arrows so a run starting at a player still picks the player. */
const DEFAULT_LAYERS = [
  { id: "equipment", name: "Equipment", visible: true, locked: false },
  { id: "zones", name: "Zones", visible: true, locked: false },
  { id: "drawing", name: "Arrows", visible: true, locked: false },
  { id: "players", name: "Players", visible: true, locked: false },
  { id: "notes", name: "Notes", visible: true, locked: false },
];

const emptyBoard = {
  schemaVersion: 1,
  mode: "field",
  surfaceId: "generic-field",
  formationId: null,
  layers: [...DEFAULT_LAYERS],
  tokens: [],
  arrows: [],
  zones: [],
  equipment: [],
  notes: [],
  frames: [],
  swim: null,
  sequence: null,
};

const boardWithToken = (overrides = {}) => ({
  ...emptyBoard,
  tokens: [
    {
      id: "p1",
      layerId: "players",
      kind: "player",
      athleteId: null,
      label: "Player",
      number: null,
      role: null,
      slotId: null,
      x: 0,
      y: 0,
      note: null,
      ...overrides,
    },
  ],
});

const boardWithArrow = (overrides = {}) => ({
  ...emptyBoard,
  arrows: [
    {
      id: "a1",
      layerId: "drawing",
      type: "pass",
      points: [0, 0, 10, 10],
      fromTokenId: null,
      toTokenId: null,
      appearsAt: 0,
      label: null,
      ...overrides,
    },
  ],
});

const boardWithZone = (overrides = {}) => ({
  ...emptyBoard,
  zones: [
    {
      id: "z1",
      layerId: "zones",
      shape: "rect",
      x: 0,
      y: 0,
      w: 10,
      h: 10,
      tone: "accent",
      label: null,
      ...overrides,
    },
  ],
});

test("readOnly returns empty list", () => {
  const board = boardWithToken({ athleteId: "ath_1" });
  const items = menuItems({ kind: "token", id: "p1" }, board, {
    readOnly: true,
    canPaste: false,
    squadAvailable: true,
  });
  assert.deepEqual(items, []);
});

test("stale element id returns empty list", () => {
  const items = menuItems({ kind: "token", id: "missing" }, emptyBoard, {
    readOnly: false,
    canPaste: false,
    squadAvailable: true,
  });
  assert.deepEqual(items, []);
});

test("token without athlete shows assign (disabled without squad)", () => {
  const board = boardWithToken({ athleteId: null });
  const items = menuItems({ kind: "token", id: "p1" }, board, {
    readOnly: false,
    canPaste: false,
    squadAvailable: false,
  });

  assert.ok(items.length > 0, "Menu should have items");
  const assignItem = items.find((i) => i.id === "assign");
  assert.ok(assignItem, "Should have assign item");
  assert.equal(assignItem.disabled, true, "assign should be disabled when squad is empty");
});

test("token without athlete shows assign (enabled with squad)", () => {
  const board = boardWithToken({ athleteId: null });
  const items = menuItems({ kind: "token", id: "p1" }, board, {
    readOnly: false,
    canPaste: false,
    squadAvailable: true,
  });

  const assignItem = items.find((i) => i.id === "assign");
  assert.ok(assignItem, "Should have assign item");
  assert.equal(assignItem.disabled, false, "assign should be enabled when squad is available");
});

test("token with athlete shows replace and remove-athlete", () => {
  const board = boardWithToken({ athleteId: "ath_1" });
  const items = menuItems({ kind: "token", id: "p1" }, board, {
    readOnly: false,
    canPaste: false,
    squadAvailable: true,
  });

  const replaceItem = items.find((i) => i.id === "replace");
  const removeItem = items.find((i) => i.id === "remove-athlete");

  assert.ok(replaceItem, "Should have replace item");
  assert.ok(removeItem, "Should have remove-athlete item");
});

test("token with athlete has delete with correct label", () => {
  const board = boardWithToken({ athleteId: "ath_1" });
  const items = menuItems({ kind: "token", id: "p1" }, board, {
    readOnly: false,
    canPaste: false,
    squadAvailable: true,
  });

  const deleteItem = items.find((i) => i.id === "delete");
  assert.ok(deleteItem, "Should have delete item");
  assert.equal(deleteItem.labelKey, "console.studio.menu.removeFromBoard");
  assert.equal(deleteItem.danger, true);
  assert.ok(deleteItem.separatorBefore, "delete should have separator");
});

test("arrow shows type radio items with correct checked state", () => {
  const board = boardWithArrow({ type: "pass" });
  const items = menuItems({ kind: "arrow", id: "a1" }, board, {
    readOnly: false,
    canPaste: false,
    squadAvailable: false,
  });

  const passItem = items.find((i) => i.id === "arrow-pass");
  const runItem = items.find((i) => i.id === "arrow-run");

  assert.ok(passItem, "Should have arrow-pass item");
  assert.ok(runItem, "Should have arrow-run item");
  assert.equal(passItem.checked, true, "pass should be checked");
  assert.equal(runItem.checked, false, "run should not be checked");
});

test("arrow shows reverse and curve actions", () => {
  const board = boardWithArrow({ type: "pass" });
  const items = menuItems({ kind: "arrow", id: "a1" }, board, {
    readOnly: false,
    canPaste: false,
    squadAvailable: false,
  });

  const reverseItem = items.find((i) => i.id === "reverse");
  const curveItem = items.find((i) => i.id === "curve");

  assert.ok(reverseItem, "Should have reverse item");
  assert.ok(curveItem, "Should have curve item");
});

test("arrow with 2 points has curve enabled", () => {
  const board = boardWithArrow({ points: [0, 0, 10, 10] });
  const items = menuItems({ kind: "arrow", id: "a1" }, board, {
    readOnly: false,
    canPaste: false,
    squadAvailable: false,
  });

  const curveItem = items.find((i) => i.id === "curve");
  assert.ok(curveItem, "Should have curve item");
  assert.equal(curveItem.disabled, false, "curve should be enabled for 2-point arrow");
  assert.equal(curveItem.labelKey, "console.studio.menu.curve");
});

test("arrow with 3 points has straighten enabled", () => {
  const board = boardWithArrow({ points: [0, 0, 5, 5, 10, 10] });
  const items = menuItems({ kind: "arrow", id: "a1" }, board, {
    readOnly: false,
    canPaste: false,
    squadAvailable: false,
  });

  const curveItem = items.find((i) => i.id === "curve");
  assert.ok(curveItem, "Should have curve item");
  assert.equal(curveItem.disabled, false, "straighten should be enabled for 3-point arrow");
  assert.equal(curveItem.labelKey, "console.studio.menu.straighten");
});

test("zone shows duplicate, lock-layer, bring-front, send-back, delete", () => {
  const board = boardWithZone();
  const items = menuItems({ kind: "zone", id: "z1" }, board, {
    readOnly: false,
    canPaste: false,
    squadAvailable: false,
  });

  assert.ok(
    items.find((i) => i.id === "duplicate"),
    "Should have duplicate",
  );
  assert.ok(
    items.find((i) => i.id === "lock-layer"),
    "Should have lock-layer",
  );
  assert.ok(
    items.find((i) => i.id === "bring-front"),
    "Should have bring-front",
  );
  assert.ok(
    items.find((i) => i.id === "send-back"),
    "Should have send-back",
  );
  assert.ok(
    items.find((i) => i.id === "delete"),
    "Should have delete",
  );
});

test("zone on locked layer shows unlock label", () => {
  const board = {
    ...boardWithZone(),
    layers: [{ id: "zones", name: "Zones", visible: true, locked: true }],
  };
  const items = menuItems({ kind: "zone", id: "z1" }, board, {
    readOnly: false,
    canPaste: false,
    squadAvailable: false,
  });

  const lockItem = items.find((i) => i.id === "lock-layer");
  assert.ok(lockItem, "Should have lock-layer item");
  assert.equal(lockItem.labelKey, "console.studio.menu.unlockLayer");
});

test("zone on unlocked layer shows lock label", () => {
  const board = {
    ...boardWithZone(),
    layers: [{ id: "zones", name: "Zones", visible: true, locked: false }],
  };
  const items = menuItems({ kind: "zone", id: "z1" }, board, {
    readOnly: false,
    canPaste: false,
    squadAvailable: false,
  });

  const lockItem = items.find((i) => i.id === "lock-layer");
  assert.ok(lockItem, "Should have lock-layer item");
  assert.equal(lockItem.labelKey, "console.studio.menu.lockLayer");
});

test("canvas shows paste (disabled without clipboard)", () => {
  const items = menuItems({ kind: "canvas", at: { x: 10, y: 10 } }, emptyBoard, {
    readOnly: false,
    canPaste: false,
    squadAvailable: false,
  });

  const pasteItem = items.find((i) => i.id === "paste");
  assert.ok(pasteItem, "Should have paste item");
  assert.equal(pasteItem.disabled, true, "paste should be disabled without clipboard");
});

test("canvas shows paste (enabled with clipboard)", () => {
  const items = menuItems({ kind: "canvas", at: { x: 10, y: 10 } }, emptyBoard, {
    readOnly: false,
    canPaste: true,
    squadAvailable: false,
  });

  const pasteItem = items.find((i) => i.id === "paste");
  assert.ok(pasteItem, "Should have paste item");
  assert.equal(pasteItem.disabled, false, "paste should be enabled with clipboard");
});

test("canvas shows add-player-here and select-all", () => {
  const items = menuItems({ kind: "canvas", at: { x: 10, y: 10 } }, emptyBoard, {
    readOnly: false,
    canPaste: false,
    squadAvailable: false,
  });

  assert.ok(
    items.find((i) => i.id === "add-player-here"),
    "Should have add-player-here",
  );
  assert.ok(
    items.find((i) => i.id === "select-all"),
    "Should have select-all",
  );
});

test("equipment shows duplicate, lock-layer, bring-front, send-back, delete", () => {
  const board = {
    ...emptyBoard,
    equipment: [
      {
        id: "e1",
        layerId: "equipment",
        kind: "cone",
        x: 0,
        y: 0,
        rotation: 0,
      },
    ],
  };
  const items = menuItems({ kind: "equipment", id: "e1" }, board, {
    readOnly: false,
    canPaste: false,
    squadAvailable: false,
  });

  assert.ok(
    items.find((i) => i.id === "duplicate"),
    "Should have duplicate",
  );
  assert.ok(
    items.find((i) => i.id === "lock-layer"),
    "Should have lock-layer",
  );
  assert.ok(
    items.find((i) => i.id === "bring-front"),
    "Should have bring-front",
  );
  assert.ok(
    items.find((i) => i.id === "send-back"),
    "Should have send-back",
  );
  assert.ok(
    items.find((i) => i.id === "delete"),
    "Should have delete",
  );
});

test("note shows duplicate, lock-layer, bring-front, send-back, delete", () => {
  const board = {
    ...emptyBoard,
    notes: [
      {
        id: "n1",
        layerId: "notes",
        x: 0,
        y: 0,
        text: "Test note",
      },
    ],
  };
  const items = menuItems({ kind: "note", id: "n1" }, board, {
    readOnly: false,
    canPaste: false,
    squadAvailable: false,
  });

  assert.ok(
    items.find((i) => i.id === "duplicate"),
    "Should have duplicate",
  );
  assert.ok(
    items.find((i) => i.id === "lock-layer"),
    "Should have lock-layer",
  );
  assert.ok(
    items.find((i) => i.id === "bring-front"),
    "Should have bring-front",
  );
  assert.ok(
    items.find((i) => i.id === "send-back"),
    "Should have send-back",
  );
  assert.ok(
    items.find((i) => i.id === "delete"),
    "Should have delete",
  );
});

test("canvas offers a comment pinned at the point (X.76)", () => {
  const items = menuItems({ kind: "canvas", at: { x: 10, y: 10 } }, emptyBoard, {
    readOnly: false,
    canPaste: false,
    squadAvailable: false,
  });
  const comment = items.find((i) => i.id === "comment-here");
  assert.ok(comment, "Should have comment-here");
  assert.equal(comment.separatorBefore, true);
});
