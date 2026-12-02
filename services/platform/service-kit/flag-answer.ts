/**
 * The shared module gate's decision (rules 1 to 5) and its reason (`moduleDecision`, ACA-2889
 * follow-up), free of Encore so plain Vitest holds it.
 */
import {
  moduleDefault,
  MODULE_KEYS,
  MODULE_SERVER_GATES,
  type AppEnv,
  type ModuleKey,
  type WhenUnknown,
} from "@academorix/api";

/*
 * The flag gate's answer, free of Encore so it is tested as plain code (CTO ruling D2 (a),
 * ACA-2630; CTO ruling 30 Nov, 22d round 3). makeModuleGate and makeMoneyGate (./module-gate.ts)
 * decide through it, and so do the messaging and community gates through makeModuleGate (22d
 * round 4).
 *
 * 1. A `core` module (a `server` row with `core` in packages/academorix/api/src/core/flags.gates.ts:
 *    structure, staff, athletes, the registers…) is on everywhere and the server gate never
 *    refuses it: the gate does not even ask config. Config still refuses an academy's or a
 *    member's override of it (`tenantOverridable: false`, never `userOverridable`).
 * 2. Every other module answers what config's store says. The store is read with the request's
 *    AuthData; an answer from the store (`source: "store"`) is the module's state, so a stored OFF
 *    refuses with `module_off`.
 * 3. While config can't answer from its store (it served the catalogue only, `source: "defaults"`,
 *    whose `on` config forces to false, or the call threw), the gate answers the last value the
 *    store gave for that academy and module, then the catalogue default for the environment.
 *    Never an implicit OFF: a settings outage must not close every academy's modules at once.
 *    Each such decision writes one structured warn line (code `module_flag_unreadable`, the module
 *    key, the reason, where the answer came from and the academy id; never a name).
 * 4. The global kill switch fails CLOSED (CTO ruling 30 Nov, 22d round 4 fix): a module whose
 *    global layer holds a stored OFF (config's `killSwitch: "engaged"`) is refused for every
 *    academy, a tenant ON included; and while config can't answer, a kill switch last known
 *    engaged, or never known on this instance, refuses before rule 3 is asked.
 * 5. `whenUnknown` (MODULE_SERVER_GATES, packages/academorix/api/src/core/flags.gates.ts): with the
 *    kill switch known clear and nothing remembered for the academy, a "closed" module (messages
 *    and community, the child-contact surfaces) refuses instead of answering its default.
 *
 * Rules 4 and 5 are read here, in moduleVerdict, and nowhere else: every shared gate (generic,
 * money, and the messaging and community gates) decides through it.
 *
 * moduleDecision is the same decision with its reason (ModuleVerdict): "academy_off" only when the
 * store itself answered and its academy layer holds a stored OFF for the module (config's
 * `academyOff`), never during an outage, under the kill switch or for a catalogue default that is
 * off. Messaging's automatic reply (ACA-2889 follow-up) is sent for that reason alone.
 *
 * The last-known answers (LastKnown) are kept per academy and module, bounded, and never read
 * across academies: an empty academy id is neither stored nor looked up. The kill switch's last
 * state is the platform's, one per module (no academy's data), and bounded by the module list.
 */

/**
 * A module's global kill switch as config's store holds it: "engaged" while the global layer holds
 * a stored OFF for the module, "clear" while it holds none, "unknown" while the store can't be read.
 */
export type KillSwitch = "engaged" | "clear" | "unknown";

/** A kill switch state the store answered (never "unknown"). */
type KnownKillSwitch = Exclude<KillSwitch, "unknown">;

/**
 * A module flag as config's `moduleFlag` answers it (ACA-2909): every field is always answered, so a
 * caller (or a test double) that leaves `academyOff` out no longer types. `academyOff` is true only
 * while the store was read and its academy layer holds a stored OFF for the module. Written out
 * as an interface, never a type computed over a const array (it reaches an Encore response).
 */
export interface ModuleFlagAnswer {
  on: boolean;
  source: "store" | "defaults";
  killSwitch: KillSwitch;
  academyOff: boolean;
}

/**
 * A capability flag as config's `capabilityFlag` answers it: a capability has no kill switch and
 * no academy-off reason, so those two fields are forbidden here and a module answer that drops
 * one of them can never pass for a capability answer.
 */
export interface CapabilityFlagAnswer {
  on: boolean;
  source: "store" | "defaults";
  killSwitch?: never;
  academyOff?: never;
}

/** What a `FlagRead` answers: a module answer (complete) or a capability answer. */
export type FlagAnswer = ModuleFlagAnswer | CapabilityFlagAnswer;

/**
 * One flag read as the service's `config` client answers it, or the error it threw. `academyOff`
 * (config's moduleFlag) is true when the store's academy layer holds a stored OFF for the module.
 */
export type FlagReadResult =
  | {
      ok: true;
      on: boolean;
      source: "store" | "defaults";
      killSwitch?: KillSwitch;
      academyOff?: boolean;
    }
  | { ok: false; error: unknown };

/** Why the gate answered without the store. */
export type FlagUnreadableReason = "defaults" | "config_error";

/**
 * Where an answer given without the store came from: the kill switch (last known engaged, or not
 * known: refused), the academy's last-known answer, the row's `whenUnknown: "closed"` (refused),
 * or the catalogue default.
 */
export type FlagFallback =
  | "kill_switch"
  | "last_known"
  | "when_unknown_closed"
  | "catalogue_default";

/**
 * Why the gate answered as it did. With the store: "core" (rule 1, no read), "store" (the store's
 * answer), "academy_off" (the store's answer is off because the academy layer holds a stored OFF),
 * "kill_switch" (the store's global layer holds a stored OFF). Without it: a FlagFallback, where
 * "kill_switch" is the switch last known engaged or never known on this instance.
 */
export type VerdictReason = "core" | "store" | "academy_off" | FlagFallback;

/** The gate's answer on one module for one academy, with its reason. */
export interface ModuleVerdict {
  on: boolean;
  reason: VerdictReason;
}

/** The stable code of the fallback log line. */
export const FLAG_UNREADABLE_CODE = "module_flag_unreadable";

/** The fallback log line's fields: ids, keys and the answer only. */
export type FlagUnreadableLine = {
  code: typeof FLAG_UNREADABLE_CODE;
  module: string;
  reason: FlagUnreadableReason;
  answer: FlagFallback;
  on: boolean;
  tenantId: string;
  /** The kill switch's last state known to this instance ("unknown": never read). */
  killSwitch: KillSwitch;
  error?: string;
};

/** Where a fallback decision is reported: one log line per decision. */
export interface FlagUnreadableSink {
  log(line: FlagUnreadableLine): void;
}

/** Is `key` a module whose row says `core` (the server gate never refuses it)? */
export function isCoreModule(key: string): boolean {
  const row = Object.entries(MODULE_SERVER_GATES).find(([k]) => k === key)?.[1];
  return (
    row !== undefined && row.gate === "server" && "core" in row && typeof row.core === "string"
  );
}

/**
 * The kill switch of `key` in config's global layer as stored (`null`: the store couldn't be
 * read). Only a stored OFF engages it; a stored ON, no row, or a value of another type does not.
 * Config's moduleFlag answers it with the flag (services/platform/config/src/modules/flags/actions/internal.action.ts).
 */
export function killSwitchOf(
  global: Readonly<Record<string, unknown>> | null,
  key: string,
): KillSwitch {
  if (global === null) return "unknown";
  return Object.hasOwn(global, key) && global[key] === false ? "engaged" : "clear";
}

/**
 * A per-academy capability flag for one academy (ACA-683 #8d d4b, CTO 1 Dec: a flip starts with
 * the pilot academy only). OFF at either level is OFF: `layered` is the store's answer for the
 * academy (catalogue default, then the global layer, then the academy's own layer, so an
 * academy's stored OFF already beats a global ON), and a stored global OFF is a kill switch no
 * academy ON overrides (as a module's, rule 4). Only a store answer is ever on: `global` null
 * (the store wasn't read) is off.
 */
export function academyCapabilityOn(
  global: Readonly<Record<string, unknown>> | null,
  layered: unknown,
  key: string,
): boolean {
  return layered === true && killSwitchOf(global, key) === "clear";
}

/**
 * What the gate answers for an academy whose state is unknown (rule 5): the row's `whenUnknown`,
 * "default" when the row says nothing. A key without a row (a capability, an unknown key): "default".
 */
export function whenUnknownOf(key: string): WhenUnknown {
  const row = Object.entries(MODULE_SERVER_GATES).find(([k]) => k === key)?.[1];
  return row !== undefined && "whenUnknown" in row && row.whenUnknown === "closed"
    ? "closed"
    : "default";
}

/**
 * The catalogue default of a module flag in `env` (the flag catalogue's own rule, moduleDefault).
 * A key that is not a module has no default to fall back to: off.
 */
export function catalogueDefault(key: string, env: AppEnv): boolean {
  // An own key of the catalogue only (`in` would also find "constructor" on the prototype).
  const module = MODULE_KEYS.find((k) => k === key);
  return module === undefined ? false : moduleDefault(module, env);
}

/**
 * The catalogue's environment for an Encore environment configuration name: the same mapping as
 * config's `flagEnvFor` (services/platform/config/src/modules/flags/services/store.service.ts), so a fallback answers the default
 * config itself would have served (production → production, staging → staging, local and
 * `encore test` → development).
 */
export function catalogueEnv(name: string): AppEnv {
  return name === "production" ? "production" : name === "staging" ? "staging" : "development";
}

/** How many academy × module answers the last-known memory keeps before it drops the oldest. */
export const LAST_KNOWN_MAX = 5000;

/**
 * The last answer config's store gave per academy and module. Bounded (the least recently written
 * entry goes first) and keyed by the academy id, so one academy's answer is never another's.
 */
export class LastKnown {
  private readonly answers = new Map<string, boolean>();
  /** The kill switch's last state per module: the platform's, so one entry per module key. */
  private readonly switches = new Map<string, KnownKillSwitch>();
  private readonly max: number;

  constructor(max: number = LAST_KNOWN_MAX) {
    this.max = Math.max(1, Math.floor(max));
  }

  private static keyOf(tenantId: string, key: string): string {
    // A JSON pair, not a joined string: no academy id and key can spell another pair's entry.
    return JSON.stringify([tenantId, key]);
  }

  /** The store's last answer for the academy and module, if this process has seen one. */
  get(tenantId: string, key: string): boolean | undefined {
    if (!tenantId) return undefined;
    return this.answers.get(LastKnown.keyOf(tenantId, key));
  }

  /** Keeps the store's answer; drops the oldest entry past the bound. */
  set(tenantId: string, key: string, on: boolean): void {
    if (!tenantId) return;
    const k = LastKnown.keyOf(tenantId, key);
    this.answers.delete(k);
    this.answers.set(k, on);
    while (this.answers.size > this.max) {
      const oldest = this.answers.keys().next();
      if (oldest.done) break;
      this.answers.delete(oldest.value);
    }
  }

  /** The kill switch's last state the store gave for the module; "unknown" if never seen. */
  killSwitch(key: string): KillSwitch {
    return this.switches.get(key) ?? "unknown";
  }

  /** Keeps the kill switch's state the store gave; a key that is not a module is not kept. */
  setKillSwitch(key: string, state: KnownKillSwitch): void {
    if (!MODULE_KEYS.some((k) => k === key)) return;
    this.switches.set(key, state);
  }

  /** How many academy × module answers are kept (the kill switches are not counted). */
  get size(): number {
    return this.answers.size;
  }

  /** Drops every answer and every kill switch state. */
  clear(): void {
    this.answers.clear();
    this.switches.clear();
  }
}

/** What the gate needs besides the read: the memory, the environment and the log. */
export interface VerdictContext {
  memory: LastKnown;
  env: AppEnv;
  sink: FlagUnreadableSink;
}

/** An answer given without the store: what it is, where it came from, the kill switch seen. */
interface Fallback {
  answer: FlagFallback;
  on: boolean;
  killSwitch: KillSwitch;
}

/** The answer without the store, and where it came from (rules 4, 3 and 5, in that order). */
function fallback(key: string, tenantId: string, ctx: VerdictContext): Fallback {
  const killSwitch = ctx.memory.killSwitch(key);
  // Rule 4: a kill switch last known engaged, or never known here, refuses every academy.
  if (killSwitch !== "clear") return { answer: "kill_switch", on: false, killSwitch };
  const known = ctx.memory.get(tenantId, key);
  if (known !== undefined) return { answer: "last_known", on: known, killSwitch };
  // Rule 5: nothing known for the academy; a "closed" module refuses, any other its default.
  if (whenUnknownOf(key) === "closed")
    return { answer: "when_unknown_closed", on: false, killSwitch };
  return { answer: "catalogue_default", on: catalogueDefault(key, ctx.env), killSwitch };
}

/**
 * The gate's verdict on one module for one academy, with its reason. A core module is on (rule 1).
 * A store answer is the module's state and is remembered, with its kill switch (rule 2), and an
 * engaged kill switch refuses whatever the academy's state (rule 4); an OFF the store answered
 * because the academy layer holds a stored OFF is "academy_off". Without a store answer: refused
 * while the kill switch is last known engaged or not known (rule 4), else the last-known answer
 * (rule 3), else refused for a `whenUnknown: "closed"` module (rule 5), else the catalogue default
 * (rule 3), reported through the sink.
 */
export function moduleDecision(
  key: string,
  tenantId: string,
  read: FlagReadResult,
  ctx: VerdictContext,
): ModuleVerdict {
  if (isCoreModule(key)) return { on: true, reason: "core" };
  if (read.ok && read.source === "store") {
    ctx.memory.set(tenantId, key, read.on);
    if (read.killSwitch === "engaged" || read.killSwitch === "clear")
      ctx.memory.setKillSwitch(key, read.killSwitch);
    if (read.killSwitch === "engaged") return { on: false, reason: "kill_switch" };
    if (!read.on && read.academyOff === true) return { on: false, reason: "academy_off" };
    return { on: read.on, reason: "store" };
  }
  const { answer, on, killSwitch } = fallback(key, tenantId, ctx);
  const line: FlagUnreadableLine = read.ok
    ? {
        code: FLAG_UNREADABLE_CODE,
        module: key,
        reason: "defaults",
        answer,
        on,
        tenantId,
        killSwitch,
      }
    : {
        code: FLAG_UNREADABLE_CODE,
        module: key,
        reason: "config_error",
        answer,
        on,
        tenantId,
        killSwitch,
        error: read.error instanceof Error ? read.error.name : "unknown",
      };
  ctx.sink.log(line);
  return { on, reason: answer };
}

/** The gate's answer on one module for one academy (moduleDecision without its reason). */
export function moduleVerdict(
  key: string,
  tenantId: string,
  read: FlagReadResult,
  ctx: VerdictContext,
): boolean {
  return moduleDecision(key, tenantId, read, ctx).on;
}

/**
 * Runs one config read and keeps what it answered or threw, for moduleVerdict. The kill switch and
 * `academyOff` are kept only when the answer carries them (config's moduleFlag does; a capability
 * read does not).
 */
export async function readFlag(ask: () => Promise<FlagAnswer>): Promise<FlagReadResult> {
  try {
    return storeAnswer(await ask());
  } catch (error) {
    return { ok: false, error };
  }
}

/** One answer config gave, as a FlagReadResult: the optional parts only when present. */
export function storeAnswer(r: FlagAnswer): FlagReadResult {
  return {
    ok: true,
    on: r.on,
    source: r.source,
    ...(r.killSwitch === undefined ? {} : { killSwitch: r.killSwitch }),
    ...(r.academyOff === undefined ? {} : { academyOff: r.academyOff }),
  };
}

/** The modules whose rows say `core`, sorted (the gate tests read it). */
export const coreModules = (): ModuleKey[] => MODULE_KEYS.filter(isCoreModule).sort();
