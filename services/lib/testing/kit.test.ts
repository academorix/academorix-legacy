import { describe, expect, it } from "vitest";

import { erasureMessage } from "./erasure";
import { sortedNames } from "./migrations";
import { assertTableName, countSql } from "./tables";

describe("test kit helpers", () => {
  it("erasureMessage is the tenancy message for a test tenant, with a fixed clock", () => {
    const now = () => new Date("2026-11-17T08:00:00.000Z");
    expect(erasureMessage("ten_abc", "due", now)).toEqual({
      version: 1,
      dedupeKey: "erasure:ten_abc:test:due",
      tenantId: "ten_abc",
      kind: "due",
      source: "owner",
      eraseAfter: null,
      occurredAt: "2026-11-17T08:00:00.000Z",
    });
    expect(erasureMessage("ten_abc", "requested", now).dedupeKey).not.toBe(
      erasureMessage("ten_abc", "cancelled", now).dedupeKey,
    );
  });

  it("sortedNames orders by code point and does not touch its input", () => {
    const input = ["scan_queue", "Export", "export_expiry", "_x"];
    expect(sortedNames(input)).toEqual(["Export", "_x", "export_expiry", "scan_queue"]);
    expect(input).toEqual(["scan_queue", "Export", "export_expiry", "_x"]);
  });

  it("table names are plain; anything else is refused with the caller named", () => {
    expect(assertTableName("facility_settings", "suite")).toBe("facility_settings");
    expect(countSql("files", "suite")).toBe("SELECT count(*)::int AS n FROM files");
    for (const bad of ["Files", "files; drop table x", "a.b", "", "1files"])
      expect(() => assertTableName(bad, "suite")).toThrow(/suite: ".*" is not a plain table name/);
  });
});
