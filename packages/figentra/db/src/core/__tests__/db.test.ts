import { describe, expect, it } from "vitest";

import { decodeCursor, encodeCursor, pageLimit } from "../cursor";
import { defineEntityIds } from "../entity";
import { createOrmConfig } from "../orm";
import { definePublicIds, InvalidIdError } from "../ids/public-id";
import { tenantTableSql } from "../rls/rls";
import { scopePredicate } from "../rls/scope-predicate";
import { PublicIdType } from "../types";
import { uuidv7, uuidv7Time } from "../ids/uuid";

// A product's prefix table, supplied by the caller: this package names none of its own.
const PREFIXES = { athlete: "ath", tenant: "ten", scope: "scp" } as const;
const { fromPublicId, newPublicId, toPublicId, tryFromPublicId } = definePublicIds(PREFIXES);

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
    expect(tryFromPublicId("athlete", id)).toBeNull();
  });
  it("binds entity columns to the product's tenant and scope kinds", () => {
    const cols = defineEntityIds(PREFIXES, { tenant: "tenant", scope: "scope" }).scopedColumns();
    expect(Object.keys(cols)).toEqual(["tenantId", "scopeId", "scopePath"]);
    const u = uuidv7();
    const scopeId = toPublicId("scope", u);
    const type = new PublicIdType("scope", "scp");
    expect(type.convertToDatabaseValue(scopeId, {} as never)).toBe(u);
    expect(type.convertToJSValue(u, {} as never)).toBe(scopeId);
    expect(() => type.convertToDatabaseValue(newPublicId("tenant"), {} as never)).toThrow(
      InvalidIdError,
    );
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
    expect(sql).not.toContain("system_rows");
  });

  it("admits tenant_id NULL rows only under app.system_run when systemRows is set", () => {
    const sql = tenantTableSql({ table: "workflow_runs", systemRows: true });
    expect(sql).toContain("CREATE POLICY workflow_runs_system_rows");
    expect(sql).toContain("tenant_id IS NULL AND current_setting('app.system_run', true) = 'on'");
    expect(sql).toContain("FORCE ROW LEVEL SECURITY");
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

describe("orm config", () => {
  const opts = { connectionString: () => "postgres://svc:pw@db.invalid:5432/svc", entities: [] };

  it("waits as long as it takes for a pooled connection by default", () => {
    const c = createOrmConfig(opts);
    expect(c.pool?.max).toBe(10);
    expect(c.driverOptions).toBeUndefined();
  });

  it("gives a small pool an acquire timeout so its callers fail closed instead of waiting", () => {
    const c = createOrmConfig({ ...opts, poolMax: 2, acquireTimeoutMillis: 5_000 });
    expect(c.pool?.max).toBe(2);
    expect(c.driverOptions).toEqual({ connectionTimeoutMillis: 5_000 });
  });

  it("gives every instance its own transaction context name", () => {
    expect(createOrmConfig(opts).contextName).not.toBe(createOrmConfig(opts).contextName);
  });
});
