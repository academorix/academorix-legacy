/**
 * @file care-upload-gate.function.ts
 * @description Purpose: the decision whether a `care-files` write may happen here (ACA-3142): an
 * upload, an upload link, a server-side store or a copy into the bucket. Two refusals: no virus
 * scanner in this environment (ACA-2192, `scanAvailable()`), and the platform flag
 * `files.careFiles.requireScanner` (CTO ruling 2 Dec: production-selfhost has no scanner yet, so its
 * runbook turns the flag ON and every care-files write is refused, fail closed).
 * Boundary: pure, no I/O and no Encore import (plain Vitest holds it); the caller reads the scanner
 * state and the flag (`actions/care-upload-gate.ts`).
 * Runtime: node (services).
 * Governing contract: Linear ACA-3142 (Refs ACA-3137, ACA-3076);
 * packages/academorix/api/src/core/flags.ts (`files.careFiles.requireScanner`).
 */

/** The platform flag: ON refuses every care-files write. OFF by default in every environment. */
export const CARE_FILES_REQUIRE_SCANNER_FLAG = "files.careFiles.requireScanner";

/**
 * Why a care-files write was refused. Written out (never computed over a const array): it is
 * logged and may reach an Encore response.
 * - `scanner_missing`: no virus scanner is configured here (ACA-2192).
 * - `refused_by_flag`: the flag store holds `files.careFiles.requireScanner` ON.
 * - `flag_unreadable_selfhost`: the flag could not be read from the store on a self-hosted
 *   environment, where the scanner may be missing: refused (fail closed).
 */
export type CareUploadRefusal = "scanner_missing" | "refused_by_flag" | "flag_unreadable_selfhost";

/**
 * One read of the flag: the store's answer, or a read that failed. `source: "defaults"` means config
 * could not read its store and served the catalogue: that is treated like a failed read.
 */
export type CareFlagRead =
  | { ok: true; on: boolean; source: "store" | "defaults" }
  | { ok: false };

/** The gate's answer: open, or refused with its reason. */
export type CareUploadDecision =
  | { open: true; reason: null }
  | { open: false; reason: CareUploadRefusal };

/**
 * Whether an Encore environment name is a self-hosted one (ACA-3137 Plan B: `staging-selfhost`,
 * `production-selfhost`). Encore Cloud environment names never carry `selfhost`.
 */
export function isSelfHostEnv(encoreEnvName: string): boolean {
  return /(^|[-_.])self-?host(ed)?($|[-_.])/i.test(encoreEnvName);
}

/**
 * The decision, in this order:
 * 1. No scanner here: refused (`scanner_missing`), whatever the flag says (ACA-2192, unchanged).
 * 2. The store answered: ON refuses (`refused_by_flag`), OFF is open.
 * 3. The store could not answer (a thrown read or a catalogue-only answer): on a self-hosted
 *    environment refused (`flag_unreadable_selfhost`); elsewhere open, the catalogue default (OFF
 *    everywhere), so a config outage on Encore Cloud, where the scanner gate in step 1 already
 *    fails closed on its own, does not stop every upload.
 */
export function careUploadDecision(input: {
  scanner: boolean;
  flag: CareFlagRead;
  encoreEnvName: string;
}): CareUploadDecision {
  if (!input.scanner) return { open: false, reason: "scanner_missing" };
  const f = input.flag;
  if (f.ok && f.source === "store")
    return f.on ? { open: false, reason: "refused_by_flag" } : { open: true, reason: null };
  if (isSelfHostEnv(input.encoreEnvName))
    return { open: false, reason: "flag_unreadable_selfhost" };
  return { open: true, reason: null };
}
