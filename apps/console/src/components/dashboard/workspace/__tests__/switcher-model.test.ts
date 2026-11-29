import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  isPastSeason,
  readChosenSeason,
  resolveSeasonId,
  scopeLine,
  seasonRows,
  showSearch,
  writeChosenSeason,
} from "../switcher-model.ts";

const season = (id: string, o: string, s: string, e: string, status = "active") =>
  ({ id, organizationScopeId: o, name: id, status, startsOn: s, endsOn: e }) as never;

describe("switcher model", () => {
  it("shows search above seven places only", () => {
    assert.equal(showSearch(7), false);
    assert.equal(showSearch(8), true);
  });
  it("marks closed, archived and ended seasons read only", () => {
    assert.equal(isPastSeason({ status: "closed", endsOn: "2999-01-01" }), true);
    assert.equal(isPastSeason({ status: "active", endsOn: "2020-01-01" }, "2026-11-17"), true);
    assert.equal(isPastSeason({ status: "active", endsOn: "2027-06-01" }, "2026-11-17"), false);
  });
  it("lists seasons newest first, filtered to the organizations, with the current marked", () => {
    const all = [
      season("a", "o1", "2025-09-01", "2026-06-01", "closed"),
      season("b", "o1", "2026-09-01", "2027-06-01"),
      season("c", "o2", "2026-09-01", "2027-06-01"),
    ];
    const rows = seasonRows(all, "b", { organizationScopeIds: ["o1"], today: "2026-11-17" });
    assert.deepEqual(
      rows.map((r) => r.id),
      ["b", "a"],
    );
    assert.equal(rows[0]!.current, true);
    assert.equal(rows[1]!.readOnly, true);
    assert.equal(seasonRows(all, null, { today: "2026-11-17" }).length, 3);
  });
  it("joins the line and drops empty parts", () => {
    assert.equal(scopeLine("Downtown", null, "2026"), "Downtown · 2026");
    assert.equal(scopeLine(null, ""), "");
  });
  it("falls back to the active season when the chosen one is gone", () => {
    assert.equal(resolveSeasonId([{ id: "a" as never }], "x", "a"), "a");
    assert.equal(resolveSeasonId([{ id: "a" as never }], "a", null), "a");
  });
  it("reads and writes the chosen season without throwing", () => {
    const m = new Map<string, string>();
    const s = {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, v),
      removeItem: (k: string) => void m.delete(k),
    };
    writeChosenSeason(s, "a");
    assert.equal(readChosenSeason(s), "a");
    writeChosenSeason(s, null);
    assert.equal(readChosenSeason(s), null);
    assert.equal(readChosenSeason(undefined), null);
  });
});
