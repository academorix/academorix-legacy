import { withGlobal, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { settings } from "~encore/clients";

import { idem } from "../lib/testing";
import { getOrm } from "./orm";
import { installTestDefinitions, provisionAcademy } from "./test-fixtures";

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
