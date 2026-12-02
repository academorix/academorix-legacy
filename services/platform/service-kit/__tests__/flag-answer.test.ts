/**
 * The shared flag gate's verdict (flag-answer.ts) in plain Vitest: rules 1 to 5 and the last-known
 * memory, and the verdict's reason (moduleDecision, ACA-2889 follow-up: "academy_off" only for the
 * academy's own stored OFF read from the store).
 */
import {
  FLAG_CATALOGUE,
  layerFlags,
  MODULE_FLAGS,
  MODULE_KEYS,
  MODULE_SERVER_GATES,
  moduleDefault,
  overrideRefusal,
  type AppEnv,
} from "@academorix/api";
import type { config } from "~encore/clients";
import { describe, expect, it, vi } from "vitest";

import {
  catalogueDefault,
  catalogueEnv,
  coreModules,
  FLAG_UNREADABLE_CODE,
  isCoreModule,
  killSwitchOf,
  LAST_KNOWN_MAX,
  LastKnown,
  moduleDecision,
  moduleVerdict,
  readFlag,
  whenUnknownOf,
  storeAnswer as storeReadResult,
  type CapabilityFlagAnswer,
  type FlagAnswer,
  type FlagReadResult,
  type FlagUnreadableSink,
  type ModuleFlagAnswer,
} from "../flag-answer";

/*
 * The flag gate's verdict (CTO ruling D2 (a), ACA-2630; CTO ruling 30 Nov, 22d round 3):
 *   1. a core module is never refused;
 *   2. any other module answers config's store, so a stored OFF refuses;
 *   3. while config can't answer from its store, the last-known answer for the academy, then the
 *      catalogue default, never an implicit OFF, each decision logged once;
 *   4. the global kill switch fails closed (CTO ruling 30 Nov, 22d round 4 fix): a stored global
 *      OFF refuses every academy; without a store answer, a kill switch last known engaged or
 *      never known refuses;
 *   5. with nothing known for the academy, a `whenUnknown: "closed"` module (messages,
 *      community) refuses instead of answering its default;
 *   and the last-known memory is per academy, bounded and fed by store answers only.
 * Each rule has a test below that fails when the rule is reverted. Rules 1 to 3 and 5 are shown on
 * an instance that has read each module's kill switch (clear) before (`ctx`); rule 4 also on a
 * cold one (`cold`).
 */

const ENVS: readonly AppEnv[] = ["development", "staging", "production"];
const TENANT = "ten_flaggatea";
const OTHER = "ten_flaggateb";

class ConfigDown extends Error {
  override name = "ConfigDown";
}

/** Config's moduleFlag with its store readable: the module's state and its kill switch. */
const STORE_ON: FlagReadResult = { ok: true, on: true, source: "store", killSwitch: "clear" };
const STORE_OFF: FlagReadResult = { ok: true, on: false, source: "store", killSwitch: "clear" };
/** A stored global OFF over the academy's own ON (config's layering answers on). */
const KILLED_ON: FlagReadResult = { ok: true, on: true, source: "store", killSwitch: "engaged" };
const KILLED_OFF: FlagReadResult = { ok: true, on: false, source: "store", killSwitch: "engaged" };
/** Config's moduleFlag forces `on: false` when it served the catalogue only. */
const DEFAULTS: FlagReadResult = { ok: true, on: false, source: "defaults" };
const DOWN: FlagReadResult = { ok: false, error: new ConfigDown("x@y") };

/** A memory that has read every module's kill switch as clear (config answered before). */
function warm(): LastKnown {
  const m = new LastKnown();
  for (const key of MODULE_KEYS) m.setKillSwitch(key, "clear");
  return m;
}

/** An instance that has read config before: every kill switch known clear. */
function ctx(env: AppEnv = "development", memory = warm()) {
  const log = vi.fn<FlagUnreadableSink["log"]>();
  return { memory, env, sink: { log }, log };
}

/** A cold instance: nothing read since start-up, no kill switch known. */
const cold = (env: AppEnv = "development") => ctx(env, new LastKnown());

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
          killSwitch: "clear",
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
          killSwitch: "clear",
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

  it("clear drops every answer and every kill switch state", () => {
    const m = new LastKnown();
    m.set(TENANT, "bookings", false);
    m.setKillSwitch("bookings", "clear");
    m.clear();
    expect(m.get(TENANT, "bookings")).toBeUndefined();
    expect(m.killSwitch("bookings")).toBe("unknown");
  });

  it("keeps one kill switch state per module, never for a key that is not a module", () => {
    const m = new LastKnown();
    for (const key of ["nothing", "constructor", "", "frontDesk.mobilePayments"]) {
      m.setKillSwitch(key, "engaged");
      expect({ key, s: m.killSwitch(key) }).toEqual({ key, s: "unknown" });
    }
    m.setKillSwitch("bookings", "engaged");
    m.setKillSwitch("bookings", "clear");
    expect(m.killSwitch("bookings")).toBe("clear");
    expect(m.killSwitch("payments")).toBe("unknown");
    // The kill switches are not academy answers: they do not count against the bound.
    expect(m.size).toBe(0);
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
    expect(
      await readFlag(async () => ({
        on: true,
        source: "store",
        killSwitch: "engaged",
        academyOff: false,
      })),
    ).toEqual({ ok: true, on: true, source: "store", killSwitch: "engaged", academyOff: false });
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
 * verdict: both are optional, so rules 2 to 4 hold, and both are `whenUnknown: "closed"` (22d
 * round 4 fix): with nothing known for the academy in an outage, both refuse in every
 * environment, whatever the catalogue default.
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

  it("config down with nothing known: both refused in every environment", () => {
    for (const key of OWN)
      for (const env of ENVS)
        for (const read of [DOWN, DEFAULTS]) {
          const c = ctx(env);
          expect({ key, env, on: moduleVerdict(key, TENANT, read, c) }).toEqual({
            key,
            env,
            on: false,
          });
          expect(c.log).toHaveBeenCalledWith(
            expect.objectContaining({ module: key, answer: "when_unknown_closed", on: false }),
          );
        }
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
        // Another academy, nothing known for it: closed, never TENANT's answer.
        expect({ key, env, on: moduleVerdict(key, OTHER, DOWN, c) }).toEqual({
          key,
          env,
          on: false,
        });
        expect(c.memory.get(OTHER, key)).toBeUndefined();
      }
  });

  it("an outage after a stored ON follows the last-known ON (only an unknown state closes)", () => {
    for (const key of OWN)
      for (const env of ENVS) {
        const c = ctx(env);
        expect(moduleVerdict(key, TENANT, STORE_ON, c)).toBe(true);
        for (const read of [DOWN, DEFAULTS])
          expect({ key, env, on: moduleVerdict(key, TENANT, read, c) }).toEqual({
            key,
            env,
            on: true,
          });
        expect(c.log).toHaveBeenCalledWith(
          expect.objectContaining({ module: key, answer: "last_known", on: true }),
        );
      }
  });
});

/*
 * Rule 4 (CTO ruling 30 Nov, 22d round 4 fix): the global kill switch fails CLOSED for every module
 * but a core one, those on by default included.
 */
describe("rule 4: the global kill switch fails closed", () => {
  /** Every module the gate asks config about (none core). */
  const optional = () => MODULE_KEYS.filter((k) => !isCoreModule(k));

  it("a stored global OFF refuses every module, for every academy, a tenant ON included", () => {
    for (const key of optional())
      for (const env of ENVS) {
        const c = ctx(env);
        expect({ key, env, on: moduleVerdict(key, TENANT, KILLED_ON, c) }).toEqual({
          key,
          env,
          on: false,
        });
        expect({ key, env, on: moduleVerdict(key, OTHER, KILLED_OFF, c) }).toEqual({
          key,
          env,
          on: false,
        });
        // A store answer, not a fallback: nothing logged.
        expect(c.log).not.toHaveBeenCalled();
      }
  });

  it("a kill switch last known engaged refuses through an outage, a last-known ON included", () => {
    for (const key of optional()) {
      const c = ctx("production");
      expect(moduleVerdict(key, TENANT, STORE_ON, c)).toBe(true);
      expect(moduleVerdict(key, OTHER, KILLED_ON, c)).toBe(false);
      for (const read of [DOWN, DEFAULTS]) {
        expect({ key, on: moduleVerdict(key, TENANT, read, c) }).toEqual({ key, on: false });
        expect({ key, on: moduleVerdict(key, "ten_flaggatec", read, c) }).toEqual({
          key,
          on: false,
        });
      }
      expect(c.log).toHaveBeenCalledWith(
        expect.objectContaining({ module: key, answer: "kill_switch", killSwitch: "engaged" }),
      );
    }
  });

  it("a kill switch never read on this instance refuses every module while config is down", () => {
    for (const key of optional())
      for (const env of ENVS)
        for (const read of [DOWN, DEFAULTS]) {
          const c = cold(env);
          expect({ key, env, on: moduleVerdict(key, TENANT, read, c) }).toEqual({
            key,
            env,
            on: false,
          });
          expect(c.log).toHaveBeenCalledWith(
            expect.objectContaining({
              module: key,
              answer: "kill_switch",
              killSwitch: "unknown",
              on: false,
            }),
          );
        }
  });

  it("a store answer without a kill switch teaches nothing: still unknown in an outage", () => {
    const key = optionalOnKey();
    const c = cold("production");
    expect(moduleVerdict(key, TENANT, { ok: true, on: true, source: "store" }, c)).toBe(true);
    expect(c.memory.killSwitch(key)).toBe("unknown");
    expect(moduleVerdict(key, TENANT, DOWN, c)).toBe(false);
  });

  it("a store answer with the kill switch clear is learned: the outage then answers rule 3", () => {
    const key = optionalOnKey();
    const c = cold("production");
    // Read for one academy: the switch is the platform's, so it holds for every academy.
    expect(moduleVerdict(key, OTHER, STORE_ON, c)).toBe(true);
    expect(c.memory.killSwitch(key)).toBe("clear");
    expect(moduleVerdict(key, TENANT, DOWN, c)).toBe(catalogueDefault(key, "production"));
  });

  it("released again (the store says clear), the module answers the store and remembers it", () => {
    const key = optionalOnKey();
    const c = ctx("production");
    expect(moduleVerdict(key, TENANT, KILLED_ON, c)).toBe(false);
    expect(moduleVerdict(key, TENANT, STORE_ON, c)).toBe(true);
    expect(moduleVerdict(key, TENANT, DOWN, c)).toBe(true);
  });

  it("never touches a core module", () => {
    for (const key of coreModules()) {
      const c = cold("production");
      for (const read of [KILLED_ON, KILLED_OFF, DOWN, DEFAULTS])
        expect({ key, on: moduleVerdict(key, TENANT, read, c) }).toEqual({ key, on: true });
      expect(c.memory.killSwitch(key)).toBe("unknown");
    }
  });

  it("killSwitchOf: only a stored OFF engages it; an unreadable store is unknown", () => {
    expect(killSwitchOf(null, "messages")).toBe("unknown");
    expect(killSwitchOf({}, "messages")).toBe("clear");
    expect(killSwitchOf({ messages: true }, "messages")).toBe("clear");
    expect(killSwitchOf({ messages: "false" }, "messages")).toBe("clear");
    expect(killSwitchOf({ messages: 0 }, "messages")).toBe("clear");
    expect(killSwitchOf({ messages: false }, "messages")).toBe("engaged");
    expect(killSwitchOf({ community: false }, "messages")).toBe("clear");
    // An inherited key is not a stored row.
    expect(killSwitchOf(Object.create({ messages: false }), "messages")).toBe("clear");
  });
});

/*
 * Rule 5 (same ruling): `whenUnknown` in MODULE_SERVER_GATES. Only messages and community are
 * "closed"; every other module keeps its catalogue default when nothing is known.
 */
describe("rule 5: whenUnknown", () => {
  it("messages and community are closed, every other module the default", () => {
    expect(whenUnknownOf("messages")).toBe("closed");
    expect(whenUnknownOf("community")).toBe("closed");
    const closed = MODULE_KEYS.filter((k) => whenUnknownOf(k) === "closed").sort();
    expect(closed).toEqual(["community", "messages"]);
    for (const key of ["nothing", "constructor", "frontDesk.mobilePayments", ""])
      expect({ key, w: whenUnknownOf(key) }).toEqual({ key, w: "default" });
  });

  it("each row says it itself (the catalogue, not this code)", () => {
    const rows = Object.entries(MODULE_SERVER_GATES).filter(
      ([, row]) => "whenUnknown" in row && row.whenUnknown === "closed",
    );
    expect(rows.map(([k]) => k).sort()).toEqual(["community", "messages"]);
  });

  it("an ordinary module with nothing known answers its default, a closed one refuses", () => {
    const key = optionalOnKey();
    expect(whenUnknownOf(key)).toBe("default");
    for (const env of ENVS) {
      const c = ctx(env);
      expect({ env, on: moduleVerdict(key, TENANT, DOWN, c) }).toEqual({
        env,
        on: catalogueDefault(key, env),
      });
      expect({ env, on: moduleVerdict("messages", TENANT, DOWN, c) }).toEqual({ env, on: false });
    }
  });

  it("the last-known answer comes before whenUnknown", () => {
    const c = ctx("production");
    expect(moduleVerdict("community", TENANT, STORE_ON, c)).toBe(true);
    expect(moduleVerdict("community", TENANT, DOWN, c)).toBe(true);
    expect(moduleVerdict("community", OTHER, DOWN, c)).toBe(false);
  });
});

/*
 * 22d round 4b (Lukas's phase A, CTO addendum 30 Nov): whatever config derives from a stored value
 * (the catalogue row, an academy override, a member override) is a store answer, so an academy's
 * override OFF refuses. Config's answer is built below the way its moduleFlag builds it, from the
 * real layering, with the store readable. Only a real outage falls back.
 * Stacked on round 4's kill switch: config's answer also carries the module's kill switch, read
 * from the same global layer, and these tests run on an instance that has read it before (`ctx`),
 * so an outage answers rule 3. A cold instance in an outage is rule 4's (refused).
 */

/** An optional module, on by default everywhere, that an academy may switch off. */
const overridableOnKey = () => {
  const k = MODULE_KEYS.find((key) => {
    const def = Object.entries(FLAG_CATALOGUE).find(([f]) => f === key)?.[1];
    return (
      def !== undefined &&
      def.tenantOverridable !== false &&
      !isCoreModule(key) &&
      ENVS.every((env) => moduleDefault(key, env))
    );
  });
  if (!k) throw new Error("the catalogue has no optional module an academy may switch off");
  return k;
};

type Layers = NonNullable<Parameters<typeof layerFlags>[2]>;

/**
 * Config's moduleFlag answer with its store readable: `on` is the layered value, from "store", and
 * the kill switch is read from the same global layer (killSwitchOf, as config's moduleFlag does).
 */
function storeAnswer(
  key: string,
  layers: Layers,
  env: AppEnv = "development",
): () => Promise<ModuleFlagAnswer> {
  const values = layerFlags(FLAG_CATALOGUE, env, layers);
  const on = Object.entries(values).find(([k]) => k === key)?.[1] === true;
  const killSwitch = killSwitchOf(layers.global ?? {}, key);
  // The academy layer's stored OFF, as config's moduleFlag reads it (ACA-2909: always answered).
  const academyOff = layers.tenant !== undefined && layers.tenant[key] === false;
  return async () => ({ on, source: "store", killSwitch, academyOff });
}

const NO_LAYERS: Layers = { global: {}, tenant: {}, user: {} };

describe("an academy's override reaches the gate as a store answer (22d round 4b)", () => {
  it("an academy override OFF refuses, and is not logged as a fallback", async () => {
    const key = overridableOnKey();
    for (const env of ENVS) {
      const c = ctx(env);
      const read = await readFlag(
        storeAnswer(key, { ...NO_LAYERS, tenant: { [key]: false } }, env),
      );
      // An academy's OFF is not the platform's: the kill switch stays clear.
      expect(read).toEqual({
        ok: true,
        on: false,
        source: "store",
        killSwitch: "clear",
        academyOff: true,
      });
      expect({ env, on: moduleVerdict(key, TENANT, read, c) }).toEqual({ env, on: false });
      expect(c.log).not.toHaveBeenCalled();
    }
  });

  it("a stored OFF (the platform's override) refuses", async () => {
    const key = overridableOnKey();
    const c = ctx();
    const read = await readFlag(storeAnswer(key, { ...NO_LAYERS, global: { [key]: false } }));
    // The platform's stored OFF is the module's kill switch (rule 4).
    expect(read).toEqual({
      ok: true,
      on: false,
      source: "store",
      killSwitch: "engaged",
      academyOff: false,
    });
    expect(moduleVerdict(key, TENANT, read, c)).toBe(false);
    expect(c.log).not.toHaveBeenCalled();
    // Learned from the store answer: it holds through an outage for an academy with nothing known.
    expect(c.memory.killSwitch(key)).toBe("engaged");
    expect(moduleVerdict(key, OTHER, DOWN, c)).toBe(false);
  });

  it("a stored ON passes: the catalogue row alone, or an academy override ON", async () => {
    const key = overridableOnKey();
    const c = ctx();
    expect(moduleVerdict(key, TENANT, await readFlag(storeAnswer(key, NO_LAYERS)), c)).toBe(true);
    const on = await readFlag(storeAnswer(key, { ...NO_LAYERS, tenant: { [key]: true } }));
    expect(moduleVerdict(key, TENANT, on, c)).toBe(true);
    expect(c.log).not.toHaveBeenCalled();
  });

  it("an outage after the academy's OFF answers that OFF (last-known), logged as last_known", async () => {
    const key = overridableOnKey();
    const c = ctx("production");
    const off = await readFlag(storeAnswer(key, { ...NO_LAYERS, tenant: { [key]: false } }));
    expect(moduleVerdict(key, TENANT, off, c)).toBe(false);
    for (const outage of [DOWN, DEFAULTS]) {
      c.log.mockClear();
      expect(moduleVerdict(key, TENANT, outage, c)).toBe(false);
      expect(c.log).toHaveBeenCalledWith(
        expect.objectContaining({ answer: "last_known", on: false, module: key, tenantId: TENANT }),
      );
    }
  });

  it("an outage with nothing known answers the catalogue default, never an implicit OFF", () => {
    const key = overridableOnKey();
    for (const env of ENVS)
      for (const outage of [DOWN, DEFAULTS]) {
        const c = ctx(env);
        expect({ env, on: moduleVerdict(key, TENANT, outage, c) }).toEqual({
          env,
          on: catalogueDefault(key, env),
        });
        expect(c.log).toHaveBeenCalledWith(
          expect.objectContaining({ answer: "catalogue_default" }),
        );
      }
  });

  it("isolation: one academy's override OFF is never another academy's answer in an outage", async () => {
    const key = overridableOnKey();
    const c = ctx();
    const off = await readFlag(storeAnswer(key, { ...NO_LAYERS, tenant: { [key]: false } }));
    expect(moduleVerdict(key, TENANT, off, c)).toBe(false);
    expect(moduleVerdict(key, OTHER, DOWN, c)).toBe(true);
    expect(c.memory.get(OTHER, key)).toBeUndefined();
    expect(moduleVerdict(key, TENANT, DOWN, c)).toBe(false);
  });
});

/*
 * The verdict's reason (ACA-2889 follow-up, CTO 30 Nov): moduleDecision tells the academy's own
 * stored OFF ("academy_off", config's `academyOff` on a store answer) apart from an outage, an
 * unknown state, the kill switch and an OFF that is only a default. Messaging's automatic reply is
 * sent for "academy_off" alone, so each test below fails if that line is reverted.
 */
describe("moduleDecision: why the gate answered", () => {
  const ACADEMY_OFF: FlagReadResult = {
    ok: true,
    on: false,
    source: "store",
    killSwitch: "clear",
    academyOff: true,
  };

  it("the store's OFF with the academy's own stored OFF: academy_off", () => {
    expect(moduleDecision("messages", TENANT, ACADEMY_OFF, ctx())).toEqual({
      on: false,
      reason: "academy_off",
    });
  });

  it("a store OFF that is not the academy's own (a default, the business type): store", () => {
    expect(moduleDecision("messages", TENANT, STORE_OFF, ctx())).toEqual({
      on: false,
      reason: "store",
    });
    expect(
      moduleDecision("messages", TENANT, { ...ACADEMY_OFF, academyOff: false }, ctx()),
    ).toEqual({ on: false, reason: "store" });
  });

  it("a store ON is store, whatever academyOff says", () => {
    expect(moduleDecision("messages", TENANT, { ...ACADEMY_OFF, on: true }, ctx())).toEqual({
      on: true,
      reason: "store",
    });
  });

  it("the kill switch beats the academy's own OFF: kill_switch", () => {
    expect(
      moduleDecision("messages", TENANT, { ...ACADEMY_OFF, killSwitch: "engaged" }, ctx()),
    ).toEqual({ on: false, reason: "kill_switch" });
    expect(moduleDecision("messages", TENANT, KILLED_ON, ctx())).toEqual({
      on: false,
      reason: "kill_switch",
    });
  });

  it("config down after the academy's own OFF: last_known (an outage), never academy_off", () => {
    const c = ctx();
    moduleDecision("messages", TENANT, ACADEMY_OFF, c);
    expect(moduleDecision("messages", TENANT, DOWN, c)).toEqual({
      on: false,
      reason: "last_known",
    });
  });

  it("a defaults answer is never academy_off, even if it says so", () => {
    const lying: FlagReadResult = { ok: true, on: false, source: "defaults", academyOff: true };
    expect(moduleDecision("messages", TENANT, lying, ctx()).reason).toBe("when_unknown_closed");
    expect(moduleDecision("messages", TENANT, lying, cold()).reason).toBe("kill_switch");
    const key = optionalOnKey();
    expect(moduleDecision(key, TENANT, lying, ctx())).toEqual({
      on: true,
      reason: "catalogue_default",
    });
  });

  it("a core module: core, on, without a read", () => {
    const [core] = coreModules();
    if (!core) throw new Error("the map has no core module");
    expect(moduleDecision(core, TENANT, ACADEMY_OFF, ctx())).toEqual({ on: true, reason: "core" });
  });

  it("per academy: A's own OFF is never B's reason", () => {
    const c = ctx();
    expect(moduleDecision("messages", TENANT, ACADEMY_OFF, c).reason).toBe("academy_off");
    expect(moduleDecision("messages", OTHER, STORE_ON, c)).toEqual({ on: true, reason: "store" });
  });

  it("moduleVerdict is moduleDecision's answer", () => {
    for (const read of [ACADEMY_OFF, STORE_ON, STORE_OFF, KILLED_OFF, DEFAULTS, DOWN])
      expect(moduleVerdict("messages", TENANT, read, ctx())).toBe(
        moduleDecision("messages", TENANT, read, ctx()).on,
      );
  });

  it("readFlag keeps academyOff when config answers it, and adds nothing when it does not", async () => {
    expect(
      await readFlag(async () => ({
        on: false,
        source: "store",
        killSwitch: "clear",
        academyOff: true,
      })),
    ).toEqual(ACADEMY_OFF);
    expect(await readFlag(async () => ({ on: true, source: "store" }))).toEqual({
      ok: true,
      on: true,
      source: "store",
    });
  });
});

/*
 * ACA-2909: `academyOff` is required in a module flag answer. The answer types are written out
 * (they reach config's Encore response); the type checks below fail the typecheck, not the run,
 * when the field turns optional again, and the run checks prove every module answer reaches the
 * gate with the field set.
 */
describe("the module flag answer carries academyOff (ACA-2909)", () => {
  it("config's moduleFlag response is a ModuleFlagAnswer, field for field", () => {
    type Answered = Awaited<ReturnType<typeof config.moduleFlag>>;
    const same: [Answered] extends [ModuleFlagAnswer]
      ? [ModuleFlagAnswer] extends [Answered]
        ? true
        : never
      : never = true;
    expect(same).toBe(true);
  });

  it("a module answer without academyOff, or a capability answer with it, does not type", () => {
    // @ts-expect-error academyOff is required on a module answer
    const missing: ModuleFlagAnswer = { on: true, source: "store", killSwitch: "clear" };
    const capability: CapabilityFlagAnswer = {
      on: true,
      source: "store",
      // @ts-expect-error a capability has no academy-off reason
      academyOff: false,
    };
    // @ts-expect-error a module answer cannot pass for a capability answer by dropping a field
    const dropped: FlagAnswer = { on: true, source: "store", killSwitch: "clear" };
    expect([missing, capability, dropped]).toHaveLength(3);
  });

  it("storeAnswer keeps academyOff true and false, so the gate sees it on every module read", () => {
    const base = { on: false, source: "store", killSwitch: "clear" } as const;
    expect(storeReadResult({ ...base, academyOff: true })).toEqual({
      ok: true,
      ...base,
      academyOff: true,
    });
    expect(storeReadResult({ ...base, academyOff: false })).toEqual({
      ok: true,
      ...base,
      academyOff: false,
    });
  });

  it("an answer that arrives without academyOff still never reads as academy off", () => {
    // A stale config (a roll in progress) can answer without the field; the gate fails safe.
    const stale = {
      on: false,
      source: "store",
      killSwitch: "clear",
    } as unknown as ModuleFlagAnswer;
    const read = storeReadResult(stale);
    expect(moduleDecision("messages", TENANT, read, ctx())).toEqual({ on: false, reason: "store" });
  });

  it("a stored OFF read through readFlag is the reason academy_off", async () => {
    const read = await readFlag(
      storeAnswer("messages", { ...NO_LAYERS, tenant: { messages: false } }),
    );
    expect(read).toMatchObject({ ok: true, on: false, academyOff: true });
    expect(moduleDecision("messages", TENANT, read, ctx())).toEqual({
      on: false,
      reason: "academy_off",
    });
  });
});
