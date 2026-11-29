import { describe, expect, it } from "vitest";

import {
  CLAIMED_MARKS,
  DEFAULT_TRADEMARKS,
  markSymbol,
  parseTrademarks,
  resolveTrademarks,
  validateTrademarks,
  withSymbol,
  type TrademarkRecord,
  type Trademarks,
} from "../trademarks";

const TODAY = "2026-11-24";
const rec = (over: Partial<TrademarkRecord> = {}): TrademarkRecord => ({
  mark: "ACADEMORIX",
  type: "word",
  country: "AE",
  class: 42,
  applicationNumber: "A-1",
  certificateNumber: null,
  certificateDate: null,
  ...over,
});
const registered = (over: Partial<TrademarkRecord> = {}) =>
  rec({ certificateNumber: "C-9", certificateDate: "2026-11-01", ...over });
const t = (...records: TrademarkRecord[]): Trademarks => ({ records });

describe("trade mark symbol (ACA-2114)", () => {
  it("shows ™ for every claimed mark until a certificate exists, and nothing for any other", () => {
    for (const c of CLAIMED_MARKS) expect(markSymbol(DEFAULT_TRADEMARKS, c, TODAY)).toBe("™");
    expect(markSymbol(DEFAULT_TRADEMARKS, { mark: "TAMO", type: "word" }, TODAY)).toBe("");
    expect(withSymbol(DEFAULT_TRADEMARKS, { mark: "ACADEMORIX", type: "word" }, TODAY)).toBe(
      "ACADEMORIX™",
    );
  });

  it("a filed application is not registered: no certificate date keeps ™", () => {
    expect(markSymbol(t(rec()), { mark: "ACADEMORIX", type: "word" }, TODAY)).toBe("™");
  });

  it("® only with a certificate date AND number, for that mark, type and country", () => {
    const q = { mark: "ACADEMORIX", type: "word" } as const;
    expect(markSymbol(t(registered()), q, TODAY)).toBe("®");
    // the logo is a separate mark: the word being registered does not register it
    expect(markSymbol(t(registered()), { ...q, type: "logo" }, TODAY)).toBe("™");
    // a UAE certificate covers the UAE only
    expect(markSymbol(t(registered()), { ...q, country: "SA" }, TODAY)).toBe("™");
    expect(markSymbol(t(registered()), { ...q, country: "ae" }, TODAY)).toBe("®");
    // a date with no certificate number never flips (the parser refuses it too)
    expect(markSymbol(t(registered({ certificateNumber: null })), q, TODAY)).toBe("™");
    // a certificate dated in the future is not issued yet
    expect(markSymbol(t(registered({ certificateDate: "2026-12-01" })), q, TODAY)).toBe("™");
  });

  it("mixed states are normal: word ®, logo ™", () => {
    const tm = t(registered(), rec({ type: "logo", class: 42 }));
    expect(markSymbol(tm, { mark: "ACADEMORIX", type: "word" }, TODAY)).toBe("®");
    expect(markSymbol(tm, { mark: "ACADEMORIX", type: "logo" }, TODAY)).toBe("™");
  });

  it("® only where the classes the screen offers are all covered", () => {
    const tm = t(registered({ class: 42 }));
    const q = { mark: "ACADEMORIX", type: "word" } as const;
    expect(markSymbol(tm, { ...q, classes: [42] }, TODAY)).toBe("®");
    expect(markSymbol(tm, { ...q, classes: [42, 9] }, TODAY)).toBe("™");
    expect(
      markSymbol(
        t(registered({ class: 42 }), registered({ class: 9 })),
        { ...q, classes: [42, 9] },
        TODAY,
      ),
    ).toBe("®");
  });

  it("a filed mark that is not in the seed is claimed by its own record", () => {
    expect(markSymbol(t(rec({ mark: "TAMO" })), { mark: "TAMO", type: "word" }, TODAY)).toBe("™");
  });
});

describe("trade mark records are checked", () => {
  const bad = (mutate: (r: Record<string, unknown>) => void) => {
    const r: Record<string, unknown> = { ...registered() };
    mutate(r);
    return parseTrademarks({ records: [r] }, TODAY);
  };
  it("accepts the default and a valid filing, and keeps what it accepts", () => {
    expect(parseTrademarks(DEFAULT_TRADEMARKS, TODAY)).toEqual({
      ok: true,
      value: DEFAULT_TRADEMARKS,
    });
    expect(parseTrademarks({ records: [registered()] }, TODAY)).toEqual({
      ok: true,
      value: t(registered()),
    });
    expect(validateTrademarks(DEFAULT_TRADEMARKS, TODAY)).toBeNull();
  });
  it("refuses a wrong record and names the row and the field", () => {
    const err = (p: ReturnType<typeof bad>) => (p.ok ? "" : p.error);
    expect(err(parseTrademarks(null, TODAY))).toMatch(/records/);
    expect(err(bad((r) => (r.mark = "")))).toMatch(/record 1.*mark/);
    expect(err(bad((r) => (r.type = "brand")))).toMatch(/type/);
    expect(err(bad((r) => (r.country = "ae")))).toMatch(/country/);
    expect(err(bad((r) => (r.class = 46)))).toMatch(/class/);
    expect(err(bad((r) => (r.class = 4.5)))).toMatch(/class/);
    expect(err(bad((r) => (r.certificateDate = "2026-02-30")))).toMatch(/real date/);
    expect(err(bad((r) => (r.certificateDate = "2027-01-01")))).toMatch(/future/);
    expect(err(bad((r) => (r.certificateNumber = null)))).toMatch(/certificate number/);
  });
  it("refuses the same mark, type, country and class twice, and too many rows", () => {
    expect(parseTrademarks({ records: [rec(), rec()] }, TODAY).ok).toBe(false);
    expect(parseTrademarks({ records: [rec(), rec({ class: 9 })] }, TODAY).ok).toBe(true);
    expect(
      parseTrademarks(
        {
          records: Array.from({ length: 201 }, (_, i) =>
            rec({ class: (i % 45) + 1, country: "AE", mark: `M${i}` }),
          ),
        },
        TODAY,
      ).ok,
    ).toBe(false);
  });
  it("treats an empty date as ™ and trims text", () => {
    const p = parseTrademarks(
      { records: [{ ...rec(), certificateDate: "", applicationNumber: "  A-7 " }] },
      TODAY,
    );
    expect(p.ok && p.value.records[0]).toMatchObject({
      certificateDate: null,
      applicationNumber: "A-7",
    });
  });
  it("resolve never throws: a bad value reads as no filings (every claimed mark ™)", () => {
    expect(resolveTrademarks(undefined, TODAY)).toBe(DEFAULT_TRADEMARKS);
    expect(resolveTrademarks({ records: [{ mark: "" }] }, TODAY)).toBe(DEFAULT_TRADEMARKS);
  });
});
