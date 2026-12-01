/**
 * The shared server module gates (module-gate.ts) end to end over a scripted config read, in plain
 * Vitest, including the academy's answer with its reason (`academyVerdict`, ACA-2889 follow-up).
 */
import type { AppEnv, ModuleKey } from "@academorix/api";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AuthData } from "../auth-data";
import {
  coreModules,
  FLAG_UNREADABLE_CODE,
  type FlagUnreadableSink,
  type ModuleFlagAnswer,
} from "../flag-answer";
import {
  FlagStoreUnreadable,
  GENERIC_MODULE_OFF_CODE,
  makeModuleGate,
  makeMoneyGate,
  MODULE_OFF_CODE,
  type FlagRead,
} from "../module-gate";
import { outcomeOf } from "../testing";
import { TTL_MS } from "../type-gate";

/*
 * The shared server module gates end to end over a scripted config read (CTO ruling 30 Nov, 22d
 * round 3, ACA-2630): what makeModuleGate and makeMoneyGate refuse, what they never refuse, and
 * what they answer while config can't be read. The academy's own answer
 * (`requireModuleForAcademy`) needs no session, so each rule is shown without a request; the
 * signed-in path asks the same cache (services' own *-gate tests cover it through endpoints).
 *
 * The global kill switch fails closed (CTO ruling 30 Nov, 22d round 4 fix): config's answer
 * carries it, and while config can't answer a gate that never read it refuses. So a test of what an
 * outage answers first lets the gate read the module once for another academy (`warmUp`), as a
 * running instance would have; the cold case has tests of its own.
 */

const A = "ten_gaterulesa";
const B = "ten_gaterulesb";

class ConfigDown extends Error {
  override name = "ConfigDown";
}

/** What a scripted read answers: a complete module answer (ACA-2909), or config being down. */
type Answer = ModuleFlagAnswer | "down";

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

const STORE_OFF: Answer = { on: false, source: "store", killSwitch: "clear", academyOff: false };
const STORE_ON: Answer = { on: true, source: "store", killSwitch: "clear", academyOff: false };
/** A stored global OFF over the academy's own ON: config's layering answers on. */
const KILLED_ON: Answer = {
  on: true,
  source: "store",
  killSwitch: "engaged",
  academyOff: false,
};
/** What config's moduleFlag answers when its store can't be read: forced off. */
const DEFAULTS: Answer = {
  on: false,
  source: "defaults",
  killSwitch: "unknown",
  academyOff: false,
};

/** The academy a warm-up reads for: never one a test asks about. */
const T = "ten_gaterulest";

/**
 * Lets the gate read each key once from the store (for T, kill switch clear), as a running
 * instance has: the switch is the platform's, so it then holds for every academy.
 */
async function warmUp(
  cfg: ReturnType<typeof scripted>,
  ask: (key: ModuleKey, tenantId: string) => Promise<boolean>,
  ...keys: ModuleKey[]
) {
  for (const key of keys) {
    cfg.set(T, key, STORE_ON);
    await ask(key, T);
  }
}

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
    // `bookings` is on by default everywhere; `wearables` is shipped off in production.
    const cfg = scripted();
    const prod = gateFor(cfg.read, "production");
    await warmUp(cfg, prod.gate.moduleOnForAcademy, "bookings", "wearables");
    expect(await outcome(prod.gate.requireModuleForAcademy("bookings", A))).toBe("ok");
    expect(await outcome(prod.gate.requireModuleForAcademy("wearables", A))).toBe(
      GENERIC_MODULE_OFF_CODE,
    );
    const dcfg = scripted();
    const dev = gateFor(dcfg.read, "development");
    await warmUp(dcfg, dev.gate.moduleOnForAcademy, "wearables");
    expect(await outcome(dev.gate.requireModuleForAcademy("wearables", A))).toBe("ok");
    expect(prod.log).toHaveBeenCalledWith({
      code: FLAG_UNREADABLE_CODE,
      module: "bookings",
      reason: "config_error",
      answer: "catalogue_default",
      on: true,
      tenantId: A,
      killSwitch: "clear",
      error: "ConfigDown",
    });
  });

  it("config serving defaults (its own forced off) is not a stored OFF", async () => {
    const cfg = scripted({ "*:bookings": DEFAULTS });
    const { gate } = gateFor(cfg.read);
    await warmUp(cfg, gate.moduleOnForAcademy, "bookings");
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
    await warmUp(cfg, two.gate.moduleOnForAcademy, "bookings");
    cfg.set(A, "bookings", "down");
    expect(await outcome(two.gate.requireModuleForAcademy("bookings", A))).toBe("ok");
  });

  it("reset drops the last-known answers and the kill switch too", async () => {
    const cfg = scripted({ [`${A}:bookings`]: STORE_OFF });
    const { gate, log } = gateFor(cfg.read);
    expect(await outcome(gate.requireModuleForAcademy("bookings", A))).toBe(
      GENERIC_MODULE_OFF_CODE,
    );
    cfg.set(A, "bookings", "down");
    gate.reset();
    // Nothing known any more, the kill switch included: fail closed.
    expect(await outcome(gate.requireModuleForAcademy("bookings", A))).toBe(
      GENERIC_MODULE_OFF_CODE,
    );
    expect(log).toHaveBeenLastCalledWith(
      expect.objectContaining({ answer: "kill_switch", killSwitch: "unknown" }),
    );
    gate.reset();
    await warmUp(cfg, gate.moduleOnForAcademy, "bookings");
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
    const cfg = scripted();
    const { gate } = moneyFor(cfg.read);
    await warmUp(
      cfg,
      (key, tenantId) =>
        key === "payments" || key === "expenses"
          ? gate.moduleOnForAcademy(key, tenantId)
          : Promise.resolve(true),
      "payments",
      "expenses",
    );
    expect(await outcome(gate.requireModuleForAcademy("payments", A))).toBe("ok");
    expect(await outcome(gate.requireModuleForAcademy("expenses", A))).toBe("ok");
  });

  it("a stored global OFF refuses with money_module_off, a tenant ON included", async () => {
    const { gate } = moneyFor(scripted({ [`${A}:payments`]: KILLED_ON }).read);
    expect(await outcome(gate.requireModuleForAcademy("payments", A))).toBe(MODULE_OFF_CODE);
  });

  it("config down on a cold gate (kill switch never read): money_module_off", async () => {
    const { gate, log } = moneyFor(scripted().read);
    expect(await outcome(gate.requireModuleForAcademy("payments", A))).toBe(MODULE_OFF_CODE);
    expect(await outcome(gate.requireModuleForAcademy("expenses", A))).toBe(MODULE_OFF_CODE);
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({ module: "payments", answer: "kill_switch", killSwitch: "unknown" }),
    );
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

/*
 * The two `own` gates (comms/messaging and comms/community `gate.ts`, CTO ruling 30 Nov, 22d
 * round 4) answer through makeModuleGate with their own key: the same rules, never a copy. Both
 * are optional, so a stored OFF refuses, and both are `whenUnknown: "closed"` (22d round 4 fix):
 * with config down and nothing known for the academy, both refuse in every environment. A
 * last-known answer still holds (only an unknown state closes).
 */
describe("the own gates: messages and community", () => {
  const OWN = ["messages", "community"] satisfies ModuleKey[];

  it("a stored OFF refuses with module_off; a stored ON passes", async () => {
    for (const key of OWN) {
      const cfg = scripted({ [`${A}:${key}`]: STORE_OFF, [`${B}:${key}`]: STORE_ON });
      const { gate } = gateFor(cfg.read);
      expect({ key, r: await outcome(gate.requireModuleForAcademy(key, A)) }).toEqual({
        key,
        r: GENERIC_MODULE_OFF_CODE,
      });
      expect({ key, r: await outcome(gate.requireModuleForAcademy(key, B)) }).toEqual({
        key,
        r: "ok",
      });
    }
  });

  it("config down, nothing known: refused in every environment, whatever the default", async () => {
    for (const env of ["production", "staging", "development"] satisfies AppEnv[])
      for (const key of OWN) {
        const cfg = scripted();
        const { gate, log } = gateFor(cfg.read, env);
        await warmUp(cfg, gate.moduleOnForAcademy, key);
        expect({ env, key, on: await gate.moduleOnForAcademy(key, A) }).toEqual({
          env,
          key,
          on: false,
        });
        expect(log).toHaveBeenCalledWith({
          code: FLAG_UNREADABLE_CODE,
          module: key,
          reason: "config_error",
          answer: "when_unknown_closed",
          on: false,
          tenantId: A,
          killSwitch: "clear",
          error: "ConfigDown",
        });
      }
  });

  it("config serving defaults (its own forced off), nothing known: refused too", async () => {
    for (const key of OWN) {
      const cfg = scripted({ [`*:${key}`]: DEFAULTS });
      const { gate } = gateFor(cfg.read, "development");
      await warmUp(cfg, gate.moduleOnForAcademy, key);
      expect({ key, on: await gate.moduleOnForAcademy(key, A) }).toEqual({ key, on: false });
    }
  });

  it("an ordinary module in the same outage answers its default (only the closed ones refuse)", async () => {
    const cfg = scripted();
    const { gate } = gateFor(cfg.read, "production");
    await warmUp(cfg, gate.moduleOnForAcademy, "bookings", "messages");
    expect(await gate.moduleOnForAcademy("bookings", A)).toBe(true);
    expect(await gate.moduleOnForAcademy("messages", A)).toBe(false);
  });

  it("config down after a stored answer: that academy's last-known answer, never another's", async () => {
    for (const key of OWN) {
      const cfg = scripted({ [`${A}:${key}`]: STORE_OFF, [`${B}:${key}`]: STORE_ON });
      const { gate } = gateFor(cfg.read, "development");
      expect(await gate.moduleOnForAcademy(key, A)).toBe(false);
      expect(await gate.moduleOnForAcademy(key, B)).toBe(true);
      cfg.set(A, key, "down");
      cfg.set(B, key, DEFAULTS);
      pastTheCache();
      // A's stored OFF holds through the outage although the default (development) is on ...
      expect({ key, on: await gate.moduleOnForAcademy(key, A) }).toEqual({ key, on: false });
      // ... B's last-known ON is followed (only an unknown state closes) ...
      expect({ key, on: await gate.moduleOnForAcademy(key, B) }).toEqual({ key, on: true });
      // ... and an academy never seen is closed, never A's or B's answer.
      const c = "ten_gaterulesc";
      expect({ key, on: await gate.moduleOnForAcademy(key, c) }).toEqual({ key, on: false });
    }
  });

  it("a stored ON for community holds through an outage in production", async () => {
    const cfg = scripted({ [`${A}:community`]: STORE_ON });
    const { gate } = gateFor(cfg.read, "production");
    expect(await gate.moduleOnForAcademy("community", A)).toBe(true);
    cfg.set(A, "community", "down");
    pastTheCache();
    expect(await gate.moduleOnForAcademy("community", A)).toBe(true);
    // Another academy, never seen: closed.
    expect(await gate.moduleOnForAcademy("community", B)).toBe(false);
  });

  it("a fallback answer is cached like any other: up to 30 s after config recovers", async () => {
    const cfg = scripted();
    const { gate } = gateFor(cfg.read, "development");
    await warmUp(cfg, gate.moduleOnForAcademy, "bookings");
    expect(await gate.moduleOnForAcademy("bookings", A)).toBe(true);
    cfg.set(A, "bookings", STORE_OFF);
    vi.setSystemTime(Date.now() + TTL_MS - 1);
    expect(await gate.moduleOnForAcademy("bookings", A)).toBe(true);
    vi.setSystemTime(Date.now() + 2);
    expect(await gate.moduleOnForAcademy("bookings", A)).toBe(false);
  });
});

/*
 * The global kill switch (CTO ruling 30 Nov, 22d round 4 fix) fails closed for every module but
 * a core one: a stored global OFF refuses every academy (a tenant ON included), and while config
 * can't answer, a switch last known engaged or never read on this instance refuses.
 */
describe("makeModuleGate: the global kill switch", () => {
  const optional = [
    "bookings",
    "competition",
    "messages",
    "community",
    "marketing",
  ] satisfies ModuleKey[];

  it("a stored global OFF refuses every module, a tenant ON included", async () => {
    for (const key of optional) {
      const cfg = scripted({ [`*:${key}`]: KILLED_ON });
      const { gate } = gateFor(cfg.read, "development");
      expect({ key, r: await outcome(gate.requireModuleForAcademy(key, A)) }).toEqual({
        key,
        r: GENERIC_MODULE_OFF_CODE,
      });
      expect({ key, r: await outcome(gate.requireModuleForAcademy(key, B)) }).toEqual({
        key,
        r: GENERIC_MODULE_OFF_CODE,
      });
    }
  });

  it("an outage after the kill switch: still refused, a last-known ON included", async () => {
    for (const key of optional) {
      const cfg = scripted({ [`${A}:${key}`]: STORE_ON, [`${B}:${key}`]: KILLED_ON });
      const { gate } = gateFor(cfg.read, "development");
      expect(await gate.moduleOnForAcademy(key, A)).toBe(true);
      expect(await gate.moduleOnForAcademy(key, B)).toBe(false);
      cfg.set(A, key, "down");
      pastTheCache();
      expect({ key, on: await gate.moduleOnForAcademy(key, A) }).toEqual({ key, on: false });
      expect({ key, on: await gate.moduleOnForAcademy(key, "ten_gaterulesc") }).toEqual({
        key,
        on: false,
      });
    }
  });

  it("unreadable on a cold gate: every module refused, core ones excepted", async () => {
    for (const read of [scripted().read, scripted({ "*:bookings": DEFAULTS }).read]) {
      const { gate } = gateFor(read, "development");
      for (const key of optional)
        expect({ key, r: await outcome(gate.requireModuleForAcademy(key, A)) }).toEqual({
          key,
          r: GENERIC_MODULE_OFF_CODE,
        });
      expect(await outcome(gate.requireModuleForAcademy("structure", A))).toBe("ok");
    }
  });

  it("released (the store says clear again): the module answers the store", async () => {
    const cfg = scripted({ [`${A}:bookings`]: KILLED_ON });
    const { gate } = gateFor(cfg.read);
    expect(await gate.moduleOnForAcademy("bookings", A)).toBe(false);
    cfg.set(A, "bookings", STORE_ON);
    pastTheCache();
    expect(await gate.moduleOnForAcademy("bookings", A)).toBe(true);
  });

  it("a fresh read answers off under the kill switch (nothing is copied)", async () => {
    const cfg = scripted({ [`${A}:community`]: KILLED_ON });
    const { gate } = gateFor(cfg.read);
    expect(await gate.moduleOnForAcademy("community", A, { fresh: true })).toBe(false);
    // And remembers it: an outage after it stays closed.
    cfg.set(A, "community", "down");
    pastTheCache();
    expect(await gate.moduleOnForAcademy("community", A)).toBe(false);
  });
});

describe("makeModuleGate: a fresh read (community's switch-off purge and facts copy)", () => {
  it("skips the cached answer and answers the store", async () => {
    const cfg = scripted({ [`${A}:community`]: STORE_ON });
    const { gate } = gateFor(cfg.read);
    expect(await gate.moduleOnForAcademy("community", A)).toBe(true);
    cfg.set(A, "community", STORE_OFF);
    expect(await gate.moduleOnForAcademy("community", A)).toBe(true);
    expect(await gate.moduleOnForAcademy("community", A, { fresh: true })).toBe(false);
    // The fresh answer replaces the cached one.
    expect(await gate.moduleOnForAcademy("community", A)).toBe(false);
  });

  it("throws while config serves the catalogue only, never answering a fallback", async () => {
    const cfg = scripted({ [`${A}:community`]: STORE_OFF });
    const { gate, log } = gateFor(cfg.read, "development");
    expect(await gate.moduleOnForAcademy("community", A)).toBe(false);
    cfg.set(A, "community", DEFAULTS);
    await expect(gate.moduleOnForAcademy("community", A, { fresh: true })).rejects.toBeInstanceOf(
      FlagStoreUnreadable,
    );
    // Nothing known for B: the default (on in development) is not an answer either.
    cfg.set(B, "community", DEFAULTS);
    await expect(gate.moduleOnForAcademy("community", B, { fresh: true })).rejects.toThrow(
      "the community flag could not be read from the store",
    );
    expect(log).not.toHaveBeenCalled();
  });

  it("passes a failed config call on, never reading it as off or as the last-known answer", async () => {
    const cfg = scripted({ [`${A}:community`]: STORE_ON });
    const { gate } = gateFor(cfg.read);
    expect(await gate.moduleOnForAcademy("community", A)).toBe(true);
    cfg.set(A, "community", "down");
    await expect(gate.moduleOnForAcademy("community", A, { fresh: true })).rejects.toBeInstanceOf(
      ConfigDown,
    );
  });

  it("a fresh store answer is remembered: an outage after it answers that", async () => {
    const cfg = scripted({ [`${A}:community`]: STORE_ON });
    const { gate } = gateFor(cfg.read, "development");
    expect(await gate.moduleOnForAcademy("community", A)).toBe(true);
    cfg.set(A, "community", STORE_OFF);
    expect(await gate.moduleOnForAcademy("community", A, { fresh: true })).toBe(false);
    cfg.set(A, "community", "down");
    pastTheCache();
    expect(await gate.moduleOnForAcademy("community", A)).toBe(false);
  });

  it("a core module is on without a read", async () => {
    const cfg = scripted({ "*:structure": STORE_OFF });
    const { gate } = gateFor(cfg.read);
    expect(await gate.moduleOnForAcademy("structure", A, { fresh: true })).toBe(true);
    expect(cfg.calls).toEqual([]);
  });
});

describe("makeModuleGate: forgetTenant", () => {
  it("drops one academy's cached answers and keeps every other academy's", async () => {
    const cfg = scripted({ [`${A}:community`]: STORE_ON, [`${B}:community`]: STORE_ON });
    const { gate } = gateFor(cfg.read);
    expect(await gate.moduleOnForAcademy("community", A)).toBe(true);
    expect(await gate.moduleOnForAcademy("community", B)).toBe(true);
    cfg.set(A, "community", STORE_OFF);
    cfg.set(B, "community", STORE_OFF);
    gate.forgetTenant(A);
    expect(await gate.moduleOnForAcademy("community", A)).toBe(false);
    // B's 30-second answer stands until it runs out.
    expect(await gate.moduleOnForAcademy("community", B)).toBe(true);
    expect(cfg.calls).toEqual([`${A}:community`, `${B}:community`, `${A}:community`]);
  });

  it("keeps the academy's last-known answer (the store's own)", async () => {
    const cfg = scripted({ [`${A}:community`]: STORE_OFF });
    const { gate } = gateFor(cfg.read, "development");
    expect(await gate.moduleOnForAcademy("community", A)).toBe(false);
    cfg.set(A, "community", "down");
    gate.forgetTenant(A);
    expect(await gate.moduleOnForAcademy("community", A)).toBe(false);
  });

  it("an academy whose id another's starts with keeps its answers", async () => {
    const short = "ten_gaterules";
    const long = "ten_gaterulesx";
    const cfg = scripted({ [`${short}:community`]: STORE_ON, [`${long}:community`]: STORE_ON });
    const { gate } = gateFor(cfg.read);
    expect(await gate.moduleOnForAcademy("community", short)).toBe(true);
    expect(await gate.moduleOnForAcademy("community", long)).toBe(true);
    cfg.set(short, "community", STORE_OFF);
    cfg.set(long, "community", STORE_OFF);
    gate.forgetTenant(short);
    expect(await gate.moduleOnForAcademy("community", short)).toBe(false);
    // The longer id's 30-second answer stands: only `short`'s own entries went.
    expect(await gate.moduleOnForAcademy("community", long)).toBe(true);
  });

  it("an empty academy id forgets nothing", async () => {
    const cfg = scripted({ [`${A}:community`]: STORE_ON });
    const { gate } = gateFor(cfg.read);
    expect(await gate.moduleOnForAcademy("community", A)).toBe(true);
    gate.forgetTenant("");
    expect(await gate.moduleOnForAcademy("community", A)).toBe(true);
    expect(cfg.calls).toEqual([`${A}:community`]);
  });
});

/*
 * The academy's answer with its reason (ACA-2889 follow-up): `academyVerdict` answers through the
 * same cache as `moduleOnForAcademy`, and says "academy_off" only for the academy's own stored OFF
 * the store answered now; an outage, the kill switch or a cold instance never read as that.
 */
describe("makeModuleGate: academyVerdict", () => {
  const ACADEMY_OFF: Answer = { on: false, source: "store", killSwitch: "clear", academyOff: true };

  it("the academy's own stored OFF: academy_off, the same answer moduleOnForAcademy gives", async () => {
    const cfg = scripted({ [`${A}:messages`]: ACADEMY_OFF });
    const { gate } = gateFor(cfg.read);
    expect(await gate.academyVerdict("messages", A)).toEqual({ on: false, reason: "academy_off" });
    expect(await gate.moduleOnForAcademy("messages", A)).toBe(false);
    // One read: the second answer came from the cache.
    expect(cfg.calls).toEqual([`${A}:messages`]);
  });

  it("a cached answer keeps its reason for 30 seconds, then config is asked again", async () => {
    const cfg = scripted({ [`${A}:messages`]: ACADEMY_OFF });
    const { gate } = gateFor(cfg.read);
    await gate.academyVerdict("messages", A);
    cfg.set(A, "messages", STORE_ON);
    expect((await gate.academyVerdict("messages", A)).reason).toBe("academy_off");
    pastTheCache();
    expect(await gate.academyVerdict("messages", A)).toEqual({ on: true, reason: "store" });
  });

  it("the kill switch over the academy's own OFF: kill_switch", async () => {
    const cfg = scripted({
      [`${A}:messages`]: { on: false, source: "store", killSwitch: "engaged", academyOff: true },
    });
    const { gate } = gateFor(cfg.read);
    expect(await gate.academyVerdict("messages", A)).toEqual({ on: false, reason: "kill_switch" });
  });

  it("config down after the academy's own OFF: last_known, never academy_off", async () => {
    const cfg = scripted({ [`${A}:messages`]: ACADEMY_OFF });
    const { gate } = gateFor(cfg.read);
    await gate.academyVerdict("messages", A);
    cfg.set(A, "messages", "down");
    pastTheCache();
    expect(await gate.academyVerdict("messages", A)).toEqual({ on: false, reason: "last_known" });
  });

  it("config serving defaults on a cold gate: kill_switch (fails closed), never academy_off", async () => {
    const cfg = scripted({ [`${A}:messages`]: { ...DEFAULTS, academyOff: true } });
    const { gate } = gateFor(cfg.read);
    expect(await gate.academyVerdict("messages", A)).toEqual({ on: false, reason: "kill_switch" });
  });

  it("per academy: A's academy_off is never B's answer", async () => {
    const cfg = scripted({ [`${A}:messages`]: ACADEMY_OFF, [`${B}:messages`]: STORE_ON });
    const { gate } = gateFor(cfg.read);
    expect((await gate.academyVerdict("messages", A)).reason).toBe("academy_off");
    expect(await gate.academyVerdict("messages", B)).toEqual({ on: true, reason: "store" });
  });

  it("a core module: core, without a read", async () => {
    const cfg = scripted();
    const { gate } = gateFor(cfg.read);
    const [core] = coreModules();
    if (!core) throw new Error("the map has no core module");
    expect(await gate.academyVerdict(core, A)).toEqual({ on: true, reason: "core" });
    expect(cfg.calls).toEqual([]);
  });
});
