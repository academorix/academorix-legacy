/**
 * The server's shared module gates (generic, money, business type): cached answers per tenant,
 * user and flag, and the academy's answer with its reason (`academyVerdict`, ACA-2889 follow-up).
 */
import { warn } from "encore.dev/log";
import { getAuthData } from "~encore/auth";

import type { AppEnv, ModuleKey, TypeGatedModule } from "@academorix/api";

import type { AuthData } from "./auth-data";
import { can } from "./authz";
import { envConfig } from "./env-config";
import { coded } from "./errors";
import {
  catalogueEnv,
  isCoreModule,
  LastKnown,
  moduleDecision,
  readFlag,
  storeAnswer,
  type FlagUnreadableSink,
  type KillSwitch,
  type ModuleVerdict,
} from "./flag-answer";
import { authAs } from "./synthetic-auth";
import { MAX_ENTRIES, TTL_MS, typeAnswers, type FailOpenSink, type TypeRead } from "./type-gate";

/*
 * The server's module gates (owner decision D2, ACA-2011; ACA-2235; ACA-2583; ACA-2630). A module
 * switched off for an academy (catalogue default for the environment, then the operator's global,
 * tenant and user overrides: the same answer the clients get as Member Config) is refused by the
 * server too, whatever a client shows. Every gated endpoint refuses with `failed_precondition` and
 * one stable code while the module is off for the caller's academy. The answer is the server's own
 * flag state, read with the request's AuthData and kept 30 seconds per tenant, user and flag.
 * The rules (CTO ruling 30 Nov, 22d round 3; ./flag-answer.ts):
 *
 *   1. A `core` module (flags.gates.ts `core`: structure, staff, athletes…) is never refused and
 *      config is not asked; config itself refuses an academy's or a member's override of it.
 *   2. Every other module answers config's store; a stored OFF refuses with the gate's code.
 *   3. While config can't answer from its store (`source: "defaults"`, or the call threw), the
 *      gate answers the last value the store gave for that academy and module, then the catalogue
 *      default for the environment, never an implicit OFF, and logs one `module_flag_unreadable`
 *      warn line per decision. The last-known answers are per academy, bounded, never shared.
 *      A fallback answer is cached like any other, so it can last up to 30 s after config
 *      recovers (accepted by the CTO, 30 Nov, 22d round 4).
 *   4. The global kill switch fails closed for every module but a core one: a stored global OFF
 *      refuses every academy, and while config can't answer, a kill switch last known engaged or
 *      never known on this instance refuses too (CTO ruling 30 Nov, 22d round 4 fix).
 *   5. With nothing known for the academy, a `whenUnknown: "closed"` module (messages, community)
 *      refuses instead of answering its catalogue default (flags.gates.ts, same ruling).
 *
 * Two gates share the cache and the read:
 *
 *   makeModuleGate   the generic gate (ACA-2583): `requireModule("<key>", tenantId)` refuses with
 *                    `module_off`; `requireModuleForAcademy` answers for a public endpoint (no
 *                    member signed in) with the academy's own answer; `academyVerdict` is that
 *                    answer with its reason (flag-answer.ts ModuleVerdict: an academy's own stored
 *                    OFF tells apart from an outage, an unknown state or the kill switch;
 *                    messaging's automatic reply, ACA-2889 follow-up). The key is a string literal
 *                    at every call site: packages/academorix/cli/src/core/scripts/check/module-gates.script.mjs reads them against
 *                    MODULE_SERVER_GATES (packages/academorix/api/src/core/flags.gates.ts). The two
 *                    `own` gates (comms/messaging and comms/community `gate.ts`, 22d round 4)
 *                    answer through it too and keep their own refusal codes; community's
 *                    switch-off purge asks the store itself (`{ fresh: true }`), which throws
 *                    rather than answer a fallback.
 *   makeMoneyGate    the money pilot gate (ACA-2235): `payments` and `expenses` refuse with
 *                    `money_module_off` (a stable code is never renamed). D2 switched both off
 *                    for the Oryx pilot; both are on again by default since the owner's "all on
 *                    now" (28 Nov 2026, FIG-88), and an operator can still switch one off per
 *                    academy.
 *
 * A third gate reads no flag at all: makeTypeGate (CTO ruling 2, ACA-2583) refuses `medical`,
 * `medicalRecords` and `frontDesk` (TYPE_GATED_MODULES) for an academy whose business type leaves
 * them out, unless an operator added the module to the type for the academy. Its answer is
 * tenancy's (the type and the added list), never config's, so a config outage never changes a
 * medical read. An unknown type (no academy row, tenancy unreachable) fails open and is reported
 * as one `module_type_unknown` warn line per decision (./type-gate.ts).
 *
 * The caller passes the config client's read itself: Encore attributes a `~encore/clients` call
 * to the service whose code makes it, so a lib module can't hold one. Each service keeps a
 * one-line `gate.ts`. Only exposed endpoints are gated. Internal ones stay ungated on purpose
 * (privacy rights, retention, jobs, the demo world's internal writers and other services' reads),
 * with one exception: the guest invoice creates (V21, ACA-1712, CTO 26 Nov) are internal but ARE an
 * order and an online card payment for an outside hirer, so they refuse while `payments` is off. The
 * signed-in variant asks with the caller's AuthData (`requireModule`); the public hire page has no
 * session, so it asks for the academy's own answer (`requireModuleForAcademy`), read with a fresh
 * synthetic member who holds no override, the way messaging answers for its subscriptions.
 *
 * In use at the pilot and never gated by the money gate: invoices (issue, record a payment, void,
 * remind), pay-as-you-go rates and the price book, memberships, the front desk's day pass and till
 * (they call commerce's internal desk endpoints), and the desk's reading of its orders (below).
 */

/** The modules the money gate answers for. */
export type MoneyModule = "payments" | "expenses";

export const MODULE_OFF_CODE = "money_module_off";

/** The generic gate's code (ACA-2583). */
export const GENERIC_MODULE_OFF_CODE = "module_off";

/** A read from the store itself (`{ fresh: true }`) found config serving the catalogue only. */
export class FlagStoreUnreadable extends Error {
  override name = "FlagStoreUnreadable";

  constructor(key: string) {
    super(`the ${key} flag could not be read from the store`);
  }
}

const OFF_MESSAGE: Record<MoneyModule, string> = {
  payments: "Orders and refunds aren't switched on for this academy",
  expenses: "Expenses aren't switched on for this academy",
};

/** The generic gate's message: the module key, for the next reader of a log line. */
export const moduleOffMessage = (key: ModuleKey) =>
  `The ${key} module isn't switched on for this academy`;

/** The cache key: one answer per tenant, user and flag. Exported for the gate tests. */
export const gateKey = (tenantId: string, userId: string, key: string) =>
  `${tenantId}\u0000${userId}\u0000${key}`;

/** The user part of the key for an academy's own answer (no member's override). */
const ACADEMY = "academy";

/**
 * One flag read, as the service's own `config` client answers it. `authData`, when given, is the
 * identity to read as (an academy's own answer for a public endpoint); else the request's own.
 */
export type FlagRead = (
  kind: "module" | "capability",
  key: string,
  authData?: AuthData,
) => Promise<{
  on: boolean;
  source: "store" | "defaults";
  killSwitch?: KillSwitch;
  academyOff?: boolean;
}>;

function signedIn(tenantId: string): AuthData | null {
  const a = getAuthData() as AuthData | null;
  return a && a.tenantID === tenantId ? a : null;
}

/** Where a gate reports an answer given without the store: one warn line per decision. */
export const flagUnreadableSink: FlagUnreadableSink = {
  log: (line) =>
    warn("module gate: config unreadable, the module answers its last-known or default", line),
};

/** The catalogue environment of this Encore environment (local and `encore test`: development). */
export const gateEnv = (): AppEnv => catalogueEnv(envConfig().name);

/**
 * The cached read both gates use: a core module is on without a read; any other module answers
 * the store, else its last-known answer for the academy, else its catalogue default.
 */
function flagCache(read: FlagRead, sink: FlagUnreadableSink, env: () => AppEnv) {
  // One answer per key with its reason (a capability has none: it is not a module).
  const cache = new Map<
    string,
    { on: boolean; reason: ModuleVerdict["reason"] | null; at: number }
  >();
  // The store's last answer per academy and module (bounded, keyed by academy): the fallback
  // while config can't be read. Kept apart from the 30-second cache, which is per member.
  const memory = new LastKnown();

  async function ask(
    cacheKey: string,
    tenantId: string,
    kind: "module" | "capability",
    flag: string,
    authData?: AuthData,
  ): Promise<boolean> {
    // Rule 1: a core module is never refused, so config is not asked.
    if (kind === "module" && isCoreModule(flag)) return true;
    if (kind === "module") return (await decide(cacheKey, tenantId, flag, authData)).on;
    const hit = cache.get(cacheKey);
    if (hit && Date.now() - hit.at < TTL_MS) return hit.on;
    // A capability (the desk's mobile payments) stays fail closed.
    const r = await readFlag(() => read(kind, flag, authData));
    const on = r.ok && r.source === "store" && r.on;
    keep(cacheKey, on, null);
    return on;
  }

  /**
   * A module's answer with its reason, cached like any answer. Rules 2 and 3: the store decides;
   * while it can't, the last-known answer, then the catalogue default (flag-answer.ts).
   */
  async function decide(
    cacheKey: string,
    tenantId: string,
    flag: string,
    authData?: AuthData,
  ): Promise<ModuleVerdict> {
    // Rule 1: a core module is never refused, so config is not asked.
    if (isCoreModule(flag)) return { on: true, reason: "core" };
    const hit = cache.get(cacheKey);
    if (hit && hit.reason !== null && Date.now() - hit.at < TTL_MS)
      return { on: hit.on, reason: hit.reason };
    const r = await readFlag(() => read("module", flag, authData));
    const verdict = moduleDecision(flag, tenantId, r, { memory, env: env(), sink });
    keep(cacheKey, verdict.on, verdict.reason);
    return verdict;
  }

  /** Keeps one answer for 30 seconds; past the bound the oldest entry goes first. */
  function keep(cacheKey: string, on: boolean, reason: ModuleVerdict["reason"] | null): void {
    cache.set(cacheKey, { on, reason, at: Date.now() });
    if (cache.size > MAX_ENTRIES) {
      const oldest = cache.keys().next();
      if (!oldest.done) cache.delete(oldest.value);
    }
  }

  /**
   * The store's own answer for a module: never the 30-second cache, the last-known answer or the
   * catalogue default. For a decision that deletes something (community's switch-off purge):
   * while config can't answer from its store (the call threw, or it served the catalogue only)
   * this throws, so the caller tries again instead of taking a fallback for the academy's state.
   * A core module is on without a read (rule 1). The answer refreshes the cache and the
   * last-known memory like any store answer.
   */
  async function askStore(
    cacheKey: string,
    tenantId: string,
    flag: string,
    authData?: AuthData,
  ): Promise<boolean> {
    if (isCoreModule(flag)) return true;
    const r = await read("module", flag, authData);
    if (r.source !== "store") throw new FlagStoreUnreadable(flag);
    // The store's answer with its kill switch (rule 4: an engaged one answers off).
    const verdict = moduleDecision(flag, tenantId, storeAnswer(r), { memory, env: env(), sink });
    keep(cacheKey, verdict.on, verdict.reason);
    return verdict.on;
  }

  /**
   * Drops one academy's 30-second answers (every member's and its own), so the next ask reads
   * config again. Its last-known answers stay: they are the store's own.
   */
  function forget(tenantId: string): void {
    if (!tenantId) return;
    const prefix = `${tenantId}\u0000`;
    for (const k of cache.keys()) if (k.startsWith(prefix)) cache.delete(k);
  }

  /** Is the module on for the signed-in caller in `tenantId`? */
  async function moduleOn(key: string, tenantId: string): Promise<boolean> {
    if (isCoreModule(key)) return true;
    const a = signedIn(tenantId);
    if (!a) return false;
    return ask(gateKey(tenantId, a.userID, key), tenantId, "module", key);
  }

  return {
    ask,
    askStore,
    decide,
    forget,
    moduleOn,
    reset: () => {
      cache.clear();
      memory.clear();
    },
  };
}

/**
 * The generic module gate (ACA-2583). A service instantiates it once in its `gate.ts`:
 *
 *   export const gate = makeModuleGate((kind, key, authData) =>
 *     kind === "module"
 *       ? config.moduleFlag({ key }, authData ? { authData } : undefined)
 *       : config.capabilityFlag({ key }),
 *   );
 *
 * and every exposed endpoint of a gated module starts with
 * `await gate.requireModule("<key>", a.tenantID)` right after `tenantCaller()`, before validation,
 * idempotency or any read.
 */
export function makeModuleGate(
  read: FlagRead,
  sink: FlagUnreadableSink = flagUnreadableSink,
  env: () => AppEnv = gateEnv,
) {
  const flags = flagCache(read, sink, env);

  /**
   * The academy's own answer (no member's override), for a public endpoint or a job. With
   * `fresh`, config's store itself (no cached answer and no fallback): it throws while the store
   * can't answer, for a decision that deletes something.
   */
  async function moduleOnForAcademy(
    key: ModuleKey,
    tenantId: string,
    opts: { fresh?: boolean } = {},
  ): Promise<boolean> {
    const cacheKey = gateKey(tenantId, ACADEMY, key);
    // A fresh synthetic user: it holds no override, so the answer is the academy's own.
    const academy = authAs({ tenantID: tenantId, name: "Module gate" });
    return opts.fresh === true
      ? flags.askStore(cacheKey, tenantId, key, academy)
      : flags.ask(cacheKey, tenantId, "module", key, academy);
  }

  /**
   * The academy's own answer with its reason (no member's override; the same cached answer as
   * moduleOnForAcademy). Work that must tell an academy's own stored OFF ("academy_off") from an
   * outage, an unknown state or the kill switch reads the reason (messaging's automatic reply).
   */
  async function academyVerdict(key: ModuleKey, tenantId: string): Promise<ModuleVerdict> {
    const academy = authAs({ tenantID: tenantId, name: "Module gate" });
    return flags.decide(gateKey(tenantId, ACADEMY, key), tenantId, key, academy);
  }

  return {
    /** Is the module on for the signed-in caller in `tenantId`? */
    moduleOn: (key: ModuleKey, tenantId: string) => flags.moduleOn(key, tenantId),

    moduleOnForAcademy,

    academyVerdict,

    /** Drops one academy's cached answers (it was just switched off): members see it at once. */
    forgetTenant: flags.forget,

    /**
     * Refuses with `module_off` while the module is off for the caller. Call it first. Never
     * refuses a core module. While config can't be read: refused under a kill switch last known
     * engaged or not known, else the last-known answer, else `whenUnknown`, else the default.
     */
    async requireModule(key: ModuleKey, tenantId: string): Promise<void> {
      if (!(await flags.moduleOn(key, tenantId)))
        throw coded.failedPrecondition(GENERIC_MODULE_OFF_CODE, moduleOffMessage(key));
    },

    /** A public endpoint's gate (nobody signed in): refuses while the academy has it off. */
    async requireModuleForAcademy(key: ModuleKey, tenantId: string): Promise<void> {
      if (!(await moduleOnForAcademy(key, tenantId)))
        throw coded.failedPrecondition(GENERIC_MODULE_OFF_CODE, moduleOffMessage(key));
    },

    /** Tests: drop the cached and the last-known answers (an operator override changes them). */
    reset: flags.reset,
  };
}

/**
 * The money pilot gate (ACA-2235): `payments` and `expenses`, refused with `money_module_off`.
 * Neither is core; both follow rules 2 to 4 above (a stored OFF refuses, an engaged or unknown kill
 * switch refuses, an unreadable config answers the last-known value, then the catalogue default).
 */
export function makeMoneyGate(
  read: FlagRead,
  sink: FlagUnreadableSink = flagUnreadableSink,
  env: () => AppEnv = gateEnv,
) {
  const flags = flagCache(read, sink, env);

  /** Is the module on for the signed-in caller in `tenantId`? */
  const moduleOn = (module: MoneyModule, tenantId: string) => flags.moduleOn(module, tenantId);

  /**
   * Is the module on for the academy itself, with no member's override? For work with no session
   * behind it (the public hire page): asked as a fresh synthetic member of `tenantId`, which holds
   * no override, and kept apart from every member's answer.
   */
  async function moduleOnForAcademy(module: MoneyModule, tenantId: string): Promise<boolean> {
    return flags.ask(
      gateKey(tenantId, ACADEMY, module),
      tenantId,
      "module",
      module,
      authAs({ tenantID: tenantId, name: "Money gate" }),
    );
  }

  return {
    moduleOn,
    moduleOnForAcademy,

    /** Refuses with `money_module_off` while the module is off. Call it first in the handler. */
    async requireModule(module: MoneyModule, tenantId: string): Promise<void> {
      if (!(await moduleOn(module, tenantId)))
        throw coded.failedPrecondition(MODULE_OFF_CODE, OFF_MESSAGE[module]);
    },

    /**
     * The same refusal from the academy's own answer, for an internal call with no session (the
     * public hire page's guest invoice). `tenantId` is the server's own resolution, never client input.
     */
    async requireModuleForAcademy(module: MoneyModule, tenantId: string): Promise<void> {
      if (!(await moduleOnForAcademy(module, tenantId)))
        throw coded.failedPrecondition(MODULE_OFF_CODE, OFF_MESSAGE[module]);
    },

    /**
     * The two order reads the staff app's Desk tab needs to take a payment (list a payer's orders,
     * read one): reachable while `payments` is off for a caller who holds `payments.record_desk`
     * and whose academy has `frontDesk.mobilePayments` on (a day pass is an order). Quoting or
     * creating an order, and every other order, refund and return endpoint, need the module.
     */
    async requirePaymentsOrDesk(tenantId: string): Promise<void> {
      if (await moduleOn("payments", tenantId)) return;
      const a = signedIn(tenantId);
      if (
        a &&
        can(a, "payments.record_desk", null) &&
        (await flags.ask(
          gateKey(tenantId, a.userID, "frontDesk.mobilePayments"),
          tenantId,
          "capability",
          "frontDesk.mobilePayments",
        ))
      )
        return;
      throw coded.failedPrecondition(MODULE_OFF_CODE, OFF_MESSAGE.payments);
    },

    /** Tests: drop the cached and the last-known answers (an operator override changes them). */
    reset: flags.reset,
  };
}

export type { TypeRead } from "./type-gate";

/** Where the type gate reports a fail-open: one warn line in Encore's log per decision. */
export const typeGateSink: FailOpenSink = {
  log: (line) => warn("module gate: business type unknown, the type gate fails open", line),
};

/**
 * The business-type gate (CTO ruling 2, ACA-2583). A service instantiates it once in its
 * `gate.ts`:
 *
 *   export const gate = makeTypeGate(async (tenantId) =>
 *     (await tenancy.typeModules({ tenantId })).academy,
 *   );
 *
 * and every exposed endpoint of a type-gated module calls
 * `await gate.requireModule("<key>", a.tenantID)` right after the caller is known (a generated
 * endpoint gets the call from `meta.module`). The answer
 * is the academy's (the type is the academy's, not a member's), kept 30 seconds per academy. No
 * type known (no academy row, or tenancy unreachable) narrows nothing, as the Member Config and
 * config's moduleFlag do: the type tailors the product to the academy, while each endpoint's own
 * permission checks (restricted `medical.profile.read`, the on-duty window, the desk roles) still
 * decide who reads what. Each such decision goes to `sink` (FIG-88, 28 Nov): one
 * `module_type_unknown` warn line with the module key, the reason and the academy id.
 */
export function makeTypeGate(read: TypeRead, sink: FailOpenSink = typeGateSink) {
  const types = typeAnswers(read, sink);

  /** Does the academy's type (plus its added modules) let it have the module? */
  const moduleOn = (key: TypeGatedModule, tenantId: string) => types.moduleOn(key, tenantId);

  return {
    moduleOn,

    /** Refuses with `module_off` while the academy's type leaves the module out. Call it first. */
    async requireModule(key: TypeGatedModule, tenantId: string): Promise<void> {
      if (!(await moduleOn(key, tenantId)))
        throw coded.failedPrecondition(GENERIC_MODULE_OFF_CODE, moduleOffMessage(key));
    },

    /** Tests: drop the cached answers (an operator's addition changes them). */
    reset: types.reset,
  };
}
