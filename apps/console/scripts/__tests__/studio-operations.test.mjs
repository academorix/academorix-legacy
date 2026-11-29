#!/usr/bin/env node
/* Row 12.11: the board editor's operation layer as data — batch names, batch ids, comment pins. */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  anchorFor,
  batchNameFor,
  boardPins,
  elementCaption,
  threadLetter,
  gestureName,
  newBatchId,
} from "../../src/components/studio/board-operations.ts";

const board = {
  schemaVersion: 1,
  mode: "field",
  surfaceId: "football-11",
  formationId: null,
  layers: [{ id: "players", name: "Players", visible: true, locked: false }],
  tokens: [
    {
      id: "p1",
      layerId: "players",
      kind: "player",
      athleteId: null,
      label: "Adam H.",
      number: 4,
      role: "CB",
      slotId: null,
      x: 10,
      y: 20,
      note: null,
    },
  ],
  arrows: [
    {
      id: "a1",
      layerId: "players",
      type: "pass",
      points: [1, 2, 3, 4],
      fromTokenId: null,
      toTokenId: null,
      appearsAt: 0,
      label: null,
    },
  ],
  zones: [
    {
      id: "z1",
      layerId: "players",
      shape: "rect",
      x: 30,
      y: 30,
      w: 10,
      h: 4,
      tone: "accent",
      label: null,
    },
  ],
  equipment: [],
  notes: [],
  frames: [],
  swim: null,
  sequence: null,
};

const comment = (id, over = {}) => ({
  id,
  entityType: "board",
  entityId: "brd_x",
  parentId: null,
  author: { userId: "usr_a", name: "Coach A" },
  body: "x",
  mentions: [],
  attachments: [],
  anchor: null,
  reactions: [],
  pinnedAt: null,
  pinnedBy: null,
  resolvedAt: null,
  resolvedBy: null,
  editedAt: null,
  deleted: false,
  createdAt: "2026-10-16T10:00:00Z",
  canEdit: true,
  canDelete: true,
  ...over,
});

test("every command maps to a fixed batch name", () => {
  assert.equal(batchNameFor({ type: "add", elements: [] }), "add");
  assert.equal(batchNameFor({ type: "remove", ids: [] }), "remove");
  assert.equal(batchNameFor({ type: "translate", ids: [], dx: 1, dy: 0 }), "move");
  assert.equal(batchNameFor({ type: "update", id: "p1", patch: {} }), "edit");
  assert.equal(batchNameFor({ type: "frame_positions", frameId: "f1", positions: {} }), "keyframe");
  assert.equal(batchNameFor({ type: "frame_patch", frameId: "f1", patches: {} }), "step");
  assert.equal(batchNameFor({ type: "replace", content: board }), "edit");
});

test("gesture keys name their batch", () => {
  const cmd = { type: "update", id: "p1", patch: { label: "A" } };
  assert.equal(gestureName("drag", cmd), "move");
  assert.equal(gestureName("patch:p1", cmd), "step");
  assert.equal(gestureName("label:p1", cmd), "edit");
});

test("batch ids fit what the server accepts", () => {
  const id = newBatchId(() => "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d");
  assert.match(id, /^[A-Za-z0-9_-]{1,40}$/);
  assert.notEqual(newBatchId(), newBatchId());
  assert.match(
    newBatchId(() => "a/b c?d".repeat(20)),
    /^[A-Za-z0-9_-]{1,40}$/,
  );
});

test("pins follow their element, stay put when it is gone, and skip resolved ones", () => {
  const positions = new Map([["p1", { x: 12, y: 22 }]]);
  const pages = [
    {
      pinned: [],
      comments: [
        comment("c3", {
          createdAt: "2026-10-16T12:00:00Z",
          anchor: { elementId: "gone", x: 5, y: 6 },
        }),
        comment("c2", {
          createdAt: "2026-10-16T11:00:00Z",
          anchor: { elementId: "p1", x: 10, y: 20 },
        }),
        comment("c1", { anchor: { elementId: null, x: 50, y: 30 } }),
        comment("c4", {
          anchor: { elementId: null, x: 1, y: 1 },
          resolvedAt: "2026-10-16T13:00:00Z",
        }),
        comment("c5", { anchor: null }),
        comment("c6", { anchor: { elementId: null, x: 1, y: 1 }, deleted: true }),
      ],
    },
  ];
  const pins = boardPins(pages, board, positions);
  assert.deepEqual(
    pins.map((p) => [p.id, p.n, p.letter, p.at, p.attached, p.orphan]),
    [
      // On a point: never an orphan. On a removed element: an orphan (its pin is gone).
      ["c1", 1, "A", { x: 50, y: 30 }, false, false],
      ["c2", 2, "B", { x: 12, y: 22 }, true, false],
      ["c3", 3, "C", { x: 5, y: 6 }, false, true],
    ],
  );
  assert.equal(boardPins(pages, board, positions, { includeResolved: true }).length, 4);
});

test("threads are lettered A to Z, then AA, AB, like spreadsheet columns", () => {
  assert.deepEqual([1, 2, 26, 27, 28, 52, 53].map(threadLetter), [
    "A",
    "B",
    "Z",
    "AA",
    "AB",
    "AZ",
    "BA",
  ]);
});

test("a new comment pins to the single selected element, else to the picked point", () => {
  const positions = new Map([["p1", { x: 12, y: 22 }]]);
  assert.deepEqual(anchorFor(board, positions, ["p1"], null), { elementId: "p1", x: 12, y: 22 });
  assert.deepEqual(anchorFor(board, positions, ["z1"], null), { elementId: "z1", x: 35, y: 30 });
  assert.deepEqual(anchorFor(board, positions, [], { x: 1.234, y: 5 }), {
    elementId: null,
    x: 1.23,
    y: 5,
  });
  assert.equal(anchorFor(board, positions, ["p1", "a1"], null), null);
  assert.equal(anchorFor(board, positions, [], null), null);
});

test("conflict captions name the element without inventing anything", () => {
  const names = {
    player: "Player",
    arrow: "Arrow",
    zone: "Zone",
    equipment: "Equipment",
    note: "Note",
  };
  assert.equal(elementCaption({ el: "token", ...board.tokens[0] }, names), "Adam H.");
  assert.equal(elementCaption({ el: "token", ...board.tokens[0], label: "" }, names), "CB");
  assert.equal(elementCaption({ el: "arrow", ...board.arrows[0] }, names), "Arrow");
  assert.equal(elementCaption({ el: "zone", ...board.zones[0] }, names), "Zone");
});
