import type { AppEnv, ModuleKey } from "@academorix/api";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AuthData } from "./auth-data";
import { coreModules, FLAG_UNREADABLE_CODE, type FlagUnreadableSink } from "./flag-answer";
import {
  GENERIC_MODULE_OFF_CODE,
  makeModuleGate,
  makeMoneyGate,
  MODULE_OFF_CODE,
  type FlagRead,
} from "./module-gate";
import { outcomeOf } from "./testing";
import { TTL_MS } from "./type-gate";

/*
 * The shared server module gates end to end over a scripted config read (CTO ruling 30 Nov, 22d
 * round 3, ACA-2630): what makeModuleGate and makeMoneyGate refuse, what they never refuse, and
 * what they answer while config can't be read. The academy's own answer
 * (`requireModuleForAcademy`) needs no session, so each rule is shown without a request; the
 * signed-in path asks the same cache (services' own *-gate tests cover it through endpoints).
 */

const A = "ten_gaterulesa";
const B = "ten_gaterulesb";

class ConfigDown extends Error {
  override name = "ConfigDown";
}

type Answer = { on: boolean; source: "store" | "defaults" } | "down";

/** A config read scripted per academy and key; counts the calls. */
function scripted(initial: Record<string, Answer> = {}) {
  const answers = new Map<string, Answer>(Object.entries(initial));
  const calls: string[] = [];
  const read: FlagRead = async (_kind, key, authData?: AuthData) => {
    const tenant = authData?.tenantID ?? "";
    calls.push(`${tenant}:${key}`);
    const a = answers.get(`${tenant}:${key}`) ?? answers.get(`*:${key}`) ?? "down";
    if (a === "down") throw new ConfigDown();
    return a;
  };
  const set = (tenant: string, key: string, a: Answer) => answers.set(`${tenant}:${key}`, a);
  return { read, set, calls };
}

const STORE_OFF: Answer = { on: false, source: "store" };
const STORE_ON: Answer = { on: true, source: "store" };
/** What config's moduleFlag answers when its store can't be read: forced off. */
const DEFAULTS: Answer = { on: false, source: "defaults" };

function sink() {
  const log = vi.fn<FlagUnreadableSink["log"]>();
  return { sink: { log }, log };
}

/** "ok", or the refusal's stable code. */
const outcome = (p: Promise<void>): Promise<string> => outcomeOf(p);

/** Moves the clock past the 30-second answer cache, so the next ask reads config again. */
const pastTheCache = () => vi.setSystemTime(Date.now() + TTL_MS + 1);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
});
afterEach(() => {
  vi.useRealTimers();
});

const gateFor = (read: FlagRead, env: AppEnv = "production") => {
  const s = sink();
  return { gate: makeModuleGate(read, s.sink, () => env), ...s };
};

describe("makeModuleGate: core modules", () => {
  it("never refuses structure, staff or any core module, and never asks config", async () => {
    const cfg = scripted({ "*:structure": STORE_OFF, "*:staff": STORE_OFF });
    const { gate, log } = gateFor(cfg.read);
    for (const key of ["structure", "staff", ...coreModules()] satisfies ModuleKey[]) {
      expect({ key, r: await outcome(gate.requireModuleForAcademy(key, A)) }).toEqual({
        key,
        r: "ok",
      });
      // With no session the signed-in variant still answers on for a core module.
      expect({ key, r: await outcome(gate.requireModule(key, A)) }).toEqual({ key, r: "ok" });
      expect(await gate.moduleOn(key, A)).toBe(true);
      expect(await gate.moduleOnForAcademy(key, A)).toBe(true);
    }
    expect(cfg.calls).toEqual([]);
    expect(log).not.toHaveBeenCalled();
  });

  it("config down: a core module passes", async () => {
    const { gate } = gateFor(scripted().read);
    expect(await outcome(gate.requireModuleForAcademy("structure", A))).toBe("ok");
    expect(await outcome(gate.requireModuleForAcademy("staff", B))).toBe("ok");
  });
});

describe("makeModuleGate: optional modules", () => {
  it("a stored OFF refuses with module_off, naming the module", async () => {
    const cfg = scripted({ [`${A}:bookings`]: STORE_OFF });
    const { gate } = gateFor(cfg.read);
    expect(await outcome(gate.requireModuleForAcademy("bookings", A))).toBe(
      GENERIC_MODULE_OFF_CODE,
    );
    await expect(gate.requireModuleForAcademy("bookings", A)).rejects.toMatchObject({
      code: "failed_precondition",
      message: "The bookings module isn't switched on for this academy",
    });
  });

  it("a stored ON passes", async () => {
    const { gate } = gateFor(scripted({ [`${A}:bookings`]: STORE_ON }).read);
    expect(await outcome(gate.requireModuleForAcademy("bookings", A))).toBe("ok");
  });

  it("config down, nothing known: the catalogue default for the environment", async () => {
    // `bookings` is on by default everywhere; `community` is shipped off in production.
    const prod = gateFor(scripted().read, "production");
    expect(await outcome(prod.gate.requireModuleForAcademy("bookings", A))).toBe("ok");
    expect(await outcome(prod.gate.requireModuleForAcademy("community", A))).toBe(
      GENERIC_MODULE_OFF_CODE,
    );
    const dev = gateFor(scripted().read, "development");
    expect(await outcome(dev.gate.requireModuleForAcademy("community", A))).toBe("ok");
    expect(prod.log).toHaveBeenCalledWith({
      code: FLAG_UNREADABLE_CODE,
      module: "bookings",
      reason: "config_error",
      answer: "catalogue_default",
      on: true,
      tenantId: A,
      error: "ConfigDown",
    });
  });

  it("config serving defaults (its own forced off) is not a stored OFF", async () => {
    const { gate } = gateFor(scripted({ "*:bookings": DEFAULTS }).read);
    expect(await outcome(gate.requireModuleForAcademy("bookings", A))).toBe("ok");
  });

  it("config down after a stored answer: the last-known answer for that academy", async () => {
    const cfg = scripted({ [`${A}:bookings`]: STORE_OFF });
    const { gate } = gateFor(cfg.read);
    expect(await outcome(gate.requireModuleForAcademy("bookings", A))).toBe(
      GENERIC_MODULE_OFF_CODE,
    );
    cfg.set(A, "bookings", "down");
    pastTheCache();
    expect(await outcome(gate.requireModuleForAcademy("bookings", A))).toBe(
      GENERIC_MODULE_OFF_CODE,
    );
    cfg.set(A, "bookings", STORE_ON);
    pastTheCache();
    expect(await outcome(gate.requireModuleForAcademy("bookings", A))).toBe("ok");
    cfg.set(A, "bookings", DEFAULTS);
    pastTheCache();
    expect(await outcome(gate.requireModuleForAcademy("bookings", A))).toBe("ok");
  });

  it("the last-known answer is per academy: A's stored OFF never closes B", async () => {
    const cfg = scripted({ [`${A}:bookings`]: STORE_OFF });
    const { gate } = gateFor(cfg.read);
    expect(await outcome(gate.requireModuleForAcademy("bookings", A))).toBe(
      GENERIC_MODULE_OFF_CODE,
    );
    expect(await outcome(gate.requireModuleForAcademy("bookings", B))).toBe("ok");
    cfg.set(A, "bookings", "down");
    pastTheCache();
    expect(await outcome(gate.requireModuleForAcademy("bookings", A))).toBe(
      GENERIC_MODULE_OFF_CODE,
    );
    expect(await outcome(gate.requireModuleForAcademy("bookings", B))).toBe("ok");
  });

  it("two gates never share answers (each service keeps its own)", async () => {
    const cfg = scripted({ [`${A}:bookings`]: STORE_OFF });
    const one = gateFor(cfg.read);
    const two = gateFor(cfg.read);
    expect(await outcome(one.gate.requireModuleForAcademy("bookings", A))).toBe(
      GENERIC_MODULE_OFF_CODE,
    );
    cfg.set(A, "bookings", "down");
    expect(await outcome(two.gate.requireModuleForAcademy("bookings", A))).toBe("ok");
  });

  it("reset drops the last-known answers too", async () => {
    const cfg = scripted({ [`${A}:bookings`]: STORE_OFF });
    const { gate } = gateFor(cfg.read);
    expect(await outcome(gate.requireModuleForAcademy("bookings", A))).toBe(
      GENERIC_MODULE_OFF_CODE,
    );
    cfg.set(A, "bookings", "down");
    gate.reset();
    expect(await outcome(gate.requireModuleForAcademy("bookings", A))).toBe("ok");
  });

  it("refuses an optional module for a caller not signed in to the academy", async () => {
    const { gate } = gateFor(scripted({ "*:bookings": STORE_ON }).read);
    expect(await outcome(gate.requireModule("bookings", A))).toBe(GENERIC_MODULE_OFF_CODE);
  });
});

describe("makeMoneyGate", () => {
  const moneyFor = (read: FlagRead, env: AppEnv = "production") => {
    const s = sink();
    return { gate: makeMoneyGate(read, s.sink, () => env), ...s };
  };

  it("a stored OFF refuses with money_module_off", async () => {
    const { gate } = moneyFor(scripted({ [`${A}:payments`]: STORE_OFF }).read);
    expect(await outcome(gate.requireModuleForAcademy("payments", A))).toBe(MODULE_OFF_CODE);
  });

  it("config down, nothing known: payments and expenses answer their default (on)", async () => {
    const { gate } = moneyFor(scripted().read);
    expect(await outcome(gate.requireModuleForAcademy("payments", A))).toBe("ok");
    expect(await outcome(gate.requireModuleForAcademy("expenses", A))).toBe("ok");
  });

  it("config down after a stored OFF: still refused, for that academy only", async () => {
    const cfg = scripted({ [`${A}:payments`]: STORE_OFF });
    const { gate } = moneyFor(cfg.read);
    expect(await outcome(gate.requireModuleForAcademy("payments", A))).toBe(MODULE_OFF_CODE);
    cfg.set(A, "payments", "down");
    pastTheCache();
    expect(await outcome(gate.requireModuleForAcademy("payments", A))).toBe(MODULE_OFF_CODE);
    expect(await outcome(gate.requireModuleForAcademy("payments", B))).toBe("ok");
  });
});
