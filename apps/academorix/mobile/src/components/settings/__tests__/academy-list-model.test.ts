import { describe, expect, it } from "vitest";

import { academyRows } from "../academy-list-model";

const m = (id: string, name: string) => ({
  tenant: { id, name, slug: id, logoUrl: null, brandColor: null },
});

describe("academyRows (F16)", () => {
  it("keeps the server's order and marks exactly the active academy", () => {
    const rows = academyRows(
      [m("ten_b", "Beta"), m("ten_a", "Alpha"), m("ten_c", "Gamma")],
      "ten_a",
    );
    expect(rows.map((r) => r.id)).toEqual(["ten_b", "ten_a", "ten_c"]);
    expect(rows.filter((r) => r.current).map((r) => r.id)).toEqual(["ten_a"]);
  });

  it("uses the journeys' test ids", () => {
    const rows = academyRows([m("ten_a", "Alpha"), m("ten_b", "Beta")], "ten_a");
    expect(rows.map((r) => r.testID)).toEqual(["tenantList.current", "tenantList.ten_b"]);
  });

  it("a list of one still has its one row, marked current", () => {
    const rows = academyRows([m("ten_a", "Alpha")], "ten_a");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ name: "Alpha", current: true });
  });

  it("is empty with no memberships or no active academy; a stale active id marks nothing", () => {
    expect(academyRows([], "ten_a")).toEqual([]);
    expect(academyRows([m("ten_a", "Alpha")], null)).toEqual([]);
    expect(academyRows([m("ten_a", "Alpha")], undefined)).toEqual([]);
    expect(academyRows([m("ten_a", "Alpha")], "ten_zzz").some((r) => r.current)).toBe(false);
  });
});
