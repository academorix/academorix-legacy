import { FLAG_CATALOGUE, MODULE_KEYS, MODULE_SERVER_GATES } from "@academorix/api";
import { fromPublicId, withGlobal, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { config } from "~encore/clients";

import { coreModules } from "../../../service-kit/flag-answer";
import { outcomeOf } from "../../../service-kit/testing";
import { getOrm } from "../database/orm";
import { effectiveFlags } from "../modules/flags/services/store.service";
import { configAcademy, idem, operatorAuth, type ConfigAcademy } from "./test-world";

/*
 * CTO ruling D2 (a), ACA-2630 (28 Nov 2026), replacing the interim rule D2 (b): every module is
 * `server`, `own` or `none` in packages/academorix/api/src/core/flags.gates.ts; no module is left without
 * a server gate while its screens can be hidden. The modules gated as `core` (on everywhere, the
 * athlete record, registers, pickup, emergency alerts...) and the `none` ones (no endpoint of their
 * own) are switched on or off for every academy at once, never for one: config refuses a tenant and
 * a user override for each, writes no history for the attempt, and a stored row from before the
 * ruling changes nothing. An operator's global override is the one switch, and the server gate
 * honours it (each module's gate test).
 */

/** The modules whose flag no academy may override: the core ones and those without endpoints. */
const academyWide = () =>
  MODULE_KEYS.filter((k) => coreModules().includes(k) || MODULE_SERVER_GATES[k].gate === "none");

const historyCount = async (key: string) => {
  const rows = await withGlobal(await getOrm(), (em) =>
    em.execute<{ n: string }[]>(`SELECT count(*)::text AS n FROM override_history WHERE key = ?`, [
      key,
    ]),
  );
  return Number(rows[0]?.n ?? "0");
};

describe("every module is server, own or none (no module without a server gate)", () => {
  it("the map has no fourth kind", () => {
    for (const key of MODULE_KEYS)
      expect({
        key,
        kind: ["server", "own", "none"].includes(MODULE_SERVER_GATES[key].gate),
      }).toEqual({ key, kind: true });
  });

  it("each core module says in one line why a config outage must not close it", () => {
    for (const key of coreModules()) {
      const row = MODULE_SERVER_GATES[key];
      const core = row.gate === "server" && "core" in row ? row.core : "";
      expect({ key, ok: core.trim().length > 0 && !core.includes("\n") }).toEqual({
        key,
        ok: true,
      });
    }
  });

  it("each none module names a reason and the gated modules that serve its screens", () => {
    for (const key of MODULE_KEYS) {
      const row = MODULE_SERVER_GATES[key];
      if (row.gate !== "none") continue;
      expect(row.reason.trim().length).toBeGreaterThan(0);
      expect(row.servedBy.length).toBeGreaterThan(0);
      for (const s of row.servedBy)
        expect(["server", "own"]).toContain(MODULE_SERVER_GATES[s].gate);
    }
  });
});

describe("core and none modules: config refuses an academy's and a member's override", () => {
  let A: ConfigAcademy;
  const op = operatorAuth();
  const set = (
    layer: "tenant" | "user",
    key: string,
    value: boolean | null,
    who: { tenantId?: string; userId?: string },
  ) =>
    config.setFlagOverride(
      { idempotencyKey: idem(), layer, key, value, reason: "core module test", ...who },
      { authData: op },
    );

  beforeAll(async () => {
    A = await configAcademy("coremod");
  });

  it("the catalogue takes neither override for any of them", () => {
    expect(academyWide().length).toBeGreaterThan(20);
    for (const key of academyWide()) {
      const def = Object.entries(FLAG_CATALOGUE).find(([k]) => k === key)?.[1];
      expect({ key, tenant: def?.tenantOverridable, user: def?.userOverridable }).toEqual({
        key,
        tenant: false,
        user: false,
      });
    }
  });

  it.each(academyWide())(
    "%s: a tenant and a user override are refused, on, off or removed, and leave no history",
    async (key) => {
      const before = await historyCount(key);
      for (const value of [false, true, null]) {
        expect({
          key,
          value,
          tenant: await outcomeOf(set("tenant", key, value, { tenantId: A.tenantId })),
          user: await outcomeOf(set("user", key, value, { userId: A.owner.userID })),
        }).toEqual({
          key,
          value,
          tenant: "config_flag_cannot_be_overridden_at_layer",
          user: "config_flag_cannot_be_overridden_at_layer",
        });
      }
      expect(await historyCount(key)).toBe(before);
    },
  );

  it("a stored override from before the ruling is ignored: every one stays on for the academy", async () => {
    const keys = academyWide();
    const actor = fromPublicId("user", op.userID);
    await withTenant(await getOrm(), { tenantID: A.tenantId }, async (em) => {
      for (const key of keys)
        await em.execute(
          `INSERT INTO flag_overrides_tenant (tenant_id, key, value, updated_by, updated_at)
           VALUES (?::uuid, ?, 'false'::jsonb, ?, now())
           ON CONFLICT (tenant_id, key) DO UPDATE SET value = EXCLUDED.value`,
          [fromPublicId("tenant", A.tenantId), key, actor],
        );
    });
    await withGlobal(await getOrm(), async (em) => {
      for (const key of keys)
        await em.execute(
          `INSERT INTO flag_overrides_user (user_id, key, value, updated_by, updated_at)
           VALUES (?, ?, 'false'::jsonb, ?, now())
           ON CONFLICT (user_id, key) DO UPDATE SET value = EXCLUDED.value`,
          [fromPublicId("user", A.owner.userID), key, actor],
        );
    });
    const f = await effectiveFlags({ tenantID: A.tenantId, userID: A.owner.userID });
    expect(f.source).toBe("store");
    for (const key of keys) {
      expect({ key, on: Object.entries(f.values).find(([k]) => k === key)?.[1] }).toEqual({
        key,
        on: true,
      });
      expect({ key, on: (await config.moduleFlag({ key }, { authData: A.owner })).on }).toEqual({
        key,
        on: true,
      });
    }
  });
});
