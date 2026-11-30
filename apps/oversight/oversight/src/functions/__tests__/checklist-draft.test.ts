import assert from "node:assert/strict";
import { test } from "node:test";

import { ITEM_ANSWER_TYPES, type ChecklistPackItem } from "@academorix/oversight-api";

import {
  alwaysOpen,
  amendReasonProblem,
  checkDraft,
  draftOf,
  emptyDraft,
  FAMILY_OF,
  filesOf,
  needsSave,
  hasUnreadableComma,
  parseNumber,
  stopwatchText,
  storableValue,
  valueOf,
  type Draft,
} from "../checklist-draft.function.ts";

const item = (
  o: Partial<ChecklistPackItem> & Pick<ChecklistPackItem, "type">,
): ChecklistPackItem => ({
  key: "k1",
  moduleKey: "core",
  section: "facilities",
  standardKey: "facilities.x",
  severity: "major",
  replyDays: 14,
  evidence: { when: "never", types: ["photo"], max: 3 },
  gate: false,
  pillar: "facilities",
  weight: 1,
  onFile: false,
  ...o,
});
const ctx = { today: "2026-11-17", filesOnItem: 0 };
const draft = (o: Partial<Draft>): Draft => ({ ...emptyDraft(), ...o });
const SHA = "a".repeat(64);
const photo = (n = "g.jpg") => ({
  blob: new Blob(["x"]),
  name: n,
  type: "image/jpeg",
  size: 1,
  sha256: SHA,
});

test("every answer type belongs to exactly one family, and the signature's is the academy's", () => {
  for (const type of ITEM_ANSWER_TYPES) assert.ok(FAMILY_OF[type], type);
  assert.equal(Object.keys(FAMILY_OF).length, ITEM_ANSWER_TYPES.length);
  assert.equal(FAMILY_OF.signature, "signature");
  assert.equal(FAMILY_OF.yes_no, "choice");
  assert.equal(FAMILY_OF.count, "measure");
});

test("which controls save by themselves and which stay open", () => {
  assert.equal(needsSave("yes_no", emptyDraft()), false);
  assert.equal(needsSave("choice", emptyDraft()), false);
  assert.equal(needsSave("outcome", draft({ outcome: "met" })), false);
  assert.equal(needsSave("outcome", draft({ outcome: "not_seen" })), true);
  assert.equal(needsSave("number", emptyDraft()), true);
  assert.equal(needsSave("signature", emptyDraft()), false);
  assert.equal(alwaysOpen("outcome"), true);
  assert.equal(alwaysOpen("text"), false);
});

test("a typed number is Latin digits only", () => {
  assert.equal(parseNumber("12"), 12);
  assert.equal(parseNumber(" 3,5 "), 3.5);
  assert.equal(parseNumber("-2"), -2);
  assert.equal(parseNumber(""), null);
  assert.equal(parseNumber("1e3"), null);
  assert.equal(parseNumber("٣"), null);
  assert.equal(parseNumber("12abc"), null);
});

test('a comma is a decimal mark only before one or two final digits; "1,500" is refused, never 1.5', () => {
  assert.equal(parseNumber("3,5"), 3.5);
  assert.equal(parseNumber("12,50"), 12.5);
  assert.equal(parseNumber("-0,25"), -0.25);
  // Three digits after the comma could be a thousands mark: refused, not guessed.
  assert.equal(parseNumber("1,500"), null);
  assert.equal(parseNumber("1,5000"), null);
  assert.equal(parseNumber("1,234,567"), null);
  assert.equal(parseNumber("1,"), null);
  assert.equal(parseNumber(",5"), null);
  assert.equal(parseNumber("1,5.5"), null);
  // A point keeps working, with any number of digits.
  assert.equal(parseNumber("1.500"), 1.5);
  assert.equal(parseNumber("1500"), 1500);
});

test("outcome: not seen and not applicable need a reason that names no person", () => {
  const i = item({ type: "outcome" });
  assert.equal(checkDraft(i, draft({}), ctx).ok, false);
  const met = checkDraft(i, draft({ outcome: "met" }), ctx);
  assert.ok(met.ok && met.outcome === "met" && met.finding === null);
  const noReason = checkDraft(i, draft({ outcome: "not_seen" }), ctx);
  assert.ok(
    !noReason.ok && noReason.problem.code === "reason" && noReason.problem.field === "reason",
  );
  const person = checkDraft(
    i,
    draft({ outcome: "not_applicable", reason: "ask ATH-2026-0001" }),
    ctx,
  );
  assert.ok(!person.ok && person.problem.code === "person");
  const long = checkDraft(i, draft({ outcome: "not_seen", reason: "x".repeat(301) }), ctx);
  assert.ok(!long.ok && long.problem.code === "reason_long");
  const fine = checkDraft(
    i,
    draft({ outcome: "not_seen", reason: "The pool was closed for repair." }),
    ctx,
  );
  assert.ok(fine.ok && fine.outcome === "not_seen");
});

test("a not met proposes the finding with the pack's severity and reply time", () => {
  const i = item({ type: "outcome", severity: "critical", replyDays: undefined, replyHours: 24 });
  const r = checkDraft(i, draft({ outcome: "not_met" }), ctx);
  assert.ok(r.ok);
  assert.equal(r.finding?.severity, "critical");
  assert.equal(r.finding?.replyHours, 24);
});

test("yes or no: the pack says which answer is not met", () => {
  const no = item({ type: "yes_no" });
  assert.ok(!checkDraft(no, draft({}), ctx).ok);
  const a = checkDraft(no, draft({ yes: false }), ctx);
  assert.ok(a.ok && a.outcome === "not_met");
  const b = checkDraft(no, draft({ yes: true }), ctx);
  assert.ok(b.ok && b.outcome === "met");
  const flipped = item({ type: "yes_no", notMetWhen: "yes" });
  const c = checkDraft(flipped, draft({ yes: true }), ctx);
  assert.ok(c.ok && c.outcome === "not_met");
});

test("choice and several choices: an option the pack flags is not met", () => {
  const options = [
    { id: "ok", label: { en: "Complete" } },
    { id: "bad", label: { en: "Missing" }, countsAsNotMet: true },
  ];
  const one = item({ type: "choice", options });
  assert.ok(!checkDraft(one, draft({ optionIds: ["nope"] }), ctx).ok);
  const r = checkDraft(one, draft({ optionIds: ["bad"] }), ctx);
  assert.ok(r.ok && r.outcome === "not_met");
  const many = item({ type: "multi_choice", options });
  assert.ok(!checkDraft(many, draft({}), ctx).ok);
  const m = checkDraft(many, draft({ optionIds: ["ok", "bad"] }), ctx);
  assert.ok(m.ok && m.outcome === "not_met");
  const fine = checkDraft(many, draft({ optionIds: ["ok"] }), ctx);
  assert.ok(fine.ok && fine.outcome === "met");
});

test("number: the range and the unit decide, a count is a whole number", () => {
  const n = item({ type: "number", range: { min: 1, max: 4, unit: "coaches" } });
  assert.ok(!checkDraft(n, draft({ text: "abc" }), ctx).ok);
  const inside = checkDraft(n, draft({ text: "2" }), ctx);
  assert.ok(inside.ok && inside.outcome === "met");
  assert.deepEqual(inside.ok && inside.value, { kind: "number", n: 2, unit: "coaches" });
  const outside = checkDraft(n, draft({ text: "9" }), ctx);
  assert.ok(outside.ok && outside.outcome === "not_met");
  const c = item({ type: "count", countOf: "coaches", range: { min: 1, unit: "coaches" } });
  const frac = checkDraft(c, draft({ text: "1.5" }), ctx);
  assert.ok(!frac.ok && frac.problem.code === "count");
  const zero = checkDraft(c, draft({ text: "0" }), ctx);
  assert.ok(zero.ok && zero.outcome === "not_met");
  const huge = checkDraft(c, draft({ text: "1001" }), ctx);
  assert.ok(!huge.ok);
});

test("stopwatch: a time must be recorded, over the limit is not met", () => {
  const s = item({ type: "stopwatch", maxMs: 180_000 });
  const none = checkDraft(s, draft({}), ctx);
  assert.ok(!none.ok && none.problem.code === "time");
  const fast = checkDraft(s, draft({ ms: 120_000, laps: [60_000] }), ctx);
  assert.ok(fast.ok && fast.outcome === "met");
  const slow = checkDraft(s, draft({ ms: 200_000 }), ctx);
  assert.ok(slow.ok && slow.outcome === "not_met");
  assert.equal(stopwatchText(125_400), "2:05.4");
  assert.equal(stopwatchText(0), "0:00.0");
});

test("text and note refuse a person and hold up to 2,000 characters", () => {
  const t = item({ type: "text" });
  assert.ok(!checkDraft(t, draft({ text: "  " }), ctx).ok);
  const person = checkDraft(t, draft({ text: "mail me at someone@example.org" }), ctx);
  assert.ok(!person.ok && person.problem.code === "person");
  const long = checkDraft(item({ type: "note" }), draft({ text: "x".repeat(2001) }), ctx);
  assert.ok(!long.ok && long.problem.code === "text_long");
  const fine = checkDraft(item({ type: "note" }), draft({ text: "Goal posts anchored." }), ctx);
  assert.ok(fine.ok && fine.outcome === null);
});

test("date: a day in the past is not met only when the pack says so", () => {
  const d = item({ type: "date", pastDateIsNotMet: true });
  assert.ok(!checkDraft(d, draft({ date: "" }), ctx).ok);
  const past = checkDraft(d, draft({ date: "2026-01-01" }), ctx);
  assert.ok(past.ok && past.outcome === "not_met");
  const future = checkDraft(d, draft({ date: "2027-01-01" }), ctx);
  assert.ok(future.ok && future.outcome === "met");
  const plain = checkDraft(item({ type: "date" }), draft({ date: "2026-01-01" }), ctx);
  assert.ok(plain.ok && plain.outcome === "met");
});

test("pictures: one at least, no more than the item holds, and no person in them", () => {
  const p = item({ type: "photo", evidence: { when: "always", types: ["photo"], max: 2 } });
  const none = checkDraft(p, draft({}), ctx);
  assert.ok(!none.ok && none.problem.code === "files" && none.problem.field === "files");
  const unconfirmed = checkDraft(p, draft({ files: [photo()] }), ctx);
  assert.ok(!unconfirmed.ok && unconfirmed.problem.code === "no_person");
  const many = checkDraft(
    p,
    draft({ files: [photo("a"), photo("b"), photo("c")], noPerson: true }),
    ctx,
  );
  assert.ok(!many.ok && many.problem.code === "files_max");
  const ok = checkDraft(p, draft({ files: [photo()], noPerson: true }), ctx);
  assert.ok(ok.ok && ok.outcome === "met" && ok.evidenceMissing === false);
  assert.equal(filesOf(p, draft({ files: [photo()] })).length, 1);
  assert.equal(filesOf(item({ type: "text" }), draft({ files: [photo()] })).length, 0);
});

test("a picture answer stores no files: the pictures are the outbox's photo items", () => {
  const p = item({ type: "photo" });
  const v = valueOf(p, draft({ files: [photo()] }));
  assert.ok(v && v.kind === "photo" && v.evidence.length === 1);
  const stored = storableValue(v!);
  assert.ok(stored.kind === "photo" && stored.evidence.length === 0);
});

test("video and voice are not accepted yet, a signature is the academy's", () => {
  const v = checkDraft(item({ type: "video" }), draft({ files: [photo()], noPerson: true }), ctx);
  assert.ok(!v.ok && v.problem.code === "unsupported");
  const voice = checkDraft(item({ type: "voice" }), draft({}), ctx);
  assert.ok(!voice.ok && voice.problem.code === "unsupported");
  const s = checkDraft(item({ type: "signature" }), draft({}), ctx);
  assert.ok(!s.ok && s.problem.code === "academy");
});

test("a sample is the server's draw, every file gets an outcome, the worst one counts", () => {
  const s = item({ type: "sample", sample: { source: "staff_files", size: 2 } });
  assert.ok(!checkDraft(s, draft({}), ctx).ok);
  const unchecked = checkDraft(
    s,
    draft({ sampleId: "smp1", refs: ["a", "b"], checks: { a: "met", b: null } }),
    ctx,
  );
  assert.ok(!unchecked.ok && unchecked.problem.code === "check");
  const done = checkDraft(
    s,
    draft({ sampleId: "smp1", refs: ["a", "b"], checks: { a: "met", b: "not_met" } }),
    ctx,
  );
  assert.ok(done.ok && done.outcome === "not_met");
});

test("on file: confirm is met, dispute is not met and needs a reason", () => {
  const f = item({ type: "on_file", onFile: true });
  assert.ok(!checkDraft(f, draft({}), ctx).ok);
  const yes = checkDraft(f, draft({ record: "confirmed" }), ctx);
  assert.ok(yes.ok && yes.outcome === "met");
  const noReason = checkDraft(f, draft({ record: "disputed" }), ctx);
  assert.ok(!noReason.ok && noReason.problem.field === "reason");
  const no = checkDraft(
    f,
    draft({ record: "disputed", reason: "The certificate on site is older." }),
    ctx,
  );
  assert.ok(no.ok && no.outcome === "not_met");
});

test("scan: a code is read, and the outcome on the phone is provisional until the register reads it", () => {
  const s = item({ type: "scan" });
  const bad = checkDraft(s, draft({ text: "x" }), ctx);
  assert.ok(!bad.ok && bad.problem.code === "code");
  const ok = checkDraft(s, draft({ text: "LIC-2026-0042" }), ctx);
  assert.ok(ok.ok && ok.provisional === true && ok.outcome === "not_seen");
});

test("the note on an answer is optional, refuses a person and has its own limit", () => {
  const i = item({ type: "outcome" });
  const person = checkDraft(i, draft({ outcome: "met", note: "born 12/03/2014" }), ctx);
  assert.ok(!person.ok && person.problem.field === "note");
  const fine = checkDraft(i, draft({ outcome: "met", note: "Seen at 10:15." }), ctx);
  assert.ok(fine.ok);
});

test("evidence still needed: always, and when not met, counted with the files already on the item", () => {
  const always = item({ type: "yes_no", evidence: { when: "always", types: ["photo"], max: 3 } });
  const a = checkDraft(always, draft({ yes: true }), ctx);
  assert.ok(a.ok && a.evidenceMissing);
  const withFile = checkDraft(always, draft({ yes: true }), { ...ctx, filesOnItem: 1 });
  assert.ok(withFile.ok && !withFile.evidenceMissing);
  const notMet = item({
    type: "yes_no",
    evidence: { when: "when_not_met", types: ["photo"], max: 3 },
  });
  const met = checkDraft(notMet, draft({ yes: true }), ctx);
  assert.ok(met.ok && !met.evidenceMissing);
  const not = checkDraft(notMet, draft({ yes: false }), ctx);
  assert.ok(not.ok && not.evidenceMissing);
});

test("editing starts where the answer stood", () => {
  const d = draftOf({ kind: "number", n: 3, unit: "coaches" }, "A note");
  assert.equal(d.text, "3");
  assert.equal(d.note, "A note");
  const o = draftOf({ kind: "outcome", answer: "not_seen", reason: "closed" });
  assert.equal(o.outcome, "not_seen");
  assert.equal(o.reason, "closed");
  const s = draftOf({ kind: "sample", sampleId: "s", checks: [{ ref: "a", outcome: "met" }] });
  assert.deepEqual(s.refs, ["a"]);
  assert.equal(s.checks["a"], "met");
  assert.deepEqual(draftOf(null), emptyDraft());
});

test("an amendment's reason is 10 to 500 characters and names no person", () => {
  assert.equal(amendReasonProblem("short"), "short");
  assert.equal(amendReasonProblem("x".repeat(501)), "long");
  assert.equal(amendReasonProblem("I recorded the wrong exit as blocked."), null);
  assert.equal(amendReasonProblem("Corrected after call from someone@example.org"), "person");
});

test("a refused comma is told how to write the number; other bad numbers keep the plain words", () => {
  for (const typed of ["1,500", "1,234,567", "1,5000", " 2,500 "])
    assert.equal(hasUnreadableComma(typed), true, typed);
  // A readable number, no comma, and text that is no number at all are not about a comma.
  for (const typed of ["3,5", "1500", "1.5", "", "abc", "1,5abc", "٣,٥"])
    assert.equal(hasUnreadableComma(typed), false, typed);
});

test("number: 1,500 is refused with the comma words, abc keeps the plain ones, 1,5 is read as 1.5", () => {
  const n = item({ type: "number", range: { min: 1, max: 4, unit: "coaches" } });
  const comma = checkDraft(n, draft({ text: "1,500" }), ctx);
  assert.ok(!comma.ok && comma.problem.code === "number_comma");
  const plain = checkDraft(n, draft({ text: "abc" }), ctx);
  assert.ok(!plain.ok && plain.problem.code === "number");
  const decimal = checkDraft(n, draft({ text: "1,5" }), ctx);
  assert.ok(decimal.ok && decimal.value.kind === "number" && decimal.value.n === 1.5);
});
