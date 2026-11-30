import type { MemberConfig } from "@academorix/api";
import { fromPublicId, withGlobal, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { config } from "~encore/clients";

import { serveMember } from "../modules/config/actions/api.action";
import { FlagOverrideTenantRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import { tenantOverrides } from "../modules/flags/services/store.service";
import { configAcademy, idem, operatorAuth, type ConfigAcademy } from "./test-world";

/*
 * Tenant isolation (Property 4, Requirements 2.2, 4.5, 7.5): an override or branding stored for
 * academy A never appears in academy B's Member Config, whatever the request carries; the
 * tenant-owned table is RLS fail-closed.
 */
describe("config isolation", () => {
  let A: ConfigAcademy;
  let B: ConfigAcademy;

  const member = async (who: ConfigAcademy["owner"]) => {
    const r = await serveMember(who, undefined);
    expect(r.status).toBe(200);
    return JSON.parse(r.body!) as MemberConfig;
  };

  beforeAll(async () => {
    A = await configAcademy("cfia");
    B = await configAcademy("cfib");
    const op = operatorAuth();
    // A: studio forced on, earlyAccess on, bookings off. B: nothing. (`bookings` is server-gated
    // and takes a tenant override; an on-everywhere module such as `athletes` refuses one, ACA-2583.)
    for (const [key, value] of [
      ["studio", true],
      ["earlyAccess", true],
      ["bookings", false],
    ] as const)
      await config.setFlagOverride(
        {
          idempotencyKey: idem(),
          layer: "tenant",
          tenantId: A.tenantId,
          key,
          value,
          reason: "pilot",
        },
        { authData: op },
      );
  });

  it("A's member config carries A's overrides and A's branding", async () => {
    const a = await member(A.owner);
    expect(a.academy?.id).toBe(A.tenantId);
    expect(a.academy?.branding?.slug).toBe(A.slug);
    expect(a.flags.values["studio"]).toBe(true);
    expect(a.flags.values["earlyAccess"]).toBe(true);
    expect(a.modules.enabled).toContain("studio");
    expect(a.modules.enabled).not.toContain("bookings");
  });

  it("B's member config holds none of A's overrides or branding", async () => {
    for (const who of [B.owner, B.parent]) {
      const b = await member(who);
      expect(b.academy?.id).toBe(B.tenantId);
      expect(b.academy?.branding?.slug).toBe(B.slug);
      expect(b.flags.values["earlyAccess"]).toBe(false);
      expect(b.modules.enabled).toContain("bookings");
      expect(JSON.stringify(b)).not.toContain(A.tenantId);
      expect(JSON.stringify(b)).not.toContain(A.slug);
    }
  });

  it("the store answers B's tenant with zero of A's rows", async () => {
    expect(Object.keys(await tenantOverrides(A.tenantId)).sort()).toEqual([
      "bookings",
      "earlyAccess",
      "studio",
    ]);
    expect(await tenantOverrides(B.tenantId)).toEqual({});
  });

  it("direct query: withTenant(A) sees A's rows, withTenant(B) none", async () => {
    const orm = await getOrm();
    const inA = await withTenant(orm, A.owner, (em) => em.find(FlagOverrideTenantRow, {}));
    expect(inA).toHaveLength(3);
    const inB = await withTenant(orm, B.owner, (em) => em.find(FlagOverrideTenantRow, {}));
    expect(inB).toHaveLength(0);
  });

  it("RLS fail-closed: a query without withTenant sees zero rows", async () => {
    const orm = await getOrm();
    const n = await withGlobal(orm, (em) =>
      em.execute<{ n: string }[]>(`SELECT COUNT(*)::text AS n FROM flag_overrides_tenant`),
    );
    expect(Number(n[0]!.n)).toBe(0);
  });

  it("an ORM query outside withTenant is refused", async () => {
    const orm = await getOrm();
    await expect(orm.em.fork().find(FlagOverrideTenantRow, {})).rejects.toThrow(/tenant/);
  });

  it("tenant B cannot write a row for tenant A (RLS WITH CHECK)", async () => {
    const orm = await getOrm();
    await expect(
      withTenant(orm, B.owner, (em) =>
        em.execute(
          `INSERT INTO flag_overrides_tenant (tenant_id, key, value, updated_by, updated_at)
           VALUES (?, 'studio', 'false'::jsonb, ?, now())`,
          [fromPublicId("tenant", A.tenantId), fromPublicId("user", B.owner.userID)],
        ),
      ),
    ).rejects.toThrow();
  });

  it("an academy member is not an operator: overrides are refused", async () => {
    await expect(
      config.setFlagOverride(
        {
          idempotencyKey: idem(),
          layer: "tenant",
          tenantId: B.tenantId,
          key: "studio",
          value: true,
          reason: "self-service",
        },
        { authData: B.owner },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
    await expect(
      config.listFlagOverrides({ layer: "tenant", tenantId: A.tenantId }, { authData: B.owner }),
    ).rejects.toMatchObject({ code: "permission_denied" });
  });
});
