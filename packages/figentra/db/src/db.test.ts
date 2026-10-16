import { describe, expect, it } from "vitest";

import { decodeCursor, encodeCursor, pageLimit } from "./cursor";
import { fromPublicId, InvalidIdError, newPublicId, toPublicId } from "./public-id";
import { erasableAppendOnlySql, tenantTableSql } from "./rls";
import { scopePredicate } from "./scope-predicate";
import { uuidv7, uuidv7Time } from "./uuid";

describe("uuidv7", () => {
  it("is version 7, variant 10, time-ordered", () => {
    const a = uuidv7(1_700_000_000_000);
    const b = uuidv7(1_700_000_000_000);
    const c = uuidv7(1_700_000_000_001);
    expect(a[14]).toBe("7");
    expect(["8", "9", "a", "b"]).toContain(a[19]);
    expect(a < b && b < c).toBe(true);
    expect(uuidv7Time(c)).toBe(1_700_000_000_001);
  });
});

describe("public ids", () => {
  it("round-trips a uuid through a prefixed id", () => {
    const u = uuidv7();
    const id = toPublicId("athlete", u);
    expect(id).toMatch(/^ath_[0-9a-z]{26}$/);
    expect(fromPublicId("athlete", id)).toBe(u);
  });
  it("rejects a mismatched prefix or a bad body", () => {
    const id = newPublicId("tenant");
    expect(() => fromPublicId("athlete", id)).toThrow(InvalidIdError);
    expect(() => fromPublicId("tenant", "ten_nope")).toThrow(InvalidIdError);
    expect(() => fromPublicId("tenant", "ten_zzzzzzzzzzzzzzzzzzzzzzzzzz")).toThrow(InvalidIdError);
  });
});

describe("scopePredicate", () => {
  it("OR-expands granted paths with numbered ltree casts", () => {
    expect(scopePredicate(["a.b", "c"])).toEqual({
      sql: "(scope_path <@ $1::ltree OR scope_path <@ $2::ltree)",
      params: ["a.b", "c"],
    });
  });
  it("is false for no grants and drops covered paths", () => {
    expect(scopePredicate([])).toEqual({ sql: "false", params: [] });
    expect(scopePredicate(["a", "a.b", "a"]).params).toEqual(["a"]);
  });
  it("supports knex placeholders, offsets and qualified columns", () => {
    expect(scopePredicate(["a"], { column: "e0.scope_path", placeholders: "knex" }).sql).toBe(
      "(e0.scope_path <@ ?::ltree)",
    );
    expect(scopePredicate(["a"], { startIndex: 3 }).sql).toBe("(scope_path <@ $3::ltree)");
  });
  it("rejects anything that is not an ltree path", () => {
    expect(() => scopePredicate(["a'; drop table x; --"])).toThrow();
    expect(() => scopePredicate(["a"], { column: "x; drop" })).toThrow();
  });
});

describe("RLS template", () => {
  it("enables and forces RLS with a tenant policy and GiST indexes", () => {
    const sql = tenantTableSql({ table: "grants", ltreeColumns: ["scope_path"] });
    expect(sql).toContain("ENABLE ROW LEVEL SECURITY");
    expect(sql).toContain("FORCE ROW LEVEL SECURITY");
    expect(sql).toContain("current_setting('app.tenant_id', true)");
    expect(sql).toContain("USING GIST (scope_path)");
  });
});

describe("cursors", () => {
  it("round-trips and clamps limits", () => {
    expect(decodeCursor(encodeCursor({ k: 5, id: "x" }))).toEqual({ k: 5, id: "x" });
    expect(() => decodeCursor("garbage")).toThrow();
    expect(pageLimit(1000)).toBe(100);
    expect(pageLimit(0)).toBe(1);
    expect(pageLimit(undefined)).toBe(50);
  });
});

describe("erasable append-only template (tenant erasure)", () => {
  it("allows only a DELETE of the erased tenant's rows by default", () => {
    const sql = erasableAppendOnlySql("consents");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION consents_append_only()");
    expect(sql).toContain("current_setting('app.erasing_tenant', true)");
    expect(sql).toContain("IF TG_OP = 'DELETE' THEN");
    expect(sql).not.toContain("TG_OP = 'UPDATE'");
    expect(sql).toContain("RAISE EXCEPTION 'consents is append-only'");
  });

  it("adds a delete condition and anonymisable columns when asked", () => {
    const sql = erasableAppendOnlySql("ledger_entries", {
      deleteWhen: "OLD.amount_minor > 0",
      anonymisable: ["account"],
    });
    expect(sql).toContain("AND (OLD.amount_minor > 0)");
    expect(sql).toContain("ELSIF TG_OP = 'UPDATE' THEN");
    expect(sql).toContain("(to_jsonb(NEW) - ARRAY['account']::text[]) = (to_jsonb(OLD) - ARRAY['account']::text[])");
  });

  it("refuses a bad identifier", () => {
    expect(() => erasableAppendOnlySql("x; drop table y")).toThrow();
    expect(() => erasableAppendOnlySql("t", { anonymisable: ["a b"] })).toThrow();
  });
});
