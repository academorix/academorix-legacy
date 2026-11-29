import assert from "node:assert/strict";
import { test } from "node:test";

import {
  formatCellText,
  isIsoDay,
  minorToText,
  parseCellText,
  parseMoney,
  sameValue,
} from "../sheet-parse";
import type { SheetColumn } from "../sheet-types";

test("money is integer minor units from text", () => {
  assert.equal(parseMoney("12.50"), 1250);
  assert.equal(parseMoney("12,5"), 1250);
  assert.equal(parseMoney("12"), 1200);
  assert.equal(parseMoney(".5"), 50);
  assert.equal(parseMoney("-3.05"), -305);
  assert.equal(parseMoney("0.07"), 7);
  assert.equal(parseMoney("-0"), 0);
});

test("money groups thousands with a repeated or three-digit mark, and the last mark is the point", () => {
  assert.equal(parseMoney("1,250"), 125000);
  assert.equal(parseMoney("1.250"), 125000);
  assert.equal(parseMoney("1,250.50"), 125050);
  assert.equal(parseMoney("1.250,50"), 125050);
  assert.equal(parseMoney("1,250,000"), 125000000);
  assert.equal(parseMoney("1 250,5"), 125050);
});

test("money refuses what is not an amount", () => {
  for (const t of ["", "abc", "1.2.3", "12,50.5,5", "--3", "1,2345", "12.5x"])
    assert.equal(parseMoney(t), null, t);
});

test("a mark followed by two digits is the point; by three it groups thousands", () => {
  assert.equal(parseMoney("1,25"), 125);
  assert.equal(parseMoney("12.505"), 1250500);
});

test("money with other minor-unit exponents", () => {
  assert.equal(parseMoney("1.250", 3), 1250);
  assert.equal(parseMoney("1.5", 0), null);
  assert.equal(parseMoney("1,500", 0), 1500);
  assert.equal(minorToText(1250, 3), "1.250");
  assert.equal(minorToText(150, 0), "150");
});

test("minor units back to plain text", () => {
  assert.equal(minorToText(1250), "12.50");
  assert.equal(minorToText(7), "0.07");
  assert.equal(minorToText(-305), "-3.05");
  assert.equal(minorToText(0), "0.00");
});

test("an ISO day must be a real day", () => {
  assert.equal(isIsoDay("2026-02-28"), true);
  assert.equal(isIsoDay("2026-02-30"), false);
  assert.equal(isIsoDay("2028-02-29"), true);
  assert.equal(isIsoDay("29/02/2028"), false);
});

const col = (c: Partial<SheetColumn> & Pick<SheetColumn, "kind">): SheetColumn => ({
  id: "x",
  label: "X",
  ...c,
});

test("every kind reads empty text as an empty value", () => {
  for (const kind of ["text", "number", "money", "date", "picker", "switch"] as const)
    assert.deepEqual(parseCellText(col({ kind }), "  "), { ok: true, value: null });
});

test("numbers: bounds and whole numbers", () => {
  const c = col({ kind: "number", integer: true, min: 0, max: 99 });
  assert.deepEqual(parseCellText(c, "12"), { ok: true, value: 12 });
  assert.deepEqual(parseCellText(c, "1.5"), { ok: false, code: "integer" });
  assert.deepEqual(parseCellText(c, "-1"), { ok: false, code: "min" });
  assert.deepEqual(parseCellText(c, "100"), { ok: false, code: "max" });
  assert.deepEqual(parseCellText(c, "x"), { ok: false, code: "number" });
  assert.deepEqual(parseCellText(col({ kind: "number" }), "2,5"), { ok: true, value: 2.5 });
});

test("pickers take an id or a label in any case; switches take yes/no words", () => {
  const p = col({ kind: "picker", options: [{ id: "m", label: "Medium" }] });
  assert.deepEqual(parseCellText(p, "medium"), { ok: true, value: "m" });
  assert.deepEqual(parseCellText(p, "M"), { ok: true, value: "m" });
  assert.deepEqual(parseCellText(p, "large"), { ok: false, code: "option" });
  const s = col({ kind: "switch" });
  assert.deepEqual(parseCellText(s, "Yes"), { ok: true, value: true });
  assert.deepEqual(parseCellText(s, "0"), { ok: true, value: false });
  assert.deepEqual(parseCellText(s, "maybe"), { ok: false, code: "switch" });
});

test("cell text shows each kind the way it is edited", () => {
  assert.equal(formatCellText(col({ kind: "money" }), 1250), "12.50");
  assert.equal(
    formatCellText(col({ kind: "picker", options: [{ id: "m", label: "Medium" }] }), "m"),
    "Medium",
  );
  assert.equal(formatCellText(col({ kind: "switch" }), true), "true");
  assert.equal(formatCellText(col({ kind: "text" }), null), "");
});

test("a switch with the language's words shows, copies and reads them", () => {
  const ar = col({ kind: "switch", switchWords: { yes: "نعم", no: "لا" } });
  assert.equal(formatCellText(ar, true), "نعم");
  assert.equal(formatCellText(ar, false), "لا");
  assert.deepEqual(parseCellText(ar, "نعم"), { ok: true, value: true });
  assert.deepEqual(parseCellText(ar, " لا "), { ok: true, value: false });
  assert.deepEqual(parseCellText(ar, "yes"), { ok: true, value: true });
  const ru = col({ kind: "switch", switchWords: { yes: "Да", no: "Нет" } });
  assert.deepEqual(parseCellText(ru, "да"), { ok: true, value: true });
  assert.deepEqual(parseCellText(ru, "НЕТ"), { ok: true, value: false });
  assert.deepEqual(parseCellText(ru, "maybe"), { ok: false, code: "switch" });
});

test("empty and null are the same value", () => {
  assert.equal(sameValue(null, ""), true);
  assert.equal(sameValue(undefined, null), true);
  assert.equal(sameValue(0, null), false);
  assert.equal(sameValue(false, null), false);
});
