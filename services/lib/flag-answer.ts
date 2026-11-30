import {
  moduleDefault,
  MODULE_KEYS,
  MODULE_SERVER_GATES,
  type AppEnv,
  type ModuleKey,
} from "@academorix/api";

/*
 * The flag gate's answer, free of Encore so it is tested as plain code (CTO ruling D2 (a),
 * ACA-2630; CTO ruling 30 Nov, 22d round 3). makeModuleGate and makeMoneyGate (./module-gate.ts)
 * decide through it, and so do the messaging and community gates through makeModuleGate (22d
 * round 4).
 *
 * 1. A `core` module (a `server` row with `core` in packages/academorix/api/src/flags.gates.ts:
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
 *
 * The last-known answers (LastKnown) are kept per academy and module, bounded, and never read
 * across academies: an empty academy id is neither stored nor looked up.
 */

/** One flag read as the service's `config` client answers it, or the error it threw. */
export type FlagReadResult =
  | { ok: true; on: boolean; source: "store" | "defaults" }
  | { ok: false; error: unknown };

/** Why the gate answered without the store. */
export type FlagUnreadableReason = "defaults" | "config_error";

/** Where an answer given without the store came from. */
export type FlagFallback = "last_known" | "catalogue_default";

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
 * config's `flagEnvFor` (services/platform/config/store.ts), so a fallback answers the default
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

  get size(): number {
    return this.answers.size;
  }

  clear(): void {
    this.answers.clear();
  }
}

/** What the gate needs besides the read: the memory, the environment and the log. */
export interface VerdictContext {
  memory: LastKnown;
  env: AppEnv;
  sink: FlagUnreadableSink;
}

/**
 * The gate's verdict on one module for one academy. A core module is on (rule 1). A store answer
 * is the module's state and is remembered (rule 2). Without one, the last-known answer, then the
 * catalogue default, reported through the sink (rule 3).
 */
export function moduleVerdict(
  key: string,
  tenantId: string,
  read: FlagReadResult,
  ctx: VerdictContext,
): boolean {
  if (isCoreModule(key)) return true;
  if (read.ok && read.source === "store") {
    ctx.memory.set(tenantId, key, read.on);
    return read.on;
  }
  const known = ctx.memory.get(tenantId, key);
  const answer: FlagFallback = known === undefined ? "catalogue_default" : "last_known";
  const on = known ?? catalogueDefault(key, ctx.env);
  const line: FlagUnreadableLine = read.ok
    ? { code: FLAG_UNREADABLE_CODE, module: key, reason: "defaults", answer, on, tenantId }
    : {
        code: FLAG_UNREADABLE_CODE,
        module: key,
        reason: "config_error",
        answer,
        on,
        tenantId,
        error: read.error instanceof Error ? read.error.name : "unknown",
      };
  ctx.sink.log(line);
  return on;
}

/** Runs one config read and keeps what it answered or threw, for moduleVerdict. */
export async function readFlag(
  ask: () => Promise<{ on: boolean; source: "store" | "defaults" }>,
): Promise<FlagReadResult> {
  try {
    const r = await ask();
    return { ok: true, on: r.on, source: r.source };
  } catch (error) {
    return { ok: false, error };
  }
}

/** The modules whose rows say `core`, sorted (the gate tests read it). */
export const coreModules = (): ModuleKey[] => MODULE_KEYS.filter(isCoreModule).sort();
