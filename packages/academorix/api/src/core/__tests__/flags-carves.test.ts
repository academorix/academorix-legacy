/*
 * The carve rule (ACA-3161, ACA-3159, ACA-3095; CTO rulings 2 Dec): a carve flag with no copy-back
 * can't be turned on (by its default, a global override or an academy override), refuses an OFF
 * write once it was on, and every declared carve flag is in one of the two lists.
 */
import { describe, expect, it } from "vitest";

import {
  CARVE_FLAGS_FAIL_CLOSED,
  CARVE_FLAGS_WITH_ROLLBACK,
  carveWriteRefusal,
  FAIL_CLOSED_CARVE_FLAGS,
  isCarveFlagKey,
  unclassifiedCarveFlags,
  withFailClosedCarvesOff,
} from "../flags.carves";
import {
  FLAG_CATALOGUE,
  FLAG_KEYS,
  layerFlags,
  type AppEnv,
  type FlagCatalogue,
  type FlagDefinition,
} from "../flags";
import { FLAG_META } from "../flags.meta";

/** The five carves of ACA-3161 (two are declared on carve branches that have not landed yet). */
const ACA_3161 = [
  "carve.payroll.enabled",
  "carve.skill_challenges.enabled",
  "carve.development_match_stats.enabled",
  "carve.video_allowance.enabled",
  "carve.ai_video_usage.enabled",
] as const;

/**
 * The realms carve (ACA-2799, HIGH: access control; CTO ruling 2 Dec, FIG-88). Its flag is declared on
 * the 2799 carve branch, so it is in the registry by string and covered the moment it lands.
 */
const REALMS = "carve.tenancy_realms.enabled";

const ENVS: readonly AppEnv[] = ["development", "staging", "production"];

/** A catalogue of one boolean flag per key, switched as asked (the real ones are global only). */
function fixture(on: { defaultOn?: boolean; tenantOverridable?: boolean }): FlagCatalogue {
  const def: FlagDefinition = {
    label: "a carve",
    kind: "capability",
    type: "boolean",
    default: {
      development: on.defaultOn === true,
      staging: on.defaultOn === true,
      production: on.defaultOn === true,
    },
    tenantOverridable: on.tenantOverridable === true,
    userOverridable: false,
  };
  return Object.fromEntries(ACA_3161.map((k) => [k, def]));
}

const read = (
  catalogue: FlagCatalogue,
  env: AppEnv,
  layers: Parameters<typeof layerFlags>[2] = {},
) => withFailClosedCarvesOff(layerFlags(catalogue, env, layers));

describe("the ACA-3161 carves fail closed", () => {
  it("lists all five, and none of them has a rollback", () => {
    for (const k of ACA_3161) {
      expect(Object.hasOwn(CARVE_FLAGS_FAIL_CLOSED, k)).toBe(true);
      expect(Object.hasOwn(CARVE_FLAGS_WITH_ROLLBACK, k)).toBe(false);
    }
  });

  it.each(ACA_3161)("%s: a default that says on reads off, and is reported", (key) => {
    for (const env of ENVS) {
      const r = read(fixture({ defaultOn: true }), env);
      expect(r.values[key]).toBe(false);
      expect(r.forced).toContain(key);
    }
  });

  it.each(ACA_3161)("%s: a global override that says on reads off", (key) => {
    for (const env of ENVS) {
      const r = read(fixture({}), env, { global: { [key]: true } });
      expect(r.values[key]).toBe(false);
      expect(r.forced).toContain(key);
    }
  });

  it.each(ACA_3161)("%s: an academy override that says on reads off", (key) => {
    for (const env of ENVS) {
      const r = read(fixture({ tenantOverridable: true }), env, { tenant: { [key]: true } });
      expect(r.values[key]).toBe(false);
      expect(r.forced).toContain(key);
    }
  });

  it.each(ACA_3161)("%s: a write of ON is refused at every layer's write", (key) => {
    expect(carveWriteRefusal(key, true, false)).toBe("carve_on_without_copy_back");
    expect(carveWriteRefusal(key, true, true)).toBe("carve_on_without_copy_back");
  });

  it.each(ACA_3161)("%s: once it was on, OFF and a removed override are refused", (key) => {
    expect(carveWriteRefusal(key, false, true)).toBe("carve_off_after_on");
    expect(carveWriteRefusal(key, null, true)).toBe("carve_off_after_on");
  });

  it.each(ACA_3161)("%s: OFF or a removal is fine while it was never on", (key) => {
    expect(carveWriteRefusal(key, false, false)).toBeNull();
    expect(carveWriteRefusal(key, null, false)).toBeNull();
  });

  it("leaves an off value, other flags and carves with a rollback alone", () => {
    const values = {
      "carve.payroll.enabled": false,
      "carve.staff_credentials.enabled": true,
      studio: true,
    };
    const r = withFailClosedCarvesOff(values);
    expect(r.forced).toEqual([]);
    expect(r.values).toBe(values);
    expect(carveWriteRefusal("carve.staff_credentials.enabled", true, false)).toBeNull();
    expect(carveWriteRefusal("carve.staff_credentials.enabled", false, true)).toBeNull();
    expect(carveWriteRefusal("studio", false, true)).toBeNull();
  });
});

describe("the realms carve (ACA-2799) fails closed", () => {
  it("is in the fail-closed list, with no rollback", () => {
    expect(Object.hasOwn(CARVE_FLAGS_FAIL_CLOSED, REALMS)).toBe(true);
    expect(Object.hasOwn(CARVE_FLAGS_WITH_ROLLBACK, REALMS)).toBe(false);
    expect(CARVE_FLAGS_FAIL_CLOSED[REALMS]).toMatch(/ACA-2799.*CTO ruling 2 Dec.*FIG-88/);
  });

  it("is classified once 2799's declaration is in the catalogue", () => {
    expect(unclassifiedCarveFlags([...FLAG_KEYS, REALMS])).toEqual([]);
  });

  it("a default, a global override or an academy override that says on reads off", () => {
    const def = (on: boolean): FlagDefinition => ({
      label: "realms",
      kind: "capability",
      type: "boolean",
      default: { development: on, staging: on, production: on },
      tenantOverridable: true,
      userOverridable: false,
    });
    for (const env of ENVS) {
      const byDefault = withFailClosedCarvesOff(layerFlags({ [REALMS]: def(true) }, env));
      expect(byDefault.values[REALMS]).toBe(false);
      expect(byDefault.forced).toEqual([REALMS]);
      const byGlobal = withFailClosedCarvesOff(
        layerFlags({ [REALMS]: def(false) }, env, { global: { [REALMS]: true } }),
      );
      expect(byGlobal.values[REALMS]).toBe(false);
      expect(byGlobal.forced).toEqual([REALMS]);
      const byTenant = withFailClosedCarvesOff(
        layerFlags({ [REALMS]: def(false) }, env, { tenant: { [REALMS]: true } }),
      );
      expect(byTenant.values[REALMS]).toBe(false);
      expect(byTenant.forced).toEqual([REALMS]);
    }
  });

  it("refuses ON always, and OFF or a removal once it was on", () => {
    expect(carveWriteRefusal(REALMS, true, false)).toBe("carve_on_without_copy_back");
    expect(carveWriteRefusal(REALMS, false, true)).toBe("carve_off_after_on");
    expect(carveWriteRefusal(REALMS, null, true)).toBe("carve_off_after_on");
    expect(carveWriteRefusal(REALMS, false, false)).toBeNull();
  });
});

describe("every carve flag is classified", () => {
  it("the catalogue declares no carve flag outside the two lists", () => {
    expect(unclassifiedCarveFlags(FLAG_KEYS)).toEqual([]);
  });

  it("fails on a carve flag in neither list", () => {
    expect(
      unclassifiedCarveFlags([
        "studio",
        "carve.payroll.enabled",
        "carve.identity_oversight.enabled",
        "carve.new_thing.enabled",
      ]),
    ).toEqual(["carve.new_thing.enabled"]);
  });

  it("no carve is in both lists, and every key looks like a carve flag", () => {
    for (const k of Object.keys(CARVE_FLAGS_FAIL_CLOSED)) {
      expect(isCarveFlagKey(k)).toBe(true);
      expect(Object.hasOwn(CARVE_FLAGS_WITH_ROLLBACK, k)).toBe(false);
    }
    for (const k of Object.keys(CARVE_FLAGS_WITH_ROLLBACK)) expect(isCarveFlagKey(k)).toBe(true);
  });

  it("each fail-closed carve declared here is off by default everywhere and global only", () => {
    for (const k of FAIL_CLOSED_CARVE_FLAGS) {
      const def = (FLAG_CATALOGUE as FlagCatalogue)[k];
      if (!def) continue; // declared on its carve branch; covered the moment it lands
      for (const env of ENVS) expect(def.default[env]).toBe(false);
      expect(def.tenantOverridable).toBe(false);
      expect(def.userOverridable).toBe(false);
    }
  });

  it("the flag notes of the three declared here name the rule", () => {
    for (const k of [
      "carve.payroll.enabled",
      "carve.video_allowance.enabled",
      "carve.ai_video_usage.enabled",
    ])
      expect(FLAG_META[k]?.reason).toMatch(/ACA-3161/);
  });
});
