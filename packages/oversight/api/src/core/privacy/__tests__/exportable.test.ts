import { describe, expect, it } from "vitest";

import {
  assertExportable,
  ExportViolation,
  exportViolationOf,
  type ExportableCell,
  type ExportableTable,
} from "../index";

/*
 * What a file may hold: the pure rule (`@academorix/oversight-api/privacy`) that the fixture's export
 * jobs and `services/oversight` both run before they write a byte.
 */

const FLOOR = 6;
const table = (
  rows: ExportableCell[][],
  columns: { children?: boolean }[] = rows[0]!.map(() => ({})),
): ExportableTable => ({ blocks: [{ columns, rows }] });
const text = (t: string): ExportableCell => ({ kind: "text", text: t });
const count = (n: number): ExportableCell => ({ kind: "count", value: { kind: "value", n } });

describe("a table an export is made from", () => {
  it("passes when every count under the floor was cut and nothing names a child", () => {
    const cut: ExportableCell = { kind: "count", value: { kind: "suppressed", reason: "floor" } };
    const t = table(
      [[text("North"), count(40), cut, { kind: "rate", value: { kind: "tooFew" } }]],
      [{}, { children: true }, { children: true }, { children: true }],
    );
    expect(exportViolationOf(t, FLOOR)).toBeNull();
    expect(() => assertExportable(t, FLOOR)).not.toThrow();
    // A count exactly at the floor is shown; one under it is not.
    expect(exportViolationOf(table([[count(FLOOR)]]), FLOOR)).toBeNull();
  });

  it("refuses an unbanded small count", () => {
    const v = exportViolationOf(table([[text("North"), count(FLOOR - 1)]]), FLOOR);
    expect(v).toBeInstanceOf(ExportViolation);
    expect(v?.rule).toBe("an unbanded small count");
    // The floor is the authority's own: a higher one refuses a number the product floor lets pass.
    expect(exportViolationOf(table([[count(8)]]), 10)?.rule).toBe("an unbanded small count");
    expect(exportViolationOf(table([[count(8)]]), FLOOR)).toBeNull();
  });

  it("refuses a figure about children that is not a typed, suppressed cell", () => {
    const t = table([[{ kind: "number", n: 3 }]], [{ children: true }]);
    expect(exportViolationOf(t, FLOOR)?.rule).toBe(
      "a figure about children that is not suppressed",
    );
    // The same number in a column that is not about children is fine.
    expect(exportViolationOf(table([[{ kind: "number", n: 3 }]], [{}]), FLOOR)).toBeNull();
    // Counts, rates, banded safety counts, words and plain text may sit in such a column.
    const safe = table(
      [[count(12), { kind: "rate", value: { kind: "value", pct: 40, base: 30 } }, text("n/a")]],
      [{ children: true }, { children: true }, { children: true }],
    );
    expect(exportViolationOf(safe, FLOOR)).toBeNull();
  });

  it("refuses a reference to a child anywhere", () => {
    for (const reference of ["ATH-•••• 7731", "see ATH-2290", "XYZ-••• 12"])
      expect(exportViolationOf(table([[text(reference)]]), FLOOR)?.rule, reference).toBe(
        "a reference to a child",
      );
    expect(exportViolationOf(table([[text("Athletics club")]]), FLOOR)).toBeNull();
  });

  it("throws the violation with the rule in its words, and reads every block and row", () => {
    const t: ExportableTable = {
      blocks: [
        { columns: [{}], rows: [[text("fine")]] },
        { columns: [{}], rows: [[text("fine")], [count(1)]] },
      ],
    };
    expect(() => assertExportable(t, FLOOR)).toThrow(ExportViolation);
    expect(() => assertExportable(t, FLOOR)).toThrow(/an unbanded small count/);
    expect(exportViolationOf({ blocks: [] }, FLOOR)).toBeNull();
  });
});
