import { MODULE_KEYS, MODULE_SERVER_GATES, type ModuleKey } from "@academorix/api";

/*
 * The flag gate's answer, free of Encore so it is tested as plain code (CTO ruling D2 (a),
 * ACA-2630). makeModuleGate and makeMoneyGate (./module-gate.ts) decide through it.
 *
 * A gated module is on only when config answers from its store: the catalogue default served while
 * the store was unreadable (`source: "defaults"`), or no answer at all (config unreachable), keeps
 * it off (fail closed), so a module shipped off never opens by accident.
 *
 * A `core` module (a `server` row with `core` in packages/academorix/api/src/flags.gates.ts) is the
 * exception: it is on by default everywhere and no academy can switch it off (the module-gates
 * check refuses `core` otherwise), so while config can't answer its gate takes the catalogue
 * default (on) rather than closing the athlete record, registers, pickup or emergency alerts for
 * every academy at once. That fail-open is never silent: each such decision writes one structured
 * warn line (code `module_flag_unreadable`, the module key, the reason `defaults` |
 * `config_error` and the academy id; never a name). What the store says (an operator's global
 * override off) is always honoured when config answers.
 */

/** One flag read as the service's `config` client answers it, or the error it threw. */
export type FlagReadResult =
  | { ok: true; on: boolean; source: "store" | "defaults" }
  | { ok: false; error: unknown };

/** Why a core gate answered without the store. */
export type FlagUnreadableReason = "defaults" | "config_error";

/** The stable code of the fail-open log line. */
export const FLAG_UNREADABLE_CODE = "module_flag_unreadable";

/** The fail-open log line's fields: ids and keys only. */
export type FlagUnreadableLine = {
  code: typeof FLAG_UNREADABLE_CODE;
  module: string;
  reason: FlagUnreadableReason;
  tenantId: string;
  error?: string;
};

/** Where a core gate's fail-open decision is reported: one log line per decision. */
export interface FlagUnreadableSink {
  log(line: FlagUnreadableLine): void;
}

/** Is `key` a module whose row says `core` (a config outage must not close it)? */
export function isCoreModule(key: string): boolean {
  const row = Object.entries(MODULE_SERVER_GATES).find(([k]) => k === key)?.[1];
  return (
    row !== undefined && row.gate === "server" && "core" in row && typeof row.core === "string"
  );
}

/**
 * The gate's verdict for one read: on only from the store, except a core module, which takes the
 * catalogue default (on) while config can't answer, and says so through `sink`.
 */
export function flagVerdict(
  key: string,
  tenantId: string,
  read: FlagReadResult,
  sink: FlagUnreadableSink,
): boolean {
  if (read.ok && read.source === "store") return read.on;
  if (!isCoreModule(key)) return false;
  const line: FlagUnreadableLine = read.ok
    ? { code: FLAG_UNREADABLE_CODE, module: key, reason: "defaults", tenantId }
    : {
        code: FLAG_UNREADABLE_CODE,
        module: key,
        reason: "config_error",
        tenantId,
        error: read.error instanceof Error ? read.error.name : "unknown",
      };
  sink.log(line);
  // The catalogue default: on in every environment for a core module (the check makes sure).
  return read.ok ? read.on : true;
}

/** Runs one config read and keeps what it answered or threw, for flagVerdict. */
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
