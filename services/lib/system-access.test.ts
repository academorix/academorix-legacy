import {
  confinedRole,
  fanOutPerTenant,
  fromPublicId,
  InvalidIdError,
  newPublicId,
  SYSTEM_SETTING,
  TENANT_SETTING,
  tenantTableSql,
  withGlobal,
  withSystem,
  withTenant,
} from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { APIError } from "encore.dev/api";
import { describe, expect, it } from "vitest";

import { getOrm } from "../platform/tenancy/orm";
import type { ActingFor } from "./auth-data";
import { OPERATOR_FACTOR_REQUIRED } from "./support-access";
import { requireSystemOperator, withSystemForOperator } from "./system-access";

/*
 * System rows (ADR 0027, REMAINING-TASKS 14.19): `tenant_id NULL` rows reachable only inside
 * withSystem, by platform code or an operator with a second factor; tenant data reached from a
 * system run through one withTenant per tenant.
 */

interface Settings {
  tenant: string | null;
  system: string | null;
}

const SETTINGS_SQL = `select current_setting('${TENANT_SETTING}', true) as tenant,
  current_setting('${SYSTEM_SETTING}', true) as system`;

async function settings(em: EntityManager): Promise<Settings> {
  const rows = await em.execute<Settings[]>(SETTINGS_SQL);
  return rows[0] as Settings;
}

const blank = (v: string | null): boolean => v === null || v === "";

const acting: ActingFor = {
  operatorUserID: "usr_op",
  operatorName: "Support Agent",
  grantID: "sag_x",
  grantScope: "academy",
  sessionID: "ims_x",
  special: false,
  expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
};

function codeOf(fn: () => unknown): string | null {
  try {
    fn();
    return null;
  } catch (e) {
    return e instanceof APIError ? e.code : "not-an-api-error";
  }
}

describe("system access — operator only", () => {
  it("an operator with a second factor passes", () => {
    for (const f of ["totp", "backup_code", "passkey"] as const)
      expect(codeOf(() => requireSystemOperator({ operator: true, secondFactor: f }))).toBeNull();
  });

  it("a member (any tenant role) or no session gets not_found — system runs don't exist to them", () => {
    expect(codeOf(() => requireSystemOperator(null))).toBe("not_found");
    expect(codeOf(() => requireSystemOperator({ operator: false, secondFactor: "totp" }))).toBe(
      "not_found",
    );
    expect(codeOf(() => requireSystemOperator({}))).toBe("not_found");
  });

  it("an operator inside a support session is a member there", () => {
    expect(
      codeOf(() =>
        requireSystemOperator({ operator: true, secondFactor: "totp", actingFor: acting }),
      ),
    ).toBe("not_found");
  });

  it("an operator without a second factor is refused with the factor message", () => {
    let err: unknown;
    try {
      requireSystemOperator({ operator: true, secondFactor: "password" as never });
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(APIError);
    expect((err as APIError).code).toBe("permission_denied");
    expect((err as APIError).message).toBe(OPERATOR_FACTOR_REQUIRED);
    expect(codeOf(() => requireSystemOperator({ operator: true }))).toBe("permission_denied");
  });

  it("withSystemForOperator never opens the transaction for a refused caller", async () => {
    const orm = await getOrm();
    let ran = false;
    await expect(
      withSystemForOperator(orm, { operator: false }, async () => {
        ran = true;
      }),
    ).rejects.toMatchObject({ code: "not_found" });
    expect(ran).toBe(false);
    const s = await withSystemForOperator(
      orm,
      { operator: true, secondFactor: "passkey" },
      settings,
    );
    expect(s.system).toBe("on");
  });
});

describe("withSystem", () => {
  it("turns the system setting on with no tenant, for this transaction only", async () => {
    const orm = await getOrm();
    const inside = await withSystem(orm, settings);
    expect(inside.system).toBe("on");
    expect(blank(inside.tenant)).toBe(true);
    const after = await withGlobal(orm, settings);
    expect(blank(after.system)).toBe(true);
    const tenant = await withTenant(orm, { tenantID: newPublicId("tenant") }, settings);
    expect(blank(tenant.system)).toBe(true);
  });

  it("never bypasses RLS", async () => {
    const orm = await getOrm();
    const r = await withSystem(orm, (em) =>
      em.execute<{ superuser: boolean; bypassrls: boolean }[]>(
        `select rolsuper as superuser, rolbypassrls as bypassrls from pg_roles where rolname = current_user`,
      ),
    );
    expect(r[0]).toMatchObject({ superuser: false, bypassrls: false });
  });
});

describe("the systemRows policy (migration template)", () => {
  /*
   * A temporary table built with the real template inside one transaction (dropped at the end),
   * switching the two settings the way withTenant / withSystem do. Proves the SQL, whoever the
   * caller: system ↔ tenant rows are mutually invisible, and neither side can write the other's.
   */
  it("system rows and tenant rows never meet", async () => {
    const orm = await getOrm();
    const a = fromPublicId("tenant", newPublicId("tenant"));
    const b = fromPublicId("tenant", newPublicId("tenant"));
    await orm.em.fork({ clear: true, disableContextResolution: true }).transactional(async (em) => {
      const role = confinedRole(orm);
      if (role) await em.execute("select set_config('role', ?, true)", [role]);
      await em.execute(
        `create temp table sys_probe (id serial primary key, tenant_id uuid, label text not null) on commit drop`,
      );
      for (const stmt of tenantTableSql({ table: "sys_probe", systemRows: true }).split(/;\n/))
        await em.execute(stmt);

      const as = (tenant: string | null, system: boolean) =>
        em.execute(
          `select set_config('${TENANT_SETTING}', ?, true), set_config('${SYSTEM_SETTING}', ?, true)`,
          [tenant ?? "", system ? "on" : ""],
        );
      const labels = async (): Promise<string[]> =>
        (await em.execute<{ label: string }[]>(`select label from sys_probe order by label`)).map(
          (r) => r.label,
        );
      const refused = async (sql: string, params: unknown[] = []): Promise<void> => {
        await em.execute("savepoint probe");
        await expect(em.execute(sql, params)).rejects.toThrow(/row-level security/);
        await em.execute("rollback to savepoint probe");
      };

      await as(a, false);
      await em.execute(`insert into sys_probe (tenant_id, label) values (?, 'a')`, [a]);
      await as(b, false);
      await em.execute(`insert into sys_probe (tenant_id, label) values (?, 'b')`, [b]);
      await as(null, true);
      await em.execute(`insert into sys_probe (tenant_id, label) values (null, 'system')`);

      // A system session sees its own rows and no academy's.
      expect(await labels()).toEqual(["system"]);
      await refused(`insert into sys_probe (tenant_id, label) values (?, 'forged')`, [a]);
      expect(
        (
          await em.execute(
            `update sys_probe set label = 'x' where tenant_id is not null returning id`,
          )
        ).length,
      ).toBe(0);
      // …and can't hand a system row to an academy.
      await refused(`update sys_probe set tenant_id = ? where label = 'system'`, [a]);

      // A tenant session sees its own rows, never the system's nor another tenant's.
      await as(a, false);
      expect(await labels()).toEqual(["a"]);
      await refused(`insert into sys_probe (tenant_id, label) values (null, 'forged')`);
      expect(
        (await em.execute(`delete from sys_probe where tenant_id is null returning id`)).length,
      ).toBe(0);
      // …and can't turn its own row into a system row.
      await refused(`update sys_probe set tenant_id = null where label = 'a'`);

      // No context at all: nothing (fail-closed).
      await as(null, false);
      expect(await labels()).toEqual([]);

      // The system setting never widens a tenant session to another tenant.
      await as(a, true);
      expect(await labels()).toEqual(["a", "system"]);
      await as(b, true);
      expect(await labels()).toEqual(["b", "system"]);
    });
  });
});

describe("fanOutPerTenant — one tenant context per child", () => {
  it("runs each tenant in its own withTenant, in input order, once per tenant", async () => {
    const orm = await getOrm();
    const ids = [newPublicId("tenant"), newPublicId("tenant"), newPublicId("tenant")];
    const out = await fanOutPerTenant(orm, [...ids, ids[0] as string], async (em, tenantID) => ({
      tenantID,
      seen: await settings(em),
    }));
    expect(out.map((r) => r.tenantID)).toEqual(ids);
    for (const r of out) {
      expect(r.ok).toBe(true);
      if (!r.ok) continue;
      expect(r.value.seen.tenant).toBe(fromPublicId("tenant", r.tenantID));
      expect(blank(r.value.seen.system)).toBe(true);
    }
  });

  it("one tenant's failure rolls back that tenant only", async () => {
    const orm = await getOrm();
    const ids = [newPublicId("tenant"), newPublicId("tenant"), newPublicId("tenant")];
    const boom = new Error("tenant step failed");
    const out = await fanOutPerTenant(
      orm,
      ids,
      async (_em, tenantID) => {
        if (tenantID === ids[1]) throw boom;
        return tenantID;
      },
      { concurrency: 2 },
    );
    expect(out.map((r) => r.ok)).toEqual([true, false, true]);
    expect(out[1]).toMatchObject({ tenantID: ids[1], ok: false, error: boom });
  });

  it("refuses a malformed tenant id before any tenant runs", async () => {
    const orm = await getOrm();
    let runs = 0;
    await expect(
      fanOutPerTenant(orm, [newPublicId("tenant"), "ath_not_a_tenant"], async () => {
        runs++;
      }),
    ).rejects.toBeInstanceOf(InvalidIdError);
    expect(runs).toBe(0);
  });
});
