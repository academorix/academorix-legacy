/**
 * @file report-export-guard-flag.test.ts
 * @description Purpose: pins `reports.exportGuard` (ACA-3228) as an access gate (CTO ruling 3 Dec,
 * ACA-4005): guarded by default in every environment, production included; a missing stored row
 * or an unreadable flag store reads as guarded; a stored global OFF is the only kill switch, and no
 * academy or member can switch it. Boundary: the catalogue and the pure read rule
 * (`exportGuardFrom`); the reports service's own enforcement is Lukas's Encore track
 * (services/academorix/reports/src/__tests__/reports.test.ts). Governing contract: Linear ACA-3228,
 * ACA-4005; ../flags.ts.
 */
import { exportGuardFrom, REPORT_EXPORT_GUARD_FLAG } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { FLAG_CATALOGUE, defaultFlags, layerFlags, overrideRefusal, type AppEnv } from "../flags";
import { FLAG_META } from "../flags.meta";

const KEY = REPORT_EXPORT_GUARD_FLAG;

/**
 * Every catalogue environment, written as a record so a new `AppEnv` fails the typecheck here until
 * it is pinned. Every Encore environment (local, `encore test`, previews, staging, production and
 * each self-hosted one) reads one of these columns (config's `flagEnvFor`).
 */
const EVERY_ENV: Record<AppEnv, true> = { development: true, staging: true, production: true };
const ENVS = Object.keys(EVERY_ENV) as AppEnv[];

/** What `config.platformCapabilityFlag` answers with these stored global rows (store read). */
const storeRead = (env: AppEnv, global: Record<string, unknown>) => ({
  on: layerFlags(FLAG_CATALOGUE, env, { global })[KEY] === true,
  source: "store" as const,
});

describe("reports.exportGuard: an access gate, guarded by default (ACA-4005)", () => {
  it("defaults to guarded in every environment, production included", () => {
    expect([...ENVS].sort()).toEqual(["development", "production", "staging"]);
    for (const env of ENVS) {
      expect([env, FLAG_CATALOGUE[KEY].default[env]]).toEqual([env, true]);
      expect([env, defaultFlags(env)[KEY]]).toEqual([env, true]);
    }
  });

  it("a missing stored row is guarded in every environment", () => {
    for (const env of ENVS) expect([env, exportGuardFrom(storeRead(env, {}))]).toEqual([env, true]);
  });

  it("an unreadable flag store or a failed read is guarded in every environment", () => {
    for (const env of ENVS)
      expect([env, exportGuardFrom({ on: defaultFlags(env)[KEY], source: "defaults" })]).toEqual([
        env,
        true,
      ]);
    expect(exportGuardFrom("unreadable")).toBe(true);
  });

  it("a stored global OFF is the only kill switch", () => {
    for (const env of ENVS) {
      expect([env, exportGuardFrom(storeRead(env, { [KEY]: false }))]).toEqual([env, false]);
      expect([env, exportGuardFrom(storeRead(env, { [KEY]: true }))]).toEqual([env, true]);
      // A stored value of the wrong type is skipped, never read as OFF.
      for (const bad of ["off", 0, null])
        expect([env, bad, exportGuardFrom(storeRead(env, { [KEY]: bad }))]).toEqual([
          env,
          bad,
          true,
        ]);
    }
  });

  it("no academy or member can switch it: global only", () => {
    expect(FLAG_CATALOGUE[KEY]).toMatchObject({
      kind: "capability",
      type: "boolean",
      tenantOverridable: false,
      userOverridable: false,
    });
    expect(overrideRefusal(FLAG_CATALOGUE, KEY, "global", false)).toBeNull();
    expect(overrideRefusal(FLAG_CATALOGUE, KEY, "tenant", false)).toBe("not_overridable");
    expect(overrideRefusal(FLAG_CATALOGUE, KEY, "user", false)).toBe("not_overridable");
    for (const env of ENVS) {
      const on = layerFlags(FLAG_CATALOGUE, env, {
        tenant: { [KEY]: false },
        user: { [KEY]: false },
      })[KEY];
      expect([env, on]).toEqual([env, true]);
    }
    expect(FLAG_META[KEY]).toMatchObject({ owner: "platform", removal: "ACA-3228" });
  });
});
