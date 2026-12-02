/**
 * @file care-upload-gate.function.ts
 * @description Purpose: the decision whether a `care-files` write may happen here (ACA-3142): an
 * upload, an upload link, a server-side store or a copy into the bucket. Two refusals: no virus
 * scanner in this environment (ACA-2192, `scanAvailable()`), and the platform flag
 * `files.careFiles.requireScanner` (CTO ruling 2 Dec: production-selfhost has no scanner yet, so its
 * runbook turns the flag ON and every care-files write is refused, fail closed).
 * Boundary: pure, no I/O and no Encore import (plain Vitest holds it); the caller reads the scanner
 * state, the flag, the Encore environment name and the self-host marker (`actions/scan.action.ts`).
 * Runtime: node (services).
 * Governing contract: Linear ACA-3142 (Refs ACA-3137, ACA-3076);
 * packages/academorix/api/src/core/flags.ts (`files.careFiles.requireScanner`).
 */

/** The platform flag: ON refuses every care-files write. OFF by default in every environment. */
export const CARE_FILES_REQUIRE_SCANNER_FLAG = "files.careFiles.requireScanner";

/**
 * The approved self-host marker (ACA-3137): the self-host compose file runs the app container with
 * `ACADEMORIX_SELFHOST=1` (infra/selfhost/docker-compose.yml). Encore Cloud never sets it.
 */
export const SELFHOST_MARKER_ENV = "ACADEMORIX_SELFHOST";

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
export type CareFlagRead = { ok: true; on: boolean; source: "store" | "defaults" } | { ok: false };

/** The gate's answer: open, or refused with its reason. */
export type CareUploadDecision =
  | { open: true; reason: null }
  | { open: false; reason: CareUploadRefusal };

/**
 * Whether an Encore environment name is a self-hosted one (ACA-3137 Plan B: `staging-selfhost`,
 * `production-selfhost`): the name contains `selfhost` (or `self-host`), in any case and anywhere
 * in the name. Encore Cloud environment names never carry it. Deliberately broad: a false "yes"
 * only refuses care-files writes while the flag can't be read, which is the safe side.
 */
export function isSelfHostEnv(encoreEnvName: string): boolean {
  return /self-?host/i.test(encoreEnvName);
}

/** Whether the self-host marker is set: `ACADEMORIX_SELFHOST=1` exactly (anything else is unset). */
export function isSelfHostMarker(value: string | undefined): boolean {
  return value?.trim() === "1";
}

/**
 * Whether this process runs self-hosted. Two independent signals, either one is enough:
 * - the marker `ACADEMORIX_SELFHOST=1` (the approved one: the self-host compose file sets it on the
 *   app container, so it holds even if an environment is named without `selfhost`);
 * - the Encore environment name contains `selfhost` (holds even if a container is started without
 *   the compose file's environment, e.g. a one-off run of the image).
 * Both are kept because each covers the other's miss, and a miss here would leave care-files open
 * on a self-hosted box while the flag store is unreadable.
 */
export function isSelfHosted(input: { encoreEnvName: string; selfHostMarker?: string }): boolean {
  return isSelfHostMarker(input.selfHostMarker) || isSelfHostEnv(input.encoreEnvName);
}

/**
 * The decision, in this order:
 * 1. No scanner here: refused (`scanner_missing`), whatever the flag says (ACA-2192, unchanged).
 * 2. The store answered: ON refuses (`refused_by_flag`), OFF is open.
 * 3. The store could not answer (a thrown read or a catalogue-only answer): self-hosted (the marker
 *    `ACADEMORIX_SELFHOST=1` OR an environment name with `selfhost`, see `isSelfHosted`) refused
 *    (`flag_unreadable_selfhost`); elsewhere open, the catalogue default (OFF everywhere), so a
 *    config outage on Encore Cloud, where the scanner gate in step 1 already fails closed on its
 *    own, does not stop every upload.
 */
export function careUploadDecision(input: {
  scanner: boolean;
  flag: CareFlagRead;
  encoreEnvName: string;
  /** The raw value of `ACADEMORIX_SELFHOST` (undefined when unset). */
  selfHostMarker?: string;
}): CareUploadDecision {
  if (!input.scanner) return { open: false, reason: "scanner_missing" };
  const f = input.flag;
  if (f.ok && f.source === "store")
    return f.on ? { open: false, reason: "refused_by_flag" } : { open: true, reason: null };
  if (isSelfHosted(input)) return { open: false, reason: "flag_unreadable_selfhost" };
  return { open: true, reason: null };
}
