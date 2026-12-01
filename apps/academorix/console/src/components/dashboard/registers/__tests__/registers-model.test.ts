import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  advanceAfterMark,
  firstRegister,
  focusStep,
  foldPresent,
  idsInFilter,
  markRest,
  registerDays,
  registerFigures,
  sameMarks,
  statusForKey,
  tallyMarks,
  turnout,
  unmarkedCount,
  type Marks,
} from "../registers-model";

const ids = ["a", "b", "c", "d"];

describe("keys", () => {
  it("maps P, L, A, E in either case and nothing else", () => {
    assert.equal(statusForKey("p"), "present");
    assert.equal(statusForKey("L"), "late");
    assert.equal(statusForKey("a"), "absent");
    assert.equal(statusForKey("E"), "excused");
    assert.equal(statusForKey("x"), null);
    assert.equal(statusForKey("Enter"), null);
  });
  it("moves focus and stops at both ends", () => {
    assert.equal(focusStep(0, "ArrowUp", 4), 0);
    assert.equal(focusStep(3, "ArrowDown", 4), 3);
    assert.equal(focusStep(1, "ArrowDown", 4), 2);
    assert.equal(focusStep(2, "Home", 4), 0);
    assert.equal(focusStep(0, "End", 4), 3);
    assert.equal(focusStep(0, "x", 4), null);
    assert.equal(focusStep(0, "ArrowDown", 0), null);
  });
  it("advances to the next row not yet marked", () => {
    assert.equal(advanceAfterMark(ids, { a: "present", c: "late" }, 0), 1);
    assert.equal(advanceAfterMark(ids, { a: "present", b: "late" }, 0), 2);
    assert.equal(advanceAfterMark(ids, { a: "present", b: "late", c: "absent" }, 1), 3);
    assert.equal(advanceAfterMark(ids, {}, 3), 3);
  });
});

describe("marks", () => {
  it("marks the rest without touching marks already taken", () => {
    const out = markRest(ids, { b: "absent" }, "present");
    assert.deepEqual(out, { a: "present", b: "absent", c: "present", d: "present" });
  });
  it("counts the unmarked", () => {
    assert.equal(unmarkedCount(ids, { a: "late" }), 3);
  });
  it("compares marks athlete by athlete", () => {
    assert.equal(sameMarks({ a: "late" }, { a: "late" }), true);
    assert.equal(sameMarks({ a: "late" }, { a: "absent" }), false);
    assert.equal(sameMarks({ a: "late" }, {}), false);
  });
  it("tallies the roster only and computes the turnout", () => {
    const t = tallyMarks(ids, { a: "present", b: "late", c: "absent", gone: "excused" });
    assert.deepEqual(t, { present: 1, late: 1, absent: 1, excused: 0, unmarked: 1, marked: 3 });
    assert.equal(turnout(t), 2 / 3);
    assert.equal(turnout(tallyMarks(ids, {})), null);
  });
});

describe("registerFigures", () => {
  const row = (status: string, marked: number, present: number) =>
    ({ status, marked, present }) as never;
  it("counts what is to take, late, submitted and confirmed", () => {
    const f = registerFigures([
      row("open", 0, 0),
      row("late", 4, 3),
      row("submitted", 10, 8),
      row("confirmed", 12, 12),
    ]);
    assert.deepEqual(f, {
      toTake: 2,
      late: 1,
      submitted: 1,
      confirmed: 1,
      present: 23,
      marked: 26,
    });
  });
});

describe("count chips and the folded present line (AttendanceRegister board)", () => {
  const marks: Marks = { a: "present", b: "late", d: "present" };
  it("shows everyone, the unmarked or one mark, in roster order", () => {
    assert.deepEqual(idsInFilter(ids, marks, "all"), ["a", "b", "c", "d"]);
    assert.deepEqual(idsInFilter(ids, marks, "unmarked"), ["c"]);
    assert.deepEqual(idsInFilter(ids, marks, "present"), ["a", "d"]);
    assert.deepEqual(idsInFilter(ids, marks, "excused"), []);
  });
  it("folds the quiet present rows after the first ones, keeping order and anything to look at", () => {
    const roster = ["a", "b", "c", "d", "e", "f", "g"];
    const m: Marks = {
      a: "present",
      b: "late",
      c: "present",
      d: "present",
      e: "absent",
      f: "present",
      g: "present",
    };
    const out = foldPresent(roster, m, { g: "Left early" }, 3);
    assert.deepEqual(out.shown, ["a", "b", "c", "e", "g"]);
    assert.deepEqual(out.folded, ["d", "f"]);
  });
  it("never folds a single row", () => {
    const out = foldPresent(["a", "b", "c"], { a: "present", b: "present", c: "present" }, {}, 2);
    assert.deepEqual(out, { shown: ["a", "b", "c"], folded: [] });
  });
});

describe("a coach's register list", () => {
  const reg = (id: string, startsAt: string, status: string) => ({
    id,
    status,
    session: { event: { startsAt } },
  });
  const rows = [
    reg("old", "2026-11-10T16:00:00Z", "confirmed"),
    reg("late", "2026-11-12T16:00:00Z", "late"),
    reg("t2", "2026-11-13T17:00:00Z", "open"),
    reg("t1", "2026-11-13T16:30:00Z", "submitted"),
  ];
  const dayOf = (iso: string) => iso.slice(0, 10);
  it("puts today first, earliest first, then the earlier ones newest first", () => {
    const d = registerDays(rows, "2026-11-13", dayOf);
    assert.deepEqual(
      d.today.map((r) => r.id),
      ["t1", "t2"],
    );
    assert.deepEqual(
      d.earlier.map((r) => r.id),
      ["late", "old"],
    );
  });
  it("opens on today's first register still to take", () => {
    assert.equal(firstRegister(registerDays(rows, "2026-11-13", dayOf))?.id, "t2");
    // Nothing today: the newest earlier register still to take.
    assert.equal(firstRegister(registerDays(rows, "2026-11-14", dayOf))?.id, "t2");
    const done = rows.filter((r) => r.status !== "open" && r.status !== "late");
    assert.equal(firstRegister(registerDays(done, "2026-11-14", dayOf))?.id, "t1");
    assert.equal(firstRegister({ today: [], earlier: [] }), null);
  });
});

describe("where the board's parts are wired", () => {
  const view = readFileSync(new URL("../registers-view.tsx", import.meta.url), "utf8");
  const sheet = readFileSync(new URL("../session-register.tsx", import.meta.url), "utf8");
  it("gives a coach the two panes and the owner the table", () => {
    assert.match(view, /teamScoped \? \(\s*registers\.isError/);
    assert.match(view, /<CoachRegisters/);
    assert.match(view, /<RegisterPane/);
    assert.match(view, /teamScoped \? null : \(\s*<ResourceTable/);
  });
  it("keeps the range segment in the head, never under the sub line", () => {
    assert.match(view, /secondary=\{\s*<>\s*<ViewSegment/);
  });
  it("draws counts as chips, not tiles, and the board's title, foot and medical card", () => {
    assert.doesNotMatch(sheet, /KpiStrip|MetricKpi/);
    assert.match(sheet, /console\.registers\.session\.title/);
    assert.match(sheet, /<TagGroup/);
    assert.match(sheet, /console\.registers\.session\.progress/);
    assert.match(sheet, /SessionMedicalCardSheet/);
  });
});
