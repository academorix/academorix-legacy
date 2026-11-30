import type { BandedCount, Count, Rate } from "../../contracts/common";

/*
 * The suppression rules, applied "server side" by the fixture adapter exactly where the real
 * figures job applies them (study 02, §3): a floor for any count of children, secondary
 * suppression so a total cannot give a hidden cell away, rates only on a large enough base, and
 * banded safety counts per academy for anyone outside the safeguarding role. The floor and the
 * base come from the authority's profile; the product's own floor of 6 is the least an authority
 * may set.
 */

export const PRODUCT_MIN_COUNT = 6;

export interface PrivacyRules {
  minCount: number;
  rateBase: number;
}

export interface Privacy {
  count(n: number): Count;
  /**
   * `part` of `base` as a percentage. `tooFew` under the rate base, and whenever the rate would
   * give a hidden count back (the part, or the rest of the base, is under the floor). Whole
   * numbers unless `decimals` asks for more (a rate near 100% needs one to say anything).
   */
  rate(part: number, base: number, decimals?: number): Rate;
  /** The share a cell is of a total: `tooFew` when the cell itself was hidden. */
  share(cell: Count, total: number): Rate;
  banded(n: number, exact: boolean): BandedCount;
  /** One row of counts that add up to a published total. */
  line(values: readonly number[]): Count[];
  /** A table of counts whose row and column totals are shown. */
  table(rows: readonly (readonly number[])[]): Count[][];
}

export function privacyFor(rules: PrivacyRules): Privacy {
  const floor = Math.max(PRODUCT_MIN_COUNT, rules.minCount);
  const count = (n: number): Count =>
    n < floor ? { kind: "suppressed", reason: "floor" } : { kind: "value", n };

  /** When exactly one cell of a line is hidden, hide the next smallest too. */
  const line = (values: readonly number[]): Count[] => {
    const out = values.map(count);
    if (out.filter((c) => c.kind === "suppressed").length === 1) {
      let pick = -1;
      values.forEach((v, i) => {
        if (out[i]!.kind === "value" && (pick < 0 || v < values[pick]!)) pick = i;
      });
      if (pick >= 0) out[pick] = { kind: "suppressed", reason: "secondary" };
    }
    return out;
  };

  const table = (rows: readonly (readonly number[])[]): Count[][] => {
    const out = rows.map((r) => r.map(count));
    const hidden = (cells: readonly Count[]) => cells.filter((c) => c.kind === "suppressed").length;
    const hideSmallest = (cells: readonly (readonly [number, number])[]) => {
      let pick: readonly [number, number] | null = null;
      for (const cell of cells) {
        const [r, c] = cell;
        if (out[r]![c]!.kind !== "value") continue;
        if (!pick || rows[r]![c]! < rows[pick[0]]![pick[1]]!) pick = cell;
      }
      if (pick) out[pick[0]]![pick[1]] = { kind: "suppressed", reason: "secondary" };
      return pick !== null;
    };
    // Until no row and no column has exactly one hidden cell.
    for (let changed = true; changed;) {
      changed = false;
      out.forEach((row, r) => {
        if (hidden(row) === 1)
          changed = hideSmallest(row.map((_, c) => [r, c] as const)) || changed;
      });
      for (let c = 0; c < (out[0]?.length ?? 0); c += 1) {
        if (hidden(out.map((row) => row[c]!)) === 1)
          changed = hideSmallest(out.map((_, r) => [r, c] as const)) || changed;
      }
    }
    return out;
  };

  const rate = (part: number, base: number, decimals = 0): Rate => {
    const rest = base - part;
    // A part of 0 (or a rest of 0) names nobody; anything else under the floor would.
    const reveals = (n: number) => n > 0 && n < floor;
    if (base < rules.rateBase || reveals(part) || reveals(rest)) return { kind: "tooFew" };
    return {
      kind: "value",
      pct: Math.round((part / base) * 100 * 10 ** decimals) / 10 ** decimals,
      base,
    };
  };

  return {
    count,
    rate,
    share: (cell, total) => (cell.kind === "value" ? rate(cell.n, total) : { kind: "tooFew" }),
    banded: (n, exact) =>
      exact
        ? { kind: "exact", n }
        : { kind: "band", band: n === 0 ? "none" : n < floor ? "under" : "atLeast", floor },
    line,
    table,
  };
}
