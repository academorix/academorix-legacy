import { FLAG_CATALOGUE, MODULE_FLAGS, MODULE_KEYS, MODULE_SERVER_GATES } from "@academorix/api";
import { describe, expect, it, vi } from "vitest";

import {
  coreModules,
  FLAG_UNREADABLE_CODE,
  flagVerdict,
  isCoreModule,
  readFlag,
  type FlagUnreadableSink,
} from "./flag-answer";

/*
 * The flag gate's verdict (CTO ruling D2 (a), ACA-2630). A gated module is on only when config
 * answers from its store; a `core` module (on everywhere, never switched off per academy) takes its
 * catalogue default while config can't answer, and says so in one `module_flag_unreadable` line.
 * An operator's global override off (the store answering false) closes a core module like any.
 */

const TENANT = "ten_flaggate";

function watch() {
  const log = vi.fn<FlagUnreadableSink["log"]>();
  return { sink: { log }, log };
}

class ConfigDown extends Error {
  override name = "ConfigDown";
}

/** A gated module that is not core (a feature an academy can switch off). */
const featureKey = () => {
  const k = MODULE_KEYS.find((key) => {
    const row = MODULE_SERVER_GATES[key];
    return row.gate === "server" && !isCoreModule(key);
  });
  if (!k) throw new Error("the map has no non-core server module");
  return k;
};

describe("flagVerdict", () => {
  it("answers the store for every module, core or not, and logs nothing", () => {
    const { sink, log } = watch();
    for (const key of ["athletes", "safeguarding", featureKey()]) {
      expect(flagVerdict(key, TENANT, { ok: true, on: true, source: "store" }, sink)).toBe(true);
      expect(flagVerdict(key, TENANT, { ok: true, on: false, source: "store" }, sink)).toBe(false);
    }
    expect(log).not.toHaveBeenCalled();
  });

  it("keeps a feature module off while config serves defaults or is unreachable (fail closed)", () => {
    const { sink, log } = watch();
    const key = featureKey();
    expect(flagVerdict(key, TENANT, { ok: true, on: true, source: "defaults" }, sink)).toBe(false);
    expect(flagVerdict(key, TENANT, { ok: false, error: new ConfigDown() }, sink)).toBe(false);
    expect(log).not.toHaveBeenCalled();
  });

  it("gives a core module its default while config serves defaults, and logs the decision", () => {
    const { sink, log } = watch();
    expect(flagVerdict("pickup", TENANT, { ok: true, on: true, source: "defaults" }, sink)).toBe(
      true,
    );
    expect(log).toHaveBeenCalledWith({
      code: FLAG_UNREADABLE_CODE,
      module: "pickup",
      reason: "defaults",
      tenantId: TENANT,
    });
  });

  it("opens a core module while config is unreachable, naming the error's class only", () => {
    const { sink, log } = watch();
    expect(
      flagVerdict("emergency", TENANT, { ok: false, error: new ConfigDown("x@y") }, sink),
    ).toBe(true);
    expect(log).toHaveBeenCalledWith({
      code: FLAG_UNREADABLE_CODE,
      module: "emergency",
      reason: "config_error",
      tenantId: TENANT,
      error: "ConfigDown",
    });
    expect(JSON.stringify(log.mock.calls)).not.toContain("x@y");
  });

  it("a capability or unknown key is never core", () => {
    const { sink } = watch();
    expect(isCoreModule("frontDesk.mobilePayments")).toBe(false);
    expect(isCoreModule("nothing")).toBe(false);
    expect(
      flagVerdict("frontDesk.mobilePayments", TENANT, { ok: false, error: new ConfigDown() }, sink),
    ).toBe(false);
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

describe("core modules", () => {
  it("are exactly the server rows that say core", () => {
    const fromMap = MODULE_KEYS.filter((k) => {
      const row = MODULE_SERVER_GATES[k];
      return row.gate === "server" && "core" in row;
    }).sort();
    expect(coreModules()).toEqual(fromMap);
    expect(coreModules().length).toBeGreaterThan(20);
  });

  it("each is on by default in every environment and refuses an academy or member override", () => {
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
