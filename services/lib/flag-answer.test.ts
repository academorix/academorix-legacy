import {
  FLAG_CATALOGUE,
  MODULE_FLAGS,
  MODULE_KEYS,
  MODULE_SERVER_GATES,
  moduleDefault,
  overrideRefusal,
  type AppEnv,
} from "@academorix/api";
import { describe, expect, it, vi } from "vitest";

import {
  catalogueDefault,
  catalogueEnv,
  coreModules,
  FLAG_UNREADABLE_CODE,
  isCoreModule,
  LAST_KNOWN_MAX,
  LastKnown,
  moduleVerdict,
  readFlag,
  type FlagReadResult,
  type FlagUnreadableSink,
} from "./flag-answer";

/*
 * The flag gate's verdict (CTO ruling D2 (a), ACA-2630; CTO ruling 30 Nov, 22d round 3):
 *   1. a core module is never refused;
 *   2. any other module answers config's store, so a stored OFF refuses;
 *   3. while config can't answer from its store, the last-known answer for the academy, then the
 *      catalogue default, never an implicit OFF, each decision logged once;
 *   and the last-known memory is per academy, bounded and fed by store answers only.
 * Each rule has a test below that fails when the rule is reverted.
 */

const ENVS: readonly AppEnv[] = ["development", "staging", "production"];
const TENANT = "ten_flaggatea";
const OTHER = "ten_flaggateb";

class ConfigDown extends Error {
  override name = "ConfigDown";
}

const STORE_ON: FlagReadResult = { ok: true, on: true, source: "store" };
const STORE_OFF: FlagReadResult = { ok: true, on: false, source: "store" };
/** Config's moduleFlag forces `on: false` when it served the catalogue only. */
const DEFAULTS: FlagReadResult = { ok: true, on: false, source: "defaults" };
const DOWN: FlagReadResult = { ok: false, error: new ConfigDown("x@y") };

function ctx(env: AppEnv = "development", memory = new LastKnown()) {
  const log = vi.fn<FlagUnreadableSink["log"]>();
  return { memory, env, sink: { log }, log };
}

/** A server-gated module that is not core and is on by default in every environment. */
const optionalOnKey = () => {
  const k = MODULE_KEYS.find((key) => {
    const row = MODULE_SERVER_GATES[key];
    return (
      row.gate === "server" &&
      !isCoreModule(key) &&
      moduleDefault(key, "development") &&
      moduleDefault(key, "staging") &&
      moduleDefault(key, "production")
    );
  });
  if (!k) throw new Error("the map has no optional server module that is on by default");
  return k;
};

/** A module that is not core and is off by default in production (shipped off). */
const optionalOffInProductionKey = () => {
  const k = MODULE_KEYS.find((key) => !isCoreModule(key) && !moduleDefault(key, "production"));
  if (!k) throw new Error("the catalogue has no module that is off by default in production");
  return k;
};

describe("rule 1: a core module is never refused", () => {
  it("is on whatever config answers: a stored OFF, catalogue defaults or an error", () => {
    for (const key of ["structure", "staff", ...coreModules()]) {
      const c = ctx("production");
      for (const read of [STORE_OFF, STORE_ON, DEFAULTS, DOWN])
        expect({ key, on: moduleVerdict(key, TENANT, read, c) }).toEqual({ key, on: true });
      // Nothing to report and nothing remembered: the store is not what decides a core module.
      expect(c.log).not.toHaveBeenCalled();
      expect(c.memory.size).toBe(0);
    }
  });

  it("covers structure and staff, and every core row is a server row", () => {
    expect(coreModules()).toEqual(expect.arrayContaining(["structure", "staff"]));
    const fromMap = MODULE_KEYS.filter((k) => {
      const row = MODULE_SERVER_GATES[k];
      return row.gate === "server" && "core" in row;
    }).sort();
    expect(coreModules()).toEqual(fromMap);
    expect(coreModules().length).toBeGreaterThan(20);
  });

  it("can't be switched off by an academy or a member: config refuses both overrides", () => {
    for (const key of coreModules()) {
      expect({ key, r: overrideRefusal(FLAG_CATALOGUE, key, "tenant", false) }).toEqual({
        key,
        r: "not_overridable",
      });
      expect({ key, r: overrideRefusal(FLAG_CATALOGUE, key, "user", false) }).toEqual({
        key,
        r: "not_overridable",
      });
    }
  });

  it("each is on by default in every environment", () => {
    for (const key of coreModules()) {
      const def = Object.entries(FLAG_CATALOGUE).find(([k]) => k === key)?.[1];
      expect({
        key,
        pilot: MODULE_FLAGS[key].pilot,
        default: def?.default,
        tenant: def?.tenantOverridable,
        user: def?.userOverridable,
      }).toEqual({
        key,
        pilot: true,
        default: { development: true, staging: true, production: true },
        tenant: false,
        user: false,
      });
    }
  });
});

describe("rule 2: any other module answers config's store", () => {
  it("a stored OFF refuses, a stored ON opens, and neither is logged", () => {
    const key = optionalOnKey();
    const c = ctx();
    expect(moduleVerdict(key, TENANT, STORE_OFF, c)).toBe(false);
    expect(moduleVerdict(key, TENANT, STORE_ON, c)).toBe(true);
    expect(c.log).not.toHaveBeenCalled();
  });

  it("a capability or an unknown key is never core", () => {
    expect(isCoreModule("frontDesk.mobilePayments")).toBe(false);
    expect(isCoreModule("nothing")).toBe(false);
    expect(isCoreModule("constructor")).toBe(false);
  });
});

describe("rule 3: unreadable config never means OFF", () => {
  it("with nothing known, an optional module answers its catalogue default (on)", () => {
    const key = optionalOnKey();
    for (const env of ENVS) {
      const c = ctx(env);
      expect({ env, on: moduleVerdict(key, TENANT, DOWN, c) }).toEqual({ env, on: true });
      // Config's own `on: false` with `source: "defaults"` is not a stored OFF.
      expect({ env, on: moduleVerdict(key, TENANT, DEFAULTS, c) }).toEqual({ env, on: true });
    }
  });

  it("the catalogue default is the environment's own: a module shipped off stays off", () => {
    const key = optionalOffInProductionKey();
    expect(moduleVerdict(key, TENANT, DOWN, ctx("production"))).toBe(false);
    expect(moduleVerdict(key, TENANT, DOWN, ctx("development"))).toBe(true);
  });

  it("the last value the store gave for the academy wins over the default", () => {
    const key = optionalOnKey();
    const c = ctx("production");
    expect(moduleVerdict(key, TENANT, STORE_OFF, c)).toBe(false);
    expect(moduleVerdict(key, TENANT, DOWN, c)).toBe(false);
    expect(moduleVerdict(key, TENANT, DEFAULTS, c)).toBe(false);
    expect(moduleVerdict(key, TENANT, STORE_ON, c)).toBe(true);
    expect(moduleVerdict(key, TENANT, DOWN, c)).toBe(true);
  });

  it("a shipped-off module the store last had on stays on through an outage", () => {
    const key = optionalOffInProductionKey();
    const c = ctx("production");
    expect(moduleVerdict(key, TENANT, STORE_ON, c)).toBe(true);
    expect(moduleVerdict(key, TENANT, DOWN, c)).toBe(true);
  });

  it("logs each fallback once, with where the answer came from and the error's class only", () => {
    const key = optionalOnKey();
    const c = ctx("production");
    moduleVerdict(key, TENANT, DOWN, c);
    moduleVerdict(key, TENANT, STORE_OFF, c);
    moduleVerdict(key, TENANT, DEFAULTS, c);
    expect(c.log.mock.calls).toEqual([
      [
        {
          code: FLAG_UNREADABLE_CODE,
          module: key,
          reason: "config_error",
          answer: "catalogue_default",
          on: true,
          tenantId: TENANT,
          error: "ConfigDown",
        },
      ],
      [
        {
          code: FLAG_UNREADABLE_CODE,
          module: key,
          reason: "defaults",
          answer: "last_known",
          on: false,
          tenantId: TENANT,
        },
      ],
    ]);
    expect(JSON.stringify(c.log.mock.calls)).not.toContain("x@y");
  });

  it("a fallback answer is never remembered as the store's", () => {
    const key = optionalOffInProductionKey();
    const c = ctx("development");
    expect(moduleVerdict(key, TENANT, DOWN, c)).toBe(true);
    expect(c.memory.get(TENANT, key)).toBeUndefined();
    c.env = "production";
    expect(moduleVerdict(key, TENANT, DOWN, c)).toBe(false);
  });
});

describe("the last-known memory", () => {
  it("is per academy: one academy's stored OFF is never another's answer", () => {
    const key = optionalOnKey();
    const c = ctx("production");
    expect(moduleVerdict(key, TENANT, STORE_OFF, c)).toBe(false);
    expect(moduleVerdict(key, OTHER, DOWN, c)).toBe(true);
    expect(moduleVerdict(key, TENANT, DOWN, c)).toBe(false);
    expect(c.memory.get(OTHER, key)).toBeUndefined();
  });

  it("is per module", () => {
    const m = new LastKnown();
    m.set(TENANT, "bookings", false);
    expect(m.get(TENANT, "bookings")).toBe(false);
    expect(m.get(TENANT, "competition")).toBeUndefined();
  });

  it("never stores or reads an empty academy id", () => {
    const key = optionalOnKey();
    const c = ctx("production");
    expect(moduleVerdict(key, "", STORE_OFF, c)).toBe(false);
    expect(c.memory.size).toBe(0);
    expect(moduleVerdict(key, "", DOWN, c)).toBe(true);
  });

  it("an academy id and a module key can't run into another pair's entry", () => {
    const m = new LastKnown();
    m.set("ten_a", "b\u0000c", false);
    expect(m.get("ten_a", "b\u0000c")).toBe(false);
    expect(m.get("ten_a\u0000b", "c")).toBeUndefined();
    m.set("ten_x", "bookings", false);
    expect(m.get("ten_x\u0000bookings", "")).toBeUndefined();
    expect(m.get("ten_x", "")).toBeUndefined();
  });

  it("is bounded: past the bound the least recently written answer goes first", () => {
    const m = new LastKnown(3);
    m.set("ten_1", "bookings", false);
    m.set("ten_2", "bookings", false);
    m.set("ten_3", "bookings", false);
    m.set("ten_1", "bookings", true); // rewritten: now the newest
    m.set("ten_4", "bookings", false);
    expect(m.size).toBe(3);
    expect(m.get("ten_2", "bookings")).toBeUndefined();
    expect(m.get("ten_1", "bookings")).toBe(true);
    expect(m.get("ten_4", "bookings")).toBe(false);
    expect(new LastKnown().size).toBe(0);
    expect(LAST_KNOWN_MAX).toBeGreaterThan(0);
  });

  it("the default bound holds", () => {
    const m = new LastKnown();
    for (let i = 0; i <= LAST_KNOWN_MAX; i++) m.set(`ten_${i}`, "bookings", false);
    expect(m.size).toBe(LAST_KNOWN_MAX);
    expect(m.get("ten_0", "bookings")).toBeUndefined();
  });

  it("clear drops every answer", () => {
    const m = new LastKnown();
    m.set(TENANT, "bookings", false);
    m.clear();
    expect(m.get(TENANT, "bookings")).toBeUndefined();
  });
});

describe("catalogue defaults and environments", () => {
  it("answer the flag catalogue's own default for every module", () => {
    for (const key of MODULE_KEYS)
      for (const env of ENVS) {
        const def = Object.entries(FLAG_CATALOGUE).find(([k]) => k === key)?.[1];
        expect({ key, env, on: catalogueDefault(key, env) }).toEqual({
          key,
          env,
          on: def?.default[env],
        });
      }
  });

  it("a key outside the catalogue (or on Object's prototype) has no default: off", () => {
    for (const key of ["nothing", "constructor", "toString", "__proto__", ""])
      expect({ key, on: catalogueDefault(key, "development") }).toEqual({ key, on: false });
  });

  it("map an environment name as config's flagEnvFor does", () => {
    expect(catalogueEnv("production")).toBe("production");
    expect(catalogueEnv("staging")).toBe("staging");
    expect(catalogueEnv("local")).toBe("development");
    expect(catalogueEnv("test")).toBe("development");
  });
});

describe("readFlag", () => {
  it("keeps the answer, or the error it threw", async () => {
    expect(await readFlag(async () => ({ on: true, source: "store" }))).toEqual({
      ok: true,
      on: true,
      source: "store",
    });
    const down = new ConfigDown();
    expect(
      await readFlag(async () => {
        throw down;
      }),
    ).toEqual({ ok: false, error: down });
  });
});

/*
 * The messaging and community gates (CTO ruling 30 Nov, 22d round 4) decide through the same
 * verdict: both are optional, so the rules are 2 and 3. What an outage can open is what the
 * catalogue says for the environment, nothing more.
 */
describe("messages and community (the own gates)", () => {
  const OWN: readonly string[] = ["messages", "community"];

  it("neither is core, and config takes an academy's OFF for each", () => {
    for (const key of OWN) {
      expect({ key, core: isCoreModule(key) }).toEqual({ key, core: false });
      expect({ key, r: overrideRefusal(FLAG_CATALOGUE, key, "tenant", false) }).toEqual({
        key,
        r: null,
      });
    }
  });

  it("community is shipped off in production; messages is on there since FIG-88 (28 Nov)", () => {
    expect(ENVS.map((env) => catalogueDefault("community", env))).toEqual([true, true, false]);
    expect(ENVS.map((env) => catalogueDefault("messages", env))).toEqual([true, true, true]);
  });

  it("config down with nothing known opens community nowhere in production", () => {
    const c = ctx("production");
    expect(moduleVerdict("community", TENANT, DOWN, c)).toBe(false);
    expect(moduleVerdict("community", TENANT, DEFAULTS, c)).toBe(false);
    expect(moduleVerdict("messages", TENANT, DOWN, c)).toBe(true);
  });

  it("a stored OFF refuses and holds through an outage, for that academy only", () => {
    for (const key of OWN)
      for (const env of ENVS) {
        const c = ctx(env);
        expect({ key, env, on: moduleVerdict(key, TENANT, STORE_OFF, c) }).toEqual({
          key,
          env,
          on: false,
        });
        for (const read of [DOWN, DEFAULTS])
          expect({ key, env, on: moduleVerdict(key, TENANT, read, c) }).toEqual({
            key,
            env,
            on: false,
          });
        expect({ key, env, on: moduleVerdict(key, OTHER, DOWN, c) }).toEqual({
          key,
          env,
          on: catalogueDefault(key, env),
        });
      }
  });

  it("an unreadable config in development or staging answers the default (on), not OFF", () => {
    for (const key of OWN)
      for (const env of ["development", "staging"] satisfies AppEnv[])
        expect({ key, env, on: moduleVerdict(key, TENANT, DEFAULTS, ctx(env)) }).toEqual({
          key,
          env,
          on: true,
        });
  });
});
