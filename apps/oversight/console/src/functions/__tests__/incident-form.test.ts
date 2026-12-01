import assert from "node:assert/strict";
import { test } from "node:test";

import {
  atOf,
  clockOfDate,
  emptyIncident,
  GROUP_KEYS,
  incidentFields,
  incidentProblems,
  isGroupKey,
  isWorry,
  toggled,
  withInvolved,
  withKind,
  INVOLVED_ROLES,
  type IncidentDraft,
} from "../incident-form.function.ts";

// The device's own time: 14:30 on a day of the visit.
const NOW = new Date(2026, 10, 17, 14, 30, 0, 0);
// The shared person check, stood in for here: it holds a person when the text has a name.
const person = (text: string) => /ahmed|sara/i.test(text);

const complete = (over: Partial<IncidentDraft> = {}): IncidentDraft => ({
  ...emptyIncident(NOW),
  kind: "injury",
  actions: ["first_aid_given"],
  involved: ["athlete"],
  ageBand: "8_11",
  groupKey: "u10",
  at: "09:15",
  where: "pitch",
  note: "A fall on the wet grass.",
  ...over,
});

test("a new report starts at the device's clock and asks for a kind first", () => {
  const draft = emptyIncident(NOW);
  assert.equal(draft.at, "14:30");
  assert.equal(draft.kind, null);
  assert.deepEqual([...incidentProblems(draft, person, NOW)], ["kind"]);
  assert.equal(clockOfDate(new Date(2026, 10, 17, 7, 5)), "07:05");
});

test("only a worry about a child's safety is the worry kind", () => {
  assert.equal(isWorry("child_safety_worry"), true);
  assert.equal(isWorry("injury"), false);
  assert.equal(isWorry(null), false);
});

test("choosing the worry kind clears every detail it does not take, so nothing hidden is sent", () => {
  const worry = withKind(complete(), "child_safety_worry");
  assert.deepEqual(worry.actions, []);
  assert.deepEqual(worry.involved, []);
  assert.equal(worry.ageBand, null);
  assert.equal(worry.groupKey, null);
  assert.equal(worry.where, null);
  assert.equal(worry.note, "");
  // Another kind keeps what was written, and forgets an answer about the statutory report.
  const other = withKind({ ...complete(), statutory: true }, "fight");
  assert.equal(other.kind, "fight");
  assert.equal(other.where, "pitch");
  assert.equal(other.statutory, null);
});

test("the people involved stay in the list's order, and taking off the athlete takes the age band with it", () => {
  let draft = complete({ involved: [], ageBand: null });
  draft = withInvolved(draft, "parent");
  draft = withInvolved(draft, "athlete");
  draft = { ...draft, ageBand: "12_15" };
  assert.deepEqual(draft.involved, ["athlete", "parent"]);
  assert.equal(draft.ageBand, "12_15");
  draft = withInvolved(draft, "athlete");
  assert.deepEqual(draft.involved, ["parent"]);
  assert.equal(draft.ageBand, null);
  assert.deepEqual(toggled(["b"], "a", ["a", "b", "c"]), ["a", "b"]);
  assert.deepEqual(toggled(["a", "b"], "a", ["a", "b", "c"]), ["b"]);
});

test("a complete report has no problem", () => {
  assert.deepEqual([...incidentProblems(complete(), person, NOW)], []);
});

test("what is missing from a report is named, once each", () => {
  const found = incidentProblems(
    complete({ actions: [], involved: [], ageBand: null, where: null }),
    person,
    NOW,
  );
  assert.deepEqual([...found].sort(), ["actions", "involved", "where"]);
});

test("a time that has not happened yet, or is not a time, is refused", () => {
  assert.deepEqual([...incidentProblems(complete({ at: "23:59" }), person, NOW)], ["at"]);
  assert.deepEqual([...incidentProblems(complete({ at: "25:00" }), person, NOW)], ["at"]);
  assert.deepEqual([...incidentProblems(complete({ at: "" }), person, NOW)], ["at"]);
  assert.deepEqual([...incidentProblems(complete({ at: "14:30" }), person, NOW)], []);
});

test("a note that names a person, or is too long, is refused", () => {
  assert.deepEqual(
    [...incidentProblems(complete({ note: "Call Ahmed's father." }), person, NOW)],
    ["note_person"],
  );
  assert.deepEqual(
    [...incidentProblems(complete({ note: "x".repeat(301) }), person, NOW)],
    ["note_long"],
  );
  assert.deepEqual([...incidentProblems(complete({ note: "x".repeat(300) }), person, NOW)], []);
});

test("a worry needs only the answer about the statutory report", () => {
  const worry = withKind(emptyIncident(NOW), "child_safety_worry");
  assert.deepEqual([...incidentProblems(worry, person, NOW)], ["statutory"]);
  assert.deepEqual([...incidentProblems({ ...worry, statutory: false }, person, NOW)], []);
  assert.deepEqual([...incidentProblems({ ...worry, statutory: true }, person, NOW)], []);
});

test("a worry sends the kind, the time and the fact, and nothing else", () => {
  const fields = incidentFields(
    { ...withKind(complete(), "child_safety_worry"), statutory: true },
    NOW,
  );
  assert.deepEqual(Object.keys(fields).sort(), ["at", "kind", "statutoryReportMade"]);
  assert.equal(fields.statutoryReportMade, true);
  const notYet = incidentFields(
    { ...withKind(complete(), "child_safety_worry"), statutory: false },
    NOW,
  );
  assert.equal(notYet.statutoryReportMade, false);
});

test("a report sends the age band only with an athlete, a group only when published, and the trimmed note", () => {
  const full = incidentFields(complete({ note: "  A fall.  " }), NOW);
  assert.equal(full.kind, "injury");
  assert.deepEqual(full.actionTaken, ["first_aid_given"]);
  assert.deepEqual(full.involved, ["athlete"]);
  assert.equal(full.ageBand, "8_11");
  assert.equal(full.groupKey, "u10");
  assert.equal(full.where, "pitch");
  assert.equal(full.note, "A fall.");
  // The time is the device's, 09:15 today.
  const at = new Date(full.at);
  assert.equal(at.getHours(), 9);
  assert.equal(at.getMinutes(), 15);

  const coach = incidentFields(complete({ involved: ["coach"], ageBand: "8_11" }), NOW);
  assert.equal("ageBand" in coach, false);
  const noGroup = incidentFields(complete({ groupKey: "ahmed" }), NOW);
  assert.equal("groupKey" in noGroup, false);
  const noNote = incidentFields(complete({ note: "   " }), NOW);
  assert.equal("note" in noNote, false);
});

test("a group key is a published one, never free text", () => {
  for (const key of ["u10", "u6", "mixed", "adult"]) assert.equal(isGroupKey(key), true, key);
  for (const key of ["ahmed", "sara2012", "u100", "u", "U10", "u10x", ""])
    assert.equal(isGroupKey(key), false, key);
  assert.deepEqual(GROUP_KEYS.slice(-2), ["mixed", "adult"]);
  assert.equal(GROUP_KEYS.length, 15);
  assert.ok(GROUP_KEYS.every(isGroupKey));
  assert.equal(INVOLVED_ROLES.includes("athlete"), true);
});

test("a clock time is read on the day of the device, or not at all", () => {
  const at = atOf("09:15", NOW)!;
  assert.equal(at.getFullYear(), 2026);
  assert.equal(at.getHours(), 9);
  assert.equal(at.getMinutes(), 15);
  assert.equal(atOf("9:15", NOW), null);
  assert.equal(atOf("24:00", NOW), null);
  assert.equal(atOf("12:60", NOW), null);
});
