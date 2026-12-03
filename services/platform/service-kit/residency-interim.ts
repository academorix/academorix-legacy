/**
 * Interim EU hosting (ACA-3137, owner via the CTO, FIG-88, 3 Dec 2026): what a cell running in an
 * interim place (`INTERIM_REGION_REGISTRY` in @academorix/domain, AWS EU Paris eu-west-3) does
 * differently. Paris takes NO real academy or child data until the owner signs the interim wording:
 *
 * - the host says where it runs: `ACADEMORIX_SELFHOST_REGION` (set by production-selfhost's
 *   `academorix-up` from the stack's region, infra/selfhost RUNBOOK-PROD.md); with it at eu-west-3 a
 *   self-hosted environment reports the interim place (`currentRegion()` in ./env-config.ts);
 * - the platform flag `residency.interimEu` (packages/academorix/api flags.ts) is on there: config
 *   forces it on from the same rule (`withResidencyRule`), so Ops lists it on and shows the banner,
 *   and an operator can also switch it on anywhere (never off where the host rule holds);
 * - the backend logs ONE line at startup (`logInterimAtStartup`), no personal data in it;
 * - every Oryx / real-data importer refuses while either says interim (`assertRealDataImportAllowed`),
 *   and refuses when the flag can't be read (fail closed).
 *
 * The decision is pure (`realDataImportRefusal`) so plain Vitest holds it.
 */
import { interimRegionForEncoreEnv, type InterimRegion } from "@academorix/domain";
import { appMeta } from "encore.dev";
import { warn } from "encore.dev/log";

import { coded } from "./errors";
import {
  INTERIM_FLAG_UNREADABLE_MESSAGE,
  INTERIM_IMPORT_REFUSED_MESSAGE,
  logInterimOnce,
  realDataImportRefusal,
  residencyRuleOn,
  type InterimFlagAnswer,
} from "./residency-interim-rule";
import { readSelfhostRegion } from "./selfhost-region";

export {
  INTERIM_FLAG_UNREADABLE_MESSAGE,
  INTERIM_IMPORT_REFUSED_MESSAGE,
  logInterimOnce,
  realDataImportRefusal,
  RESIDENCY_INTERIM_EU_FLAG,
  residencyRuleOn,
  type ImportRefusal,
  type InterimFlagAnswer,
} from "./residency-interim-rule";
export { readSelfhostRegion, SELFHOST_REGION_ENV } from "./selfhost-region";

/** The interim entry this process's cell runs in, from its environment name and host; null for none. */
export function currentInterimRegion(
  envName: string = safeEnvName(),
  selfhostRegion: string | undefined = readSelfhostRegion(),
): InterimRegion | null {
  return interimRegionForEncoreEnv(envName, selfhostRegion) ?? null;
}

/** Whether this cell runs in an interim place by the host rule (the flag's forced value). */
export function residencyInterimFromHost(): boolean {
  return currentInterimRegion() !== null;
}

/** The flag values with this cell's host rule applied (`residencyRuleOn`); config's effective flags. */
export function withResidencyRule<T extends Readonly<Record<string, unknown>>>(
  values: T,
  interim: boolean = residencyInterimFromHost(),
): T {
  return residencyRuleOn(values, interim);
}

/**
 * Refuses an Oryx / real-data import (failed_precondition, code `residency_interim_import_refused`)
 * while the cell runs in an interim place or the flag is on, and when the flag can't be read. Call it
 * first in the importer, before anything is read or written; `read` is the calling service's own
 * `config.platformCapabilityFlag({ key: RESIDENCY_INTERIM_EU_FLAG })`.
 */
export async function assertRealDataImportAllowed(
  read: () => Promise<InterimFlagAnswer>,
  interimHost: boolean = residencyInterimFromHost(),
): Promise<void> {
  let flag: { ok: true; answer: InterimFlagAnswer } | { ok: false } = { ok: false };
  if (!interimHost) {
    try {
      flag = { ok: true, answer: await read() };
    } catch {
      flag = { ok: false };
    }
  }
  const refusal = realDataImportRefusal({ interimHost, flag });
  if (refusal === null) return;
  throw coded.failedPrecondition(
    "residency_interim_import_refused",
    refusal === "interim_flag_unreadable"
      ? INTERIM_FLAG_UNREADABLE_MESSAGE
      : INTERIM_IMPORT_REFUSED_MESSAGE,
  );
}

/** The startup line for this cell (`logInterimOnce` with the running cell and the encore log). */
export function logInterimAtStartup(): string | null {
  return logInterimOnce(currentInterimRegion(), (line, fields) => warn(line, fields));
}

function safeEnvName(): string {
  try {
    return appMeta().environment.name;
  } catch {
    return "";
  }
}

// The startup line: every process that loads this module (config does, in every deployment) logs it
// once while the cell runs in an interim place; nowhere else it is a no-op.
logInterimAtStartup();
