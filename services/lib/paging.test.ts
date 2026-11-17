import { encodeCursor, newPublicId } from "@academorix/db";
import { errorCodeOf } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { MAX_CURSOR_LENGTH, cursorOf, keysetOr, keysetSql, pageOf, readCursor } from "./paging";

const refusal = (fn: () => unknown) => {
  try {
    fn();
    return null;
  } catch (e) {
    return e as { code?: string; message?: string; details?: unknown };
  }
};

describe("readCursor", () => {
  it("no cursor means the first page", () => {
    expect(readCursor(undefined)).toBeNull();
    expect(readCursor(null)).toBeNull();
    expect(readCursor("")).toBeNull();
  });

  it("reads a cursor written by cursorOf, and by the db package's encodeCursor", () => {
    const id = newPublicId("campaign");
    const at = new Date("2026-11-01T10:00:00.000Z");
    expect(readCursor(cursorOf(at, id), { idKind: "campaign", timestamp: true })).toEqual({
      k: "2026-11-01T10:00:00.000Z",
      id,
    });
    expect(readCursor(encodeCursor({ k: 42, id }))).toEqual({ k: 42, id });
  });

  it("a cursor that is not ours is invalid_argument with the catalogue code and a next step", () => {
    const e = refusal(() => readCursor("not-a-cursor"));
    expect(e?.code).toBe("invalid_argument");
    expect(errorCodeOf(e?.details)).toBe("invalid_cursor");
    expect(e?.message).toContain("restart the list from the first page");
  });

  it("a cursor with the wrong id kind or a sort value that is no timestamp is refused", () => {
    const user = newPublicId("user");
    expect(
      refusal(() => readCursor(cursorOf("2026-11-01T10:00:00Z", user), { idKind: "campaign" }))
        ?.code,
    ).toBe("invalid_argument");
    expect(
      refusal(() => readCursor(cursorOf("yesterday", newPublicId("campaign")), { timestamp: true }))
        ?.code,
    ).toBe("invalid_argument");
    expect(
      refusal(() => readCursor(cursorOf(7, newPublicId("campaign")), { timestamp: true }))?.code,
    ).toBe("invalid_argument");
  });

  it("a cursor past the length limit is refused before it is decoded", () => {
    const long = encodeCursor({ k: "x".repeat(MAX_CURSOR_LENGTH), id: newPublicId("campaign") });
    expect(refusal(() => readCursor(long))?.code).toBe("invalid_argument");
  });

  it("a service's own code replaces the default", () => {
    const e = refusal(() => readCursor("%%%", { code: "invalid_input" }));
    expect(errorCodeOf(e?.details)).toBe("invalid_input");
  });
});

describe("pageOf", () => {
  const rows = [3, 2, 1].map((n) => ({
    id: newPublicId("campaign"),
    at: new Date(Date.UTC(2026, 10, n)),
  }));
  const keyOf = (r: (typeof rows)[number]) => ({ sort: r.at, id: r.id });

  it("limit + 1 rows: the page keeps `limit`, the cursor points at the last kept row", () => {
    const p = pageOf(rows, 2, keyOf);
    expect(p.items).toEqual(rows.slice(0, 2));
    expect(readCursor(p.nextCursor)).toEqual({ k: rows[1]!.at.toISOString(), id: rows[1]!.id });
  });

  it("limit rows or fewer: the last page has no cursor", () => {
    expect(pageOf(rows, 3, keyOf)).toEqual({ items: rows, nextCursor: null });
    expect(pageOf([], 3, keyOf)).toEqual({ items: [], nextCursor: null });
  });
});

describe("keysetOr", () => {
  const cursor = { k: "2026-11-01T10:00:00.000Z", id: "cmp_x" };

  it("is strictly before the cursor in (sort desc, id desc) order", () => {
    expect(keysetOr(cursor)).toEqual([
      { createdAt: { $lt: new Date("2026-11-01T10:00:00.000Z") } },
      { createdAt: new Date("2026-11-01T10:00:00.000Z"), id: { $lt: "cmp_x" } },
    ]);
  });

  it("takes other field names and can keep the sort value as it is", () => {
    expect(
      keysetOr({ k: 9, id: "a" }, { sortField: "seq", idField: "key", sortAs: "raw" }),
    ).toEqual([{ seq: { $lt: 9 } }, { seq: 9, key: { $lt: "a" } }]);
  });
});

describe("keysetSql", () => {
  it("writes the row comparison with the id as a uuid parameter", () => {
    const id = newPublicId("campaign");
    const { sql, params } = keysetSql(
      { k: "2026-11-01T10:00:00.000Z", id },
      { idKind: "campaign" },
    );
    expect(sql).toBe("(created_at, id) < (?::timestamptz, ?::uuid)");
    expect(params[0]).toBe("2026-11-01T10:00:00.000Z");
    expect(params[1]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-/);
  });

  it("refuses a column name that is not plain, and an id of the wrong kind", () => {
    const cursor = { k: "2026-11-01T10:00:00.000Z", id: newPublicId("campaign") };
    expect(() =>
      keysetSql(cursor, { idKind: "campaign", sortColumn: "created_at; drop table x" }),
    ).toThrow(/plain column name/);
    expect(() => keysetSql(cursor, { idKind: "user" })).toThrow();
  });
});
