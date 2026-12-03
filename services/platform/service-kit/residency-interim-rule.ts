/**
 * Interim EU hosting (ACA-3137): the pure part of ./residency-interim.ts, free of Encore so plain Vitest
 * holds it (the flag key, the host rule over flag values, the once-per-process startup line).
 * ./residency-interim.ts wires it to the running cell. There is no import decision: the owner signed
 * the interim EU package (3 Dec 2026, FIG-88), so imports run on interim hosting like anywhere else.
 */
import type { InterimRegion } from "@academorix/domain";

/** The platform flag (the catalogue's key; config's catalogue-coverage test reads this constant). */
export const RESIDENCY_INTERIM_EU_FLAG = "residency.interimEu";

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
 * process outside the Encore runtime (a plain test) logs nothing. An entry the owner has not signed
 * (ACA-3982 wave r6, `signed: false`) is never logged as the running place.
 */
export function logInterimOnce(
  interim: InterimRegion | null,
  sink: (line: string, fields: Record<string, string>) => void,
): string | null {
  if (!interim || interim.signed !== true) return null;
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
