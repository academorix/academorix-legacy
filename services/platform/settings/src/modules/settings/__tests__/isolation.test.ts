import { serviceSources } from "#lib/source-tree";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { fromPublicId, withGlobal, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { settings } from "~encore/clients";

import { idem } from "#lib/testing";
import { tenancyDb } from "../services/db.service";
import { db } from "../../../infra/database";
import { getOrm } from "../../../database/orm";
import { installTestDefinitions, provisionAcademy } from "../../../__tests__/test-fixtures";

/*
 * Tenant isolation, both layers (spec 049 Property 9): academy B never reads, resets or
 * overwrites academy A's values, history or secrets; and a query outside withTenant sees
 * nothing (RLS fail-closed).
 */

type Academy = Awaited<ReturnType<typeof provisionAcademy>>;
let A: Academy;
let B: Academy;

beforeAll(async () => {
  installTestDefinitions();
  A = await provisionAcademy("ia");
  B = await provisionAcademy("ib");
  await settings.putValue(
    { idempotencyKey: idem(), scope: "tenant", key: "security.password.minLength", value: 15 },
    { authData: A.owner },
  );
  await settings.putValue(
    {
      idempotencyKey: idem(),
      scope: "tenant",
      key: "zztest.provider.credentials",
      value: "isolation-secret-value",
    },
    { authData: A.owner },
  );
});

describe("settings isolation", () => {
  it("list: B's effective set holds none of A's values", async () => {
    const b = await settings.effective({ scope: "tenant" }, { authData: B.owner });
    expect(b.entries.find((e) => e.key === "security.password.minLength")).toMatchObject({
      value: 8,
      source: "default",
    });
    expect(b.entries.find((e) => e.key === "zztest.provider.credentials")!.secret).toEqual({
      set: false,
      setAt: null,
      setBy: null,
    });
  });

  it("get: B reading A's history or A's node gets nothing / not_found", async () => {
    const h = await settings.history(
      { key: "security.password.minLength", scope: "tenant" },
      { authData: B.owner },
    );
    expect(h.items).toEqual([]);
    await expect(
      settings.effective({ scope: `node:${A.branch.id}` }, { authData: B.owner }),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("update / delete: B's writes and resets only touch B", async () => {
    await settings.putValue(
      { idempotencyKey: idem(), scope: "tenant", key: "security.password.minLength", value: 9 },
      { authData: B.owner },
    );
    await settings.resetValue(
      { idempotencyKey: idem(), scope: "tenant", key: "zztest.provider.credentials" },
      { authData: B.owner },
    );
    const a = await settings.effective({ scope: "tenant" }, { authData: A.owner });
    expect(a.entries.find((e) => e.key === "security.password.minLength")!.value).toBe(15);
    expect(a.entries.find((e) => e.key === "zztest.provider.credentials")!.secret!.set).toBe(true);
  });

  it("RLS fail-closed: without withTenant the tenant tables answer zero rows", async () => {
    const orm = await getOrm();
    for (const table of ["scope_values", "value_history", "secret_values", "tenant_data_keys"]) {
      const rows = await withGlobal(orm, (em) => em.execute(`SELECT * FROM ${table}`));
      expect({ table, rows: rows.length }).toEqual({ table, rows: 0 });
    }
    const own = await withTenant(orm, { tenantID: A.tenantId }, (em) =>
      em.execute(`SELECT key FROM scope_values`),
    );
    expect(own.length).toBeGreaterThan(0);
  });
});

/*
 * The application layer on its own. Encore's build cluster connects as a superuser, where RLS
 * is skipped unless the session is confined to a non-bypassing role; this proves isolation
 * does not rest on RLS alone. For the duration of the test RLS is DISABLED on settings' tenant
 * tables and on tenancy's `scopes` (as the owning role, through Encore's own pools), so only
 * the explicit `tenant_id` predicates and the code-level not_found decisions stand between A
 * and B. Test files run one at a time (`fileParallelism: false`); RLS is restored in `finally`.
 *
 * Disabling RLS needs the table owner or a superuser. Encore's build cluster connects as a
 * superuser (the very environment the leak appeared in), so the test runs there; local
 * `encore test` connects as a non-owner service role, so it is skipped locally — the source
 * guard below always runs.
 */
describe("settings isolation, application layer alone (RLS disabled)", () => {
  const SETTINGS_TABLES = ["scope_values", "value_history", "secret_values", "tenant_data_keys"];

  const notOwner = (e: unknown) => /must be owner|42501/.test(String((e as Error)?.message ?? e));

  /** false when this connection may not disable RLS (nothing was changed). */
  async function withoutRls(fn: () => Promise<void>): Promise<boolean> {
    try {
      await db.rawExec(`ALTER TABLE ${SETTINGS_TABLES[0]} DISABLE ROW LEVEL SECURITY`);
    } catch (e) {
      if (notOwner(e)) return false;
      throw e;
    }
    try {
      for (const t of SETTINGS_TABLES.slice(1))
        await db.rawExec(`ALTER TABLE ${t} DISABLE ROW LEVEL SECURITY`);
      await tenancyDb.rawExec(`ALTER TABLE scopes DISABLE ROW LEVEL SECURITY`);
      await fn();
    } finally {
      for (const t of SETTINGS_TABLES)
        await db.rawExec(`ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY`);
      await tenancyDb.rawExec(`ALTER TABLE scopes ENABLE ROW LEVEL SECURITY`);
    }
    return true;
  }

  it("source guard: every query on a tenant table names tenant_id", () => {
    const tables = [...SETTINGS_TABLES, "scopes"];
    const dir = path.dirname(fileURLToPath(import.meta.url));
    const files = serviceSources(dir);
    const offenders: string[] = [];
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      // Every SQL literal (template strings) that reads or writes a tenant table.
      for (const m of src.matchAll(/`([^`]*)`/g)) {
        const sql = m[1]!;
        if (!/\b(SELECT|INSERT|UPDATE|DELETE)\b/i.test(sql)) continue;
        const hit = tables.find((t) =>
          new RegExp(`\\b(FROM|JOIN|INTO|UPDATE)\\s+${t}\\b`, "i").test(sql),
        );
        if (hit && !/tenant_id/.test(sql))
          offenders.push(`${f}: ${sql.replace(/\s+/g, " ").slice(0, 100)}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("B still gets none of A's values, history, secrets or nodes", async (ctx) => {
    const ran = await withoutRls(async () => {
      const orm = await getOrm();
      // The control: with RLS off, an unfiltered read in B's tenant does see A's rows.
      const [all] = await withTenant(orm, { tenantID: B.tenantId }, (em) =>
        em.execute<{ n: string }[]>(`SELECT count(*)::text AS n FROM scope_values`),
      );
      const [own] = await withTenant(orm, { tenantID: B.tenantId }, (em) =>
        em.execute<{ n: string }[]>(
          `SELECT count(*)::text AS n FROM scope_values WHERE tenant_id = ?::uuid`,
          [fromPublicId("tenant", B.tenantId)],
        ),
      );
      expect(Number(all!.n)).toBeGreaterThan(Number(own!.n));

      const b = await settings.effective({ scope: "tenant" }, { authData: B.owner });
      expect(b.entries.find((e) => e.key === "security.password.minLength")!.value).toBe(9);
      expect(b.entries.find((e) => e.key === "zztest.provider.credentials")!.secret!.set).toBe(
        false,
      );

      const h = await settings.history(
        { key: "security.password.minLength", scope: "tenant" },
        { authData: B.owner },
      );
      expect(h.items.length).toBeGreaterThan(0); // B's own write from the test above
      for (const item of h.items) {
        expect(item.actor).toBe(B.owner.userID);
        expect(item.after).not.toBe(15);
      }

      await expect(
        settings.effective({ scope: `node:${A.branch.id}` }, { authData: B.owner }),
      ).rejects.toMatchObject({ code: "not_found" });
      await expect(
        settings.history(
          { key: "security.password.minLength", scope: `node:${A.branch.id}` },
          { authData: B.owner },
        ),
      ).rejects.toMatchObject({ code: "not_found" });

      const switcher = await settings.scopes({ authData: B.owner });
      const nodeIds = switcher.items.filter((i) => i.kind === "node").map((i) => i.id);
      expect(nodeIds).not.toContain(A.branch.id);
      expect(nodeIds).not.toContain(A.team.id);
    });
    if (!ran) ctx.skip(); // this connection can't disable RLS (not the owner; see above)
  });
});
