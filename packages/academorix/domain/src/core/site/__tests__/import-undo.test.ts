import { describe, expect, it } from "vitest";
import {
  placementsChangedSinceImport,
  planUndo,
  sessionChangesSinceImport,
  type ImportBatch,
} from "../import-undo";

const rules = { order: ["attendance_marks", "sessions", "athletes", "teams"] };
const now = "2026-11-20T10:00:00Z";
const batch = (over: Partial<ImportBatch> = {}): ImportBatch => ({
  id: "b1",
  importedAt: "2026-11-19T10:00:00Z",
  status: "done",
  created: [
    { table: "teams", id: "t1" },
    { table: "athletes", id: "a1" },
    { table: "athletes", id: "a2" },
    { table: "sessions", id: "s1" },
    { table: "attendance_marks", id: "m1" },
  ],
  ...over,
});

describe("planUndo (MS-1e)", () => {
  it("removes every created row, children first, in a stable order", () => {
    const p = planUndo(batch(), [], rules, now);
    expect(p).toEqual({
      ok: true,
      counts: { remove: 5, keep: 0 },
      keep: [],
      remove: [
        { table: "attendance_marks", id: "m1" },
        { table: "sessions", id: "s1" },
        { table: "athletes", id: "a1" },
        { table: "athletes", id: "a2" },
        { table: "teams", id: "t1" },
      ],
    });
  });

  it("keeps a created row something now depends on, with the reasons", () => {
    const p = planUndo(
      batch(),
      [{ table: "athletes", id: "a1", usedBy: ["3 attendance marks", "a roster place"] }],
      rules,
      now,
    );
    expect(p).toMatchObject({
      ok: true,
      counts: { remove: 4, keep: 1 },
      keep: [
        {
          table: "athletes",
          id: "a1",
          reasons: ["In use: 3 attendance marks", "In use: a roster place"],
        },
      ],
    });
    expect(p.ok && p.remove.some((r) => r.id === "a1")).toBe(false);
  });

  it("never guesses: a table outside the rules is kept", () => {
    const p = planUndo(batch({ created: [{ table: "invoices", id: "i1" }] }), [], rules, now);
    expect(p).toMatchObject({ ok: true, counts: { remove: 0, keep: 1 } });
  });

  it("counts a row listed twice once", () => {
    const p = planUndo(
      batch({
        created: [
          { table: "teams", id: "t1" },
          { table: "teams", id: "t1" },
        ],
      }),
      [],
      rules,
      now,
    );
    expect(p).toMatchObject({ ok: true, counts: { remove: 1 } });
  });

  it("refuses a second undo, an old batch and a bad time", () => {
    expect(planUndo(batch({ status: "undone" }), [], rules, now)).toMatchObject({ ok: false });
    expect(planUndo(batch({ importedAt: "2026-10-01T00:00:00Z" }), [], rules, now)).toMatchObject({
      ok: false,
    });
    expect(planUndo(batch({ importedAt: "nope" }), [], rules, now)).toMatchObject({ ok: false });
    expect(planUndo(batch(), [], rules, "nope")).toMatchObject({ ok: false });
  });

  it("the age limit is a rule, not a constant", () => {
    const old = batch({ importedAt: "2026-11-01T00:00:00Z" });
    expect(planUndo(old, [], rules, now)).toMatchObject({ ok: false });
    expect(planUndo(old, [], { ...rules, maxAgeDays: 30 }, now)).toMatchObject({ ok: true });
  });

  it("refuses the whole batch when one of its rows is outside the caller's reach", () => {
    const p = planUndo(
      batch(),
      [],
      { ...rules, outsideReach: [{ table: "sessions", id: "s1" }] },
      now,
    );
    expect(p).toEqual({
      ok: false,
      reason: expect.stringContaining("outside the part of the academy you manage"),
    });
  });

  it("ignores an out-of-reach row that is not in the batch", () => {
    const p = planUndo(
      batch(),
      [],
      { ...rules, outsideReach: [{ table: "sessions", id: "other" }] },
      now,
    );
    expect(p).toMatchObject({ ok: true, counts: { remove: 5, keep: 0 } });
  });

  it("is the same twice", () => {
    expect(planUndo(batch(), [], rules, now)).toEqual(planUndo(batch(), [], rules, now));
  });
});

describe("sessionChangesSinceImport (MS-1e)", () => {
  const untouched = {
    version: 1,
    notes: null,
    sessionPlanId: null,
    lineupId: null,
    coachStaffIds: [],
    resourceIds: [],
    fixtureId: null,
    meetAt: null,
    pictureFileId: null,
    importedAt: "2026-11-19T10:00:00Z",
    updatedAt: "2026-11-19T10:00:00Z",
  };

  it("finds nothing on a session as the import wrote it", () => {
    expect(sessionChangesSinceImport(untouched)).toEqual([]);
  });

  it("names every kind of work a person did on it", () => {
    expect(
      sessionChangesSinceImport({
        ...untouched,
        notes: "Good pressing",
        sessionPlanId: "pln_1",
        lineupId: "lin_1",
        coachStaffIds: ["stf_1"],
        resourceIds: ["res_1"],
        fixtureId: "fix_1",
        meetAt: "2026-11-19T09:30:00Z",
        pictureFileId: "fil_1",
      }),
    ).toEqual([
      "notes written since the import",
      "a session plan attached",
      "a lineup attached",
      "coaches assigned",
      "resources booked",
      "linked to a match",
      "a meeting time set",
      "a picture added",
    ]);
  });

  it("treats blank notes as no notes", () => {
    expect(sessionChangesSinceImport({ ...untouched, notes: "   " })).toEqual([]);
  });

  it("catches a change it has no word for: a version bump or a later recorded change", () => {
    expect(sessionChangesSinceImport({ ...untouched, version: 2 })).toEqual([
      "changed since the import",
    ]);
    expect(sessionChangesSinceImport({ ...untouched, updatedAt: "2026-11-20T08:00:00Z" })).toEqual([
      "changed since the import",
    ]);
  });

  it("keeps a session that was not imported at all", () => {
    expect(sessionChangesSinceImport({ ...untouched, importedAt: null })).toEqual([
      "changed since the import",
    ]);
  });
});

describe("placementsChangedSinceImport (MS-1e)", () => {
  const born = "2026-11-19T10:00:00Z";

  it("counts nothing for the place the import wrote with the athlete", () => {
    expect(
      placementsChangedSinceImport(born, [
        { createdAt: "2026-11-19T10:00:01Z", updatedAt: "2026-11-19T10:00:01Z" },
      ]),
    ).toBe(0);
    expect(placementsChangedSinceImport(born, [])).toBe(0);
  });

  it("counts a place made later and a place changed later", () => {
    expect(
      placementsChangedSinceImport(born, [
        { createdAt: "2026-11-19T10:00:01Z", updatedAt: "2026-11-25T09:00:00Z" },
        { createdAt: "2026-11-24T09:00:00Z", updatedAt: "2026-11-24T09:00:00Z" },
        { createdAt: "2026-11-19T10:00:02Z", updatedAt: "2026-11-19T10:00:02Z" },
      ]),
    ).toBe(2);
  });

  it("is cautious with a time it cannot read", () => {
    expect(
      placementsChangedSinceImport(born, [
        { createdAt: "nope", updatedAt: "2026-11-19T10:00:01Z" },
      ]),
    ).toBe(1);
    expect(
      placementsChangedSinceImport("nope", [
        { createdAt: "2026-11-19T10:00:01Z", updatedAt: "2026-11-19T10:00:01Z" },
      ]),
    ).toBe(1);
  });
});
