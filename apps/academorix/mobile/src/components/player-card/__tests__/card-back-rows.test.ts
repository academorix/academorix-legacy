import type { PlayerCardView } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { backRows } from "../card-back-rows";

const stat = (key: string, value: number | null, delta: number | null, total?: number) => ({
  key,
  abbr: key.toUpperCase(),
  label: key,
  value,
  display: value === null ? "—" : String(value),
  delta,
  ...(total === undefined ? {} : { total }),
});

describe("backRows", () => {
  it("lists rating stats with a bar and a signed change", () => {
    const card = {
      layout: "rating",
      stats: [stat("pac", 80, 2), stat("sho", null, null), stat("pas", 60, -3)],
    } as unknown as PlayerCardView;
    const rows = backRows(card);
    expect(rows.map((r) => r.key)).toEqual(["pac", "sho", "pas"]);
    expect(rows[0]).toMatchObject({ change: "+2", percent: 81 });
    expect(rows[1]).toMatchObject({ change: null, percent: 0 });
    expect(rows[2]).toMatchObject({ change: "-3" });
  });

  it("scales level apparatus by the skills needed", () => {
    const card = {
      layout: "level",
      apparatus: [stat("floor", 3, 0, 6)],
    } as unknown as PlayerCardView;
    expect(backRows(card)[0]).toMatchObject({ percent: 50, change: null });
  });

  it("gives swim times a note instead of a bar", () => {
    const card = {
      layout: "lane",
      events: [
        { ...stat("free50", 31.4, null), deltaDisplay: "-1.18", isNewPb: true },
        { ...stat("back50", null, null), deltaDisplay: null, isNewPb: false },
      ],
    } as unknown as PlayerCardView;
    const rows = backRows(card);
    expect(rows[0]).toMatchObject({ percent: null, change: "-1.18", best: true });
    expect(rows[1]).toMatchObject({ change: null, best: false });
  });

  it("marks improved personal bests", () => {
    const card = {
      layout: "pbBoard",
      events: [{ ...stat("long", 5, null), improved: true }],
    } as unknown as PlayerCardView;
    expect(backRows(card)[0]).toMatchObject({ best: true, percent: null });
  });
});
