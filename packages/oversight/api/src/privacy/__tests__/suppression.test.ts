import { describe, expect, it } from "vitest";

import { privacyFor, PRODUCT_MIN_COUNT } from "../suppression";

/*
 * The suppression rules by themselves, with small numbers on purpose: the sample world's own
 * figures are large, so the contract suite alone would never see a cell being hidden.
 */

const p = privacyFor({ minCount: 6, rateBase: 20 });
const kinds = (cells: readonly { kind: string; reason?: string }[]) =>
  cells.map((c) => (c.kind === "value" ? "v" : c.reason === "floor" ? "F" : "S")).join("");

describe("privacyFor", () => {
  it("hides a count under the floor and shows one at the floor", () => {
    expect(p.count(5)).toEqual({ kind: "suppressed", reason: "floor" });
    expect(p.count(0)).toEqual({ kind: "suppressed", reason: "floor" });
    expect(p.count(6)).toEqual({ kind: "value", n: 6 });
  });

  it("never lets an authority set a floor under the product's own", () => {
    const low = privacyFor({ minCount: 2, rateBase: 20 });
    expect(low.count(PRODUCT_MIN_COUNT - 1).kind).toBe("suppressed");
    const high = privacyFor({ minCount: 10, rateBase: 20 });
    expect(high.count(9).kind).toBe("suppressed");
    expect(high.count(10)).toEqual({ kind: "value", n: 10 });
  });

  it("hides the next smallest cell of a line when exactly one is hidden", () => {
    // 4 is under the floor; 9 is the next smallest and goes with it, so 30 − 17 cannot give 4 back.
    expect(kinds(p.line([4, 9, 17]))).toBe("FSv");
    // Two cells already hidden: the total gives neither away.
    expect(kinds(p.line([4, 3, 17]))).toBe("FFv");
    expect(kinds(p.line([8, 9, 17]))).toBe("vvv");
  });

  it("leaves no row and no column of a table with exactly one hidden cell", () => {
    const out = p.table([
      [4, 9, 7],
      [14, 13, 12],
    ]);
    const hidden = (cells: readonly { kind: string }[]) =>
      cells.filter((c) => c.kind === "suppressed").length;
    for (const row of out) expect(hidden(row)).not.toBe(1);
    for (let c = 0; c < 3; c += 1) expect(hidden(out.map((r) => r[c]!))).not.toBe(1);
    expect(out[0]![0]).toEqual({ kind: "suppressed", reason: "floor" });
  });

  it("shows a rate only on a large enough base", () => {
    expect(p.rate(10, 19)).toEqual({ kind: "tooFew" });
    expect(p.rate(10, 20)).toEqual({ kind: "value", pct: 50, base: 20 });
    expect(p.rate(11169, 11420, 1)).toEqual({ kind: "value", pct: 97.8, base: 11420 });
  });

  it("holds back a rate that would give a hidden count back", () => {
    // 4 of 30 is 13%: with the base shown, the 4 could be worked out.
    expect(p.rate(4, 30)).toEqual({ kind: "tooFew" });
    // 27 of 30 leaves 3: the rest is under the floor.
    expect(p.rate(27, 30)).toEqual({ kind: "tooFew" });
    // None and all name nobody.
    expect(p.rate(0, 30).kind).toBe("value");
    expect(p.rate(30, 30).kind).toBe("value");
  });

  it("gives the share of a hidden cell as too few, whichever way it was hidden", () => {
    const [girls, boys] = p.line([4, 26]);
    expect(girls!.kind).toBe("suppressed");
    expect(boys).toEqual({ kind: "suppressed", reason: "secondary" });
    expect(p.share(girls!, 30)).toEqual({ kind: "tooFew" });
    expect(p.share(boys!, 30)).toEqual({ kind: "tooFew" });
    expect(p.share({ kind: "value", n: 15 }, 30)).toEqual({ kind: "value", pct: 50, base: 30 });
  });

  it("bands a safety count around the authority's own floor, or gives it exactly to the safeguarding role", () => {
    expect(p.banded(0, false)).toEqual({ kind: "band", band: "none", floor: 6 });
    expect(p.banded(5, false)).toEqual({ kind: "band", band: "under", floor: 6 });
    expect(p.banded(6, false)).toEqual({ kind: "band", band: "atLeast", floor: 6 });
    const ten = privacyFor({ minCount: 10, rateBase: 20 });
    expect(ten.banded(8, false)).toEqual({ kind: "band", band: "under", floor: 10 });
    expect(p.banded(3, true)).toEqual({ kind: "exact", n: 3 });
  });
});
