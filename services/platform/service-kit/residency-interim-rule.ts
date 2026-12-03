/**
 * Interim EU hosting (ACA-3137): the pure part of ./residency-interim.ts, free of Encore so plain Vitest
 * holds it (the flag key, the import decision, the host rule over flag values, the once-per-process
 * startup line). ./residency-interim.ts wires it to the running cell and to the coded error.
 */
import type { InterimRegion } from "@academorix/domain";

/** The platform flag (the catalogue's key; config's catalogue-coverage test reads this constant). */
export const RESIDENCY_INTERIM_EU_FLAG = "residency.interimEu";

/** One read of the flag as config's `platformCapabilityFlag` answers it. */
export interface InterimFlagAnswer {
  on: boolean;
  source: "store" | "defaults";
}

/** Why a real-data import is refused; null when it may run. */
export type ImportRefusal = "interim_host" | "interim_flag" | "interim_flag_unreadable";

/**
 * The decision, pure. In order: the host rule (no flag read needed), a flag read that threw or that
 * config answered from its catalogue defaults only (the store could not be read: fail closed), the
 * flag on. Null only when the host rule is clear and the store answered the flag off.
 */
export function realDataImportRefusal(input: {
  interimHost: boolean;
  flag: { ok: true; answer: InterimFlagAnswer } | { ok: false };
}): ImportRefusal | null {
  if (input.interimHost) return "interim_host";
  if (!input.flag.ok || input.flag.answer.source !== "store") return "interim_flag_unreadable";
  return input.flag.answer.on ? "interim_flag" : null;
}

/** The message a refused import answers (operators read it; no personal data). */
export const INTERIM_IMPORT_REFUSED_MESSAGE =
  "real academy data can't be imported here: this deployment runs on interim EU hosting (eu-west-3) and takes no real academy or child data until the owner signs the interim wording (residency.interimEu)";

/** The message when the flag can't be read (fail closed). */
export const INTERIM_FLAG_UNREADABLE_MESSAGE =
  "real academy data can't be imported right now: the residency.interimEu flag can't be read; try again in a minute";

/**
 * The flag values with the host rule applied: `residency.interimEu` is on while `interim` holds,
 * whatever the store says; every other value as given (the same object when nothing changes).
 */
export function residencyRuleOn<T extends Readonly<Record<string, unknown>>>(
  values: T,
  interim: boolean,
): T {
  if (!interim || values[RESIDENCY_INTERIM_EU_FLAG] === true) return values;
  return { ...values, [RESIDENCY_INTERIM_EU_FLAG]: true };
}

const LOGGED = Symbol.for("academorix.residencyInterim.startupLogged");

/**
 * Logs the interim notice ONCE per process while the cell runs in an interim place (every service of
 * the self-hosted image shares one process). Returns the line it logged, or null. Never throws: a
 * process outside the Encore runtime (a plain test) logs nothing.
 */
export function logInterimOnce(
  interim: InterimRegion | null,
  sink: (line: string, fields: Record<string, string>) => void,
): string | null {
  if (!interim) return null;
  const g = globalThis as Record<symbol, unknown>;
  if (g[LOGGED] === true) return null;
  g[LOGGED] = true;
  sink(interim.notice, {
    code: "residency_interim_eu",
    region: interim.cloudRegion,
    flag: interim.flag,
  });
  return interim.notice;
}
