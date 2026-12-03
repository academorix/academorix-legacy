import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  AUTO_BOARD_MAX_COLUMNS,
  autoBoard,
  autoCalendar,
  BOARD_OTHER,
  boardColumns,
  boardIsReadOnly,
  dayOf,
  DEFAULT_SCALE,
  editOutcome,
  MAX_SCALE_STEPS,
  offeredLayouts,
  openingDay,
  pickerStep,
  pickOutcome,
  placeByDate,
  planBoardMove,
  planBoardUndo,
  resolveLayout,
  sanitizeLayoutPref,
  scaleSteps,
  splitName,
} from "../list-layouts.ts";
import { readListUrl } from "../list-model.ts";

describe("which layouts a list offers", () => {
  it("is Table and Cards when it declares nothing", () => {
    assert.deepEqual(offeredLayouts(undefined), ["table", "cards"]);
  });
  it("adds a board that names its field and columns, and a calendar that names its date", () => {
    assert.deepEqual(
      offeredLayouts({
        board: { groupBy: "status", columns: [{ id: "a" }] },
        calendar: { dateField: "date" },
      }),
      ["table", "cards", "board", "calendar"],
    );
  });
  it("does not offer a board with no columns, and can turn Cards off", () => {
    assert.deepEqual(offeredLayouts({ cards: false, board: { groupBy: "s", columns: [] } }), [
      "table",
    ]);
  });
  it("gives Table for a layout the list does not offer", () => {
    assert.equal(resolveLayout("board", ["table", "cards"]), "table");
    assert.equal(resolveLayout("cards", ["table", "cards"]), "cards");
    assert.equal(resolveLayout(undefined, ["table", "cards"]), "table");
  });
  it("keeps only a saved layout that is offered", () => {
    assert.equal(sanitizeLayoutPref("calendar", ["table", "calendar"]), "calendar");
    assert.equal(sanitizeLayoutPref("calendar", ["table"]), null);
    assert.equal(sanitizeLayoutPref({ x: 1 }, ["table"]), null);
  });
  it("reads board and calendar from the address", () => {
    assert.deepEqual(readListUrl(new URLSearchParams("layout=board")), { layout: "board" });
    assert.deepEqual(readListUrl(new URLSearchParams("layout=calendar")), { layout: "calendar" });
  });
});

describe("board", () => {
  const cols = [
    { id: "active", label: "Active" },
    { id: "suspended", label: "Suspended" },
  ];
  const rows = [
    { id: 1, s: "active" },
    { id: 2, s: "suspended" },
    { id: 3, s: "active" },
    { id: 4, s: "gone" },
  ];
  it("makes a column per declared value, keeps empty ones, and one for the rest", () => {
    const out = boardColumns(rows, cols, (r) => r.s, "Other");
    assert.deepEqual(
      out.map((c) => [c.id, c.rows.length]),
      [
        ["active", 2],
        ["suspended", 1],
        [BOARD_OTHER, 1],
      ],
    );
    const empty = boardColumns([], cols, (r: { s: string }) => r.s, "Other");
    assert.equal(empty.length, 2);
  });
  it("is read-only unless the list declared a free or reversible move", () => {
    assert.equal(boardIsReadOnly(undefined), true);
    assert.equal(boardIsReadOnly({ cost: "people" }), true);
    assert.equal(boardIsReadOnly({ cost: "money" }), true);
    assert.equal(boardIsReadOnly({ cost: "reversible" }), false);
    assert.equal(boardIsReadOnly({ cost: "free" }), false);
  });
  it("plans a move only through a free or reversible rule", () => {
    const rule = { cost: "reversible", canMove: () => null };
    assert.deepEqual(planBoardMove(rule, rows[0], "active", "suspended"), { kind: "move" });
    assert.deepEqual(planBoardMove(rule, rows[0], "active", "active"), { kind: "none" });
    assert.deepEqual(planBoardMove(rule, rows[0], "active", BOARD_OTHER), { kind: "none" });
    assert.deepEqual(planBoardMove({ ...rule, cost: "people" }, rows[0], "active", "suspended"), {
      kind: "none",
    });
    assert.deepEqual(planBoardMove(undefined, rows[0], "active", "suspended"), { kind: "none" });
  });
  it("says why a card cannot go there", () => {
    const rule = { cost: "free", canMove: () => "Archived athletes stay archived" };
    assert.deepEqual(planBoardMove(rule, rows[0], "active", "suspended"), {
      kind: "blocked",
      reason: "Archived athletes stay archived",
    });
  });
});

describe("calendar", () => {
  it("reads a real day from a date or a date-time", () => {
    assert.equal(dayOf("2026-11-17"), "2026-11-17");
    assert.equal(dayOf("2026-11-17T09:30:00Z"), "2026-11-17");
    assert.equal(dayOf("2026-02-30"), null);
    assert.equal(dayOf(""), null);
    assert.equal(dayOf(null), null);
  });
  it("places rows on their day and counts the ones with no date", () => {
    const { placed, unplaced } = placeByDate(
      [{ d: "2026-11-02" }, { d: null }, { d: "nope" }, { d: "2026-11-02T10:00:00Z" }],
      (r) => r.d,
    );
    assert.equal(placed.length, 2);
    assert.equal(unplaced, 2);
    assert.equal(placed[1]!.day, "2026-11-02");
  });
  it("opens on the next placed day, else the last one, else today", () => {
    assert.equal(
      openingDay(["2026-11-01", "2026-11-20", "2026-12-01"], "2026-11-17"),
      "2026-11-20",
    );
    assert.equal(openingDay(["2026-10-01", "2026-10-09"], "2026-11-17"), "2026-10-09");
    assert.equal(openingDay([], "2026-11-17"), "2026-11-17");
  });
});

describe("in-place edit keys", () => {
  it("Enter saves what changed, Escape cancels", () => {
    assert.deepEqual(editOutcome("Enter", " Adam Saleh ", "Adam Salem"), {
      kind: "save",
      value: "Adam Saleh",
    });
    assert.deepEqual(editOutcome("Escape", "whatever", "Adam"), { kind: "cancel" });
  });
  it("closes without saving when nothing changed", () => {
    assert.deepEqual(editOutcome("Enter", "Adam ", "Adam"), { kind: "cancel" });
    assert.deepEqual(editOutcome("Blur", "Adam", "Adam"), { kind: "cancel" });
  });
  it("keeps the edit open with the message when the value is not valid", () => {
    const validate = (v: string) => (v ? null : "Required");
    assert.deepEqual(editOutcome("Enter", "  ", "Adam", validate), {
      kind: "invalid",
      message: "Required",
    });
    assert.deepEqual(editOutcome("Blur", "", "Adam", validate), { kind: "cancel" });
  });
  it("ignores other keys", () => {
    assert.deepEqual(editOutcome("a", "x", "y"), { kind: "keep" });
  });
});

describe("splitName", () => {
  const old = { firstName: "Mary Ann", lastName: "van Dijk" };
  it("keeps the part that was not touched", () => {
    assert.deepEqual(splitName("Mary Ann Smith", old), {
      firstName: "Mary Ann",
      lastName: "Smith",
    });
    assert.deepEqual(splitName("Jo van Dijk", old), { firstName: "Jo", lastName: "van Dijk" });
  });
  it("splits at the first space when both changed", () => {
    assert.deepEqual(splitName("Omar Al Hashimi", old), {
      firstName: "Omar",
      lastName: "Al Hashimi",
    });
  });
  it("keeps the old last name for a single word, and refuses nothing typed", () => {
    assert.deepEqual(splitName("Omar", old), { firstName: "Omar", lastName: "van Dijk" });
    assert.equal(splitName("   ", old), null);
  });
});

describe("the layouts every list gets (autoBoard, autoCalendar)", () => {
  interface Row {
    name: string;
    status: string;
    team: string;
    joined: string | null;
    fee: number;
  }
  const rows: Row[] = [
    { name: "A", status: "Active", team: "U10", joined: "2026-03-01", fee: 100 },
    { name: "B", status: "Paused", team: "U10", joined: null, fee: 200 },
    { name: "C", status: "Active", team: "U12", joined: "2026-04-11T09:00:00Z", fee: 0 },
  ];
  const cols = [
    { id: "name", isPrimary: true, value: (r: Row) => r.name, group: (r: Row) => r.name },
    { id: "team", value: (r: Row) => r.team, group: (r: Row) => r.team },
    { id: "status", card: "status", value: (r: Row) => r.status, group: (r: Row) => r.status },
    { id: "fee", value: (r: Row) => r.fee },
    { id: "joined", value: (r: Row) => r.joined },
  ];

  it("boards by the status column first, columns in the order they appear", () => {
    const b = autoBoard(cols, rows);
    assert.equal(b?.groupBy, "status");
    assert.deepEqual(b?.columns, ["Active", "Paused"]);
    assert.equal(b?.groupOf(rows[1]!), "Paused");
  });
  it("never boards by the title column, and needs 2 to 8 groups", () => {
    assert.equal(autoBoard([cols[0]!], rows), null);
    const one = rows.map((r) => ({ ...r, status: "Active", team: "U10" }));
    assert.equal(autoBoard(cols, one), null);
    const many = Array.from({ length: AUTO_BOARD_MAX_COLUMNS + 1 }, (_, i) => ({
      ...rows[0]!,
      status: `s${i}`,
    }));
    assert.equal(autoBoard([cols[2]!], many), null);
  });
  it("finds the date column by its values, skipping numbers and empty values", () => {
    const c = autoCalendar(cols, rows);
    assert.equal(c?.dateField, "joined");
    assert.equal(c?.dateOf(rows[2]!), "2026-04-11T09:00:00Z");
  });
  it("prefers a column that says it is a date, and finds none when no row has a day", () => {
    const declared = [...cols, { id: "due", date: () => "2026-01-01" }];
    assert.equal(autoCalendar(declared, rows)?.dateField, "due");
    const noDays = rows.map((r) => ({ ...r, joined: null }));
    assert.equal(autoCalendar(cols, noDays), null);
    const mixed = [...rows, { ...rows[0]!, joined: "soon" }];
    assert.equal(autoCalendar(cols, mixed), null);
  });
});

describe("in-place scale and colour cells (ACA-3863)", () => {
  it("offers 1 to 5 when the list names no scale", () => {
    assert.deepEqual(scaleSteps(undefined), [1, 2, 3, 4, 5]);
    assert.deepEqual(scaleSteps(null), [DEFAULT_SCALE.min, 2, 3, 4, DEFAULT_SCALE.max]);
  });
  it("rounds, orders and caps the steps", () => {
    assert.deepEqual(scaleSteps({ min: 0, max: 3 }), [0, 1, 2, 3]);
    assert.deepEqual(scaleSteps({ min: 5, max: 1 }), [1, 2, 3, 4, 5]);
    assert.deepEqual(scaleSteps({ min: 1.4, max: 3.6 }), [1, 2, 3, 4]);
    assert.equal(scaleSteps({ min: 1, max: 100 }).length, MAX_SCALE_STEPS);
    assert.deepEqual(scaleSteps({ min: Number.NaN, max: 3 }), [1, 2, 3, 4, 5]);
  });
  it("moves along the choices with the arrows, Home and End, wrapping at the ends", () => {
    assert.equal(pickerStep("ArrowRight", 0, 5), 1);
    assert.equal(pickerStep("ArrowDown", 4, 5), 0);
    assert.equal(pickerStep("ArrowLeft", 0, 5), 4);
    assert.equal(pickerStep("ArrowUp", 2, 5), 1);
    assert.equal(pickerStep("Home", 3, 5), 0);
    assert.equal(pickerStep("End", 0, 5), 4);
    assert.equal(pickerStep("a", 0, 5), null);
    assert.equal(pickerStep("ArrowRight", 0, 0), null);
  });
  it("swaps the side arrows right to left", () => {
    assert.equal(pickerStep("ArrowLeft", 0, 5, true), 1);
    assert.equal(pickerStep("ArrowRight", 0, 5, true), 4);
  });
  it("saves a different pick and just closes on the same one", () => {
    assert.deepEqual(pickOutcome("4", "3"), { kind: "save", value: "4" });
    assert.deepEqual(pickOutcome("red", "red"), { kind: "cancel" });
  });
});

describe("board Moved / Undo (ACA-3863)", () => {
  const move = {
    cost: "reversible" as const,
    canMove: (row: { status: string }, to: string) =>
      row.status === "archived" && to === "suspended" ? "Not from archived" : null,
  };
  it("asks the list's own rule for the way back", () => {
    assert.deepEqual(planBoardUndo(move, { status: "suspended" }, "active", "suspended"), {
      kind: "move",
    });
  });
  it("says why the way back is blocked", () => {
    assert.deepEqual(planBoardUndo(move, { status: "archived" }, "suspended", "archived"), {
      kind: "blocked",
      reason: "Not from archived",
    });
  });
  it("puts nothing back on a read-only board or from Other", () => {
    assert.deepEqual(planBoardUndo(undefined, { status: "a" }, "a", "b"), { kind: "none" });
    assert.deepEqual(planBoardUndo(move, { status: "a" }, BOARD_OTHER, "a"), { kind: "none" });
  });
});
