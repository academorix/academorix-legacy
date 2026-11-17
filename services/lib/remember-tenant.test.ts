import { newPublicId, fromPublicId } from "@academorix/db";
import { describe, expect, it } from "vitest";

import type { Em } from "./caller";
import {
  REMEMBER_TENANT_ROOT_SQL,
  REMEMBER_TENANT_SQL,
  rememberTenant,
  rememberTenantRoot,
  type Executor,
} from "./remember-tenant";

function recorder() {
  const calls: Array<{ sql: string; params: unknown[] | undefined }> = [];
  const em: Executor = {
    execute: async (sql, params) => {
      calls.push({ sql, params });
      return [];
    },
  };
  return { em, calls };
}

/** Compile-time: the real entity manager can be passed wherever an Executor is wanted. */
const acceptsRealEm = (em: Em): Executor => em;

describe("rememberTenant", () => {
  it("inserts the tenant's uuid once, ignoring a repeat", async () => {
    const { em, calls } = recorder();
    const t = newPublicId("tenant");
    await rememberTenant(em, t);
    expect(calls).toEqual([{ sql: REMEMBER_TENANT_SQL, params: [fromPublicId("tenant", t)] }]);
    expect(REMEMBER_TENANT_SQL).toContain("ON CONFLICT DO NOTHING");
    expect(REMEMBER_TENANT_SQL).toContain("known_tenants");
  });

  it("refuses an id that is not a tenant id, before any statement runs", async () => {
    const { em, calls } = recorder();
    await expect(rememberTenant(em, newPublicId("user"))).rejects.toThrow();
    expect(calls).toEqual([]);
  });

  it("the root-path form keeps the first path it was given", async () => {
    const { em, calls } = recorder();
    const t = newPublicId("tenant");
    await rememberTenantRoot(em, t, "acad1");
    expect(calls[0]?.params).toEqual([fromPublicId("tenant", t), "acad1"]);
    expect(REMEMBER_TENANT_ROOT_SQL).toContain("COALESCE(known_tenants.root_path");
    await rememberTenantRoot(em, t, null);
    expect(calls[1]?.params).toEqual([fromPublicId("tenant", t), null]);
  });

  it("the entity manager type fits the Executor", () => {
    expect(typeof acceptsRealEm).toBe("function");
  });
});
