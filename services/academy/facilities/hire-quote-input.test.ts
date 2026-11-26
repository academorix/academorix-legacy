import { describe, expect, it } from "vitest";

import {
  checkFreeLines,
  checkHirer,
  hasControl,
  LINE_MINOR_MAX,
  LINE_NAME_MAX,
  QUOTE_LINES_MAX,
  UNIT_MINOR_MAX,
} from "./hire-quote-input";

const hirer = {
  hirerName: "Rashid Ali",
  hirerEmail: "rashid.ali@example.test",
  hirerOrganisation: "Gulf Corporate League",
  hirerPhone: "+971 50 123 4567",
};

describe("hasControl", () => {
  it("finds control characters, line breaks and the Unicode line separators, and nothing else", () => {
    for (const bad of ["a\nb", "a\rb", "a\tb", "a\u0000b", "a\u007fb", "a b", "a b"])
      expect(hasControl(bad), JSON.stringify(bad)).toBe(true);
    for (const ok of ["Rashid Ali", "O'Brien-Smith", "شركة الرياضة", "Café 12", " spaced "])
      expect(hasControl(ok), ok).toBe(false);
  });
});

describe("checkHirer", () => {
  it("cleans a good hirer: trimmed, an empty organisation and phone become null", () => {
    const r = checkHirer({
      ...hirer,
      hirerName: "  Rashid Ali  ",
      hirerOrganisation: "",
      hirerPhone: " ",
    });
    expect(r).toEqual({
      ok: true,
      value: {
        hirerName: "Rashid Ali",
        hirerOrganisation: null,
        hirerEmail: "rashid.ali@example.test",
        hirerPhone: null,
      },
    });
  });

  it("keeps a full hirer as it is", () => {
    const r = checkHirer(hirer);
    expect(r.ok && r.value).toMatchObject({
      hirerOrganisation: "Gulf Corporate League",
      hirerPhone: "+971 50 123 4567",
    });
  });

  it("refuses a missing, blank, too long or multi-line name", () => {
    for (const hirerName of [
      undefined,
      "",
      "   ",
      "x".repeat(121),
      "Rashid\r\nBcc: x@example.test",
      "Ra\u0000shid",
    ])
      expect(checkHirer({ ...hirer, hirerName }).ok, String(hirerName)).toBe(false);
    expect(checkHirer({ ...hirer, hirerName: "x".repeat(120) }).ok).toBe(true);
  });

  it("refuses a bad email: no at sign, no dot, spaces, too long, a control character", () => {
    for (const hirerEmail of [
      undefined,
      "",
      "not-an-email",
      "a@b",
      "a b@example.test",
      "a@@example.test",
      `${"x".repeat(250)}@e.co`,
      "a\u0007b@example.test",
    ])
      expect(checkHirer({ ...hirer, hirerEmail }).ok, String(hirerEmail)).toBe(false);
  });

  it("refuses a long or multi-line organisation, and a phone that is not digits", () => {
    expect(checkHirer({ ...hirer, hirerOrganisation: "x".repeat(121) }).ok).toBe(false);
    expect(checkHirer({ ...hirer, hirerOrganisation: "Gulf\nLeague" }).ok).toBe(false);
    for (const hirerPhone of [
      "call me maybe",
      "12",
      "+".repeat(10),
      "1".repeat(31),
      "050-123-45a7",
    ])
      expect(checkHirer({ ...hirer, hirerPhone }).ok, hirerPhone).toBe(false);
    for (const hirerPhone of ["050 123 4567", "(04) 555-0199", "+971.50.1234567"])
      expect(checkHirer({ ...hirer, hirerPhone }).ok, hirerPhone).toBe(true);
  });

  it("never repeats what was typed in its message (a hirer's details are personal data)", () => {
    for (const bad of [
      { hirerName: "SECRET\nNAME" },
      { hirerEmail: "SECRET-EMAIL" },
      { hirerPhone: "SECRET-PHONE" },
      { hirerOrganisation: "SECRET\nORG" },
    ]) {
      const r = checkHirer({ ...hirer, ...bad });
      expect(r).toMatchObject({ ok: false });
      expect(r.ok ? "" : r.message).not.toMatch(/SECRET/);
    }
  });
});

describe("checkFreeLines", () => {
  const line = { name: "Pitch board", quantity: 1, unitMinor: 1_200_000 };

  it("computes each amount from quantity x unit, rounded once on the line", () => {
    const r = checkFreeLines([
      line,
      { name: "Hours", quantity: 2.5, unitMinor: 10_001 },
      { name: "Tiny", quantity: 0.01, unitMinor: 150 },
    ]);
    expect(r.ok && r.value.map((l) => [l.key, l.amountMinor])).toEqual([
      ["line:1", 1_200_000],
      ["line:2", 25_003], // 25002.5 rounded once
      ["line:3", 2], // 1.5 rounded once
    ]);
  });

  it("rounds half up exactly: no float error moves an amount by one minor unit", () => {
    // each of these was one short with Math.round(quantity * unit): the product lands just under .5
    for (const [quantity, unitMinor, amountMinor] of [
      [0.29, 50, 15],
      [0.41, 150, 62],
      [0.57, 50, 29],
      [0.58, 25, 15],
      [0.69, 150, 104],
    ] as const) {
      const r = checkFreeLines([{ name: "Line", quantity, unitMinor }]);
      expect(r.ok && r.value[0]?.amountMinor, `${quantity} x ${unitMinor}`).toBe(amountMinor);
    }
    // and for every quantity with two decimals up to 20, against whole-number arithmetic
    for (let hundredths = 1; hundredths <= 2000; hundredths++)
      for (const unitMinor of [1, 5, 10, 25, 50, 75, 150, 250, 1050, 99_999]) {
        const r = checkFreeLines([{ name: "Line", quantity: hundredths / 100, unitMinor }]);
        expect(r.ok && r.value[0]?.amountMinor).toBe(
          Math.floor((hundredths * unitMinor + 50) / 100),
        );
      }
  });

  it("needs 1 to the limit of lines", () => {
    expect(checkFreeLines([]).ok).toBe(false);
    expect(checkFreeLines(undefined).ok).toBe(false);
    expect(checkFreeLines("lines").ok).toBe(false);
    expect(checkFreeLines(Array.from({ length: QUOTE_LINES_MAX }, () => line)).ok).toBe(true);
    expect(checkFreeLines(Array.from({ length: QUOTE_LINES_MAX + 1 }, () => line)).ok).toBe(false);
  });

  it("refuses a bad name: empty, too long, with a line break or a line separator", () => {
    for (const name of ["", "   ", "x".repeat(LINE_NAME_MAX + 1), "A\nB", "A B"])
      expect(checkFreeLines([{ ...line, name }]).ok, JSON.stringify(name)).toBe(false);
    expect(checkFreeLines([{ ...line, name: "x".repeat(LINE_NAME_MAX) }]).ok).toBe(true);
  });

  it("refuses a bad quantity: zero, negative, three decimals, huge, not a number", () => {
    for (const quantity of [
      0,
      -1,
      1.234,
      100_001,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      "2" as never,
    ])
      expect(checkFreeLines([{ ...line, quantity }]).ok, String(quantity)).toBe(false);
    expect(checkFreeLines([{ ...line, quantity: 100_000, unitMinor: 1 }]).ok).toBe(true);
    expect(checkFreeLines([{ ...line, quantity: 0.25 }]).ok).toBe(true);
  });

  it("refuses a bad unit price: negative, fractional, over the limit; free (0) is fine", () => {
    for (const unitMinor of [-1, 10.5, UNIT_MINOR_MAX + 1, 3_000_000_000, Number.NaN])
      expect(checkFreeLines([{ ...line, unitMinor }]).ok, String(unitMinor)).toBe(false);
    expect(checkFreeLines([{ ...line, unitMinor: 0 }]).ok).toBe(true);
    expect(checkFreeLines([{ ...line, unitMinor: UNIT_MINOR_MAX, quantity: 1 }]).ok).toBe(true);
  });

  it("refuses a line whose amount is over the limit, however it is made up", () => {
    expect(LINE_MINOR_MAX).toBe(UNIT_MINOR_MAX);
    expect(checkFreeLines([{ ...line, quantity: 2, unitMinor: UNIT_MINOR_MAX }]).ok).toBe(false);
    expect(checkFreeLines([{ ...line, quantity: 100_000, unitMinor: 100_000 }]).ok).toBe(false);
  });

  it("names the line that is wrong, and nothing of a person", () => {
    const r = checkFreeLines([line, { ...line, quantity: 0 }]);
    expect(!r.ok && r.message).toMatch(/line 2/);
  });
});
