import {
  type MemberConfig,
  NEVER_TYPE_HIDDEN,
  TYPE_GATED_MODULES,
  TYPE_MODULES,
  typeAllows,
  typeModulesAddable,
} from "@academorix/api";
import { BUSINESS_TYPES } from "@academorix/domain";
import { fromPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { config, tenancy } from "~encore/clients";

import { gateTestOperator, outcomeOf } from "../../../../../../lib/testing";
import { serveMember } from "../actions/api";
import { getOrm } from "../../../database/orm";
import { configAcademy, operatorAuth, type ConfigAcademy } from "../../../__tests__/test-world";

/*
 * The business type as a server rule (ACA-2583, CTO ruling 2, 28 Nov 2026). For every type, the
 * server's answer (config's moduleFlag, which the module gates read) and the client's (the Member
 * Config's enabled modules) agree on each type-governed module, the three type-gated ones
 * included; "modules added to this type" (tenancy's list, operator only) turns one on for one
 * academy; safeguarding and raising a concern are never hidden; config's stored overrides of true
 * from the 18 Oct 2026 path are moved into tenancy's list once.
 */

const member = async (who: ConfigAcademy["owner"]) => {
  const r = await serveMember(who, undefined);
  expect(r.status).toBe(200);
  const m: MemberConfig = JSON.parse(r.body ?? "{}");
  return m;
};

const serverOn = async (who: ConfigAcademy["owner"], key: string) =>
  (await config.moduleFlag({ key }, { authData: who })).on;

const addTypeModules = (tenantId: string, modules: string[]) =>
  tenancy.opsSetTypeModules({ id: tenantId, modules }, { authData: gateTestOperator });

describe("business type: server and client agree, per type", () => {
  const types = Object.values(BUSINESS_TYPES);
  const academies = new Map<string, ConfigAcademy>();

  beforeAll(async () => {
    for (const t of types)
      academies.set(t.key, await configAcademy(`bt${t.key.slice(0, 4)}`, t.key));
  });

  it("each type-governed module: moduleFlag, the Member Config and the shared rule say the same", async () => {
    for (const t of types) {
      const A = academies.get(t.key);
      if (!A) throw new Error(`no academy for ${t.key}`);
      const enabled = (await member(A.owner)).modules.enabled;
      for (const key of TYPE_MODULES) {
        const rule = typeAllows(t.key, key, []);
        expect({ type: t.key, key, server: await serverOn(A.owner, key) }).toEqual({
          type: t.key,
          key,
          server: rule,
        });
        expect({ type: t.key, key, client: enabled.includes(key) }).toEqual({
          type: t.key,
          key,
          client: rule,
        });
      }
    }
  });

  it("the three type-gated modules follow the type's medical and reception features", async () => {
    for (const t of types) {
      const A = academies.get(t.key);
      if (!A) throw new Error(`no academy for ${t.key}`);
      for (const key of TYPE_GATED_MODULES) {
        const feature = key === "frontDesk" ? "reception" : "medical";
        expect({ type: t.key, key, on: await serverOn(A.owner, key) }).toEqual({
          type: t.key,
          key,
          on: t.features.includes(feature),
        });
      }
    }
  });

  it("no type hides safeguarding or raising a concern, on the server or in the Member Config", async () => {
    for (const t of types) {
      const A = academies.get(t.key);
      if (!A) throw new Error(`no academy for ${t.key}`);
      const enabled = (await member(A.owner)).modules.enabled;
      for (const key of NEVER_TYPE_HIDDEN) {
        expect({ type: t.key, key, server: await serverOn(A.owner, key) }).toEqual({
          type: t.key,
          key,
          server: true,
        });
        expect({ type: t.key, key, client: enabled.includes(key) }).toEqual({
          type: t.key,
          key,
          client: true,
        });
      }
    }
  });
});

describe("modules added to this type (tenancy, operator only)", () => {
  let A: ConfigAcademy;
  let G: ConfigAcademy;

  beforeAll(async () => {
    A = await configAcademy("btadd");
    G = await configAcademy("btgym", "gym");
  });

  it("an addition turns one module on for that academy, server and client alike", async () => {
    expect(await serverOn(A.owner, "frontDesk")).toBe(false);
    expect((await member(A.owner)).modules.enabled).not.toContain("frontDesk");
    expect(await addTypeModules(A.tenantId, ["frontDesk"])).toMatchObject({
      businessType: "academy",
      before: [],
      after: ["frontDesk"],
    });
    expect(await serverOn(A.owner, "frontDesk")).toBe(true);
    expect((await member(A.owner)).modules.enabled).toContain("frontDesk");
    // only that module, and only that academy
    expect(await serverOn(G.owner, "medical")).toBe(false);
    await addTypeModules(G.tenantId, ["medical"]);
    expect(await serverOn(G.owner, "medical")).toBe(true);
    expect(await serverOn(G.owner, "medicalRecords")).toBe(false);
    expect((await member(G.owner)).modules.enabled).not.toContain("medicalRecords");
    // removed again, off again
    await addTypeModules(A.tenantId, []);
    expect(await serverOn(A.owner, "frontDesk")).toBe(false);
  });

  it("tenancy refuses a caller without the Operator Flag, and a module the type does not leave out", async () => {
    expect(
      await outcomeOf(
        tenancy.opsSetTypeModules(
          { id: A.tenantId, modules: ["frontDesk"] },
          { authData: A.owner },
        ),
      ),
    ).toBe("tenancy_type_modules_operator_only");
    for (const key of ["medical", "safeguarding", "athletes", "nonsense"])
      expect({ key, c: await outcomeOf(addTypeModules(A.tenantId, [key])) }).toEqual({
        key,
        c: "tenancy_module_not_left_out_by_type",
      });
    expect((await tenancy.typeModules({ tenantId: A.tenantId })).academy?.added).toEqual([]);
  });

  it("config refuses a tenant override for a type-gated module: the type is its only per-academy switch", async () => {
    for (const key of TYPE_GATED_MODULES)
      expect(
        await outcomeOf(
          config.setFlagOverride(
            {
              idempotencyKey: `bt-${key}-${Date.now()}`,
              layer: "tenant",
              tenantId: G.tenantId,
              key,
              value: true,
              reason: "business type test",
            },
            { authData: operatorAuth() },
          ),
        ),
      ).toBe("config_flag_cannot_be_overridden_at_layer");
  });
});

describe("the one-time move of config's overrides of true (the 18 Oct 2026 path)", () => {
  it("copies only modules the type leaves out, once; a later removal stays removed", async () => {
    const G = await configAcademy("btmove", "gym");
    const actor = fromPublicId("user", operatorAuth().userID);
    // Rows written before the ruling (config refuses most of them now): medical and competition
    // are left out by a gym, frontDesk is not, athletes is no type module at all.
    const rows: [string, string][] = [
      ["medical", "true"],
      ["competition", "true"],
      ["frontDesk", "true"],
      ["athletes", "true"],
      ["goals", "false"],
    ];
    await withTenant(await getOrm(), { tenantID: G.tenantId }, async (em) => {
      for (const [key, value] of rows)
        await em.execute(
          `INSERT INTO flag_overrides_tenant (tenant_id, key, value, updated_by, updated_at)
           VALUES (?::uuid, ?, ?::jsonb, ?, now())
           ON CONFLICT (tenant_id, key) DO UPDATE SET value = EXCLUDED.value`,
          [fromPublicId("tenant", G.tenantId), key, value, actor],
        );
    });
    expect((await config.storedTypeOptIns({ tenantId: G.tenantId })).modules.sort()).toEqual([
      "competition",
      "frontDesk",
      "medical",
    ]);
    expect(typeModulesAddable("gym")).not.toContain("frontDesk");
    expect(await tenancy.moveLegacyTypeOptInsFor({ tenantId: G.tenantId })).toEqual({
      moved: 1,
      withModules: 1,
      failed: 0,
    });
    expect((await tenancy.typeModules({ tenantId: G.tenantId })).academy?.added).toEqual([
      "competition",
      "medical",
    ]);
    expect(await serverOn(G.owner, "medical")).toBe(true);
    // Moved once: a second run does nothing, and an operator's removal is not undone.
    await addTypeModules(G.tenantId, ["competition"]);
    expect(await tenancy.moveLegacyTypeOptInsFor({ tenantId: G.tenantId })).toEqual({
      moved: 0,
      withModules: 0,
      failed: 0,
    });
    expect((await tenancy.typeModules({ tenantId: G.tenantId })).academy?.added).toEqual([
      "competition",
    ]);
    expect(await serverOn(G.owner, "medical")).toBe(false);
  });

  it("an academy without such overrides is marked moved with nothing added", async () => {
    const A = await configAcademy("btnone");
    expect(await tenancy.moveLegacyTypeOptInsFor({ tenantId: A.tenantId })).toEqual({
      moved: 1,
      withModules: 0,
      failed: 0,
    });
    expect((await tenancy.typeModules({ tenantId: A.tenantId })).academy?.added).toEqual([]);
  });
});
