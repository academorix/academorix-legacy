/**
 * @file care-upload-gate.function.ts
 * @description Purpose: the decision whether a `care-files` write may happen here (ACA-3142): an
 * upload, an upload link, a server-side store or a copy into the bucket. Refusals: no virus scanner
 * in this environment (ACA-2192, `scanAvailable()`); the platform flag
 * `files.careFiles.requireScanner` ON; and, on a self-hosted environment, the self-host guard (CTO
 * ruling 2 Dec, flag-off fails closed: care files are special category, so a self-host must not
 * depend on someone remembering the runbook step that turns the flag ON). A production self-host
 * behaves as scanner-required whatever the flag says (OFF or unreadable refuses too); a staging
 * self-host does the same unless its `.env` carries the exact override
 * `ACADEMORIX_ALLOW_CARE_UPLOADS_WITHOUT_SCANNER=staging`, which production ignores. Encore Cloud
 * (no self-host signal) is unchanged. The boot finding (`careFilesBootFinding`) is what the files
 * service logs at startup when the guard holds and the flag is OFF or unreadable.
 * Boundary: pure, no I/O and no Encore import (plain Vitest holds it); `#lib/seed/policy` is pure
 * too. The caller reads the scanner state, the flag, the Encore environment and the two process
 * variables (`actions/scan.action.ts`).
 * Runtime: node (services).
 * Governing contract: Linear ACA-3142 (Refs ACA-3137, ACA-3076), ACA-3973 (exact self-host names);
 * packages/academorix/api/src/core/flags.ts (`files.careFiles.requireScanner`).
 */
import { isSelfhostEnvName, isSelfhostMarker } from "@academorix/domain";

import { isProduction } from "#lib/seed/policy";

/** The platform flag: ON refuses every care-files write. OFF by default in every environment. */
export const CARE_FILES_REQUIRE_SCANNER_FLAG = "files.careFiles.requireScanner";

/**
 * The staging self-host override (CTO ruling 2 Dec): with exactly `staging` as its value, a
 * non-production self-host follows the flag (OFF open, ON refused, unreadable refused). Any other
 * value is no override. A production self-host ignores it (and logs that it did).
 */
export const CARE_UPLOADS_WITHOUT_SCANNER_ENV = "ACADEMORIX_ALLOW_CARE_UPLOADS_WITHOUT_SCANNER";

/** The one value of `ACADEMORIX_ALLOW_CARE_UPLOADS_WITHOUT_SCANNER` that is an override. */
export const CARE_UPLOADS_WITHOUT_SCANNER_VALUE = "staging";

/**
 * Why a care-files write was refused. Written out (never computed over a const array): it is
 * logged and may reach an Encore response.
 * - `scanner_missing`: no virus scanner is configured here (ACA-2192).
 * - `refused_by_flag`: the flag store holds `files.careFiles.requireScanner` ON.
 * - `flag_unreadable_selfhost`: the flag could not be read from the store on a self-hosted
 *   environment: refused (fail closed).
 * - `selfhost_requires_scanner`: the store holds the flag OFF on a self-hosted environment the
 *   guard holds (production, or staging without the override): refused, the guard behaves as if
 *   the flag were ON.
 * - `region_unknown` (ACA-3982): the cell has no active region (a self-host whose
 *   `ACADEMORIX_SELFHOST_REGION` is unset or not a region the model knows): refused, never written
 *   to a bucket in a default region.
 */
export type CareUploadRefusal =
  | "scanner_missing"
  | "refused_by_flag"
  | "flag_unreadable_selfhost"
  | "selfhost_requires_scanner"
  | "region_unknown";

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
 * Where this process runs, for the gate:
 * - `encore_cloud`: no self-host signal; the gate is as it was before the guard.
 * - `selfhost_enforced`: self-hosted, and the guard holds: a production self-host always, a
 *   non-production one without the exact staging override. Behaves as scanner-required.
 * - `selfhost_staging_override`: a non-production self-host with
 *   `ACADEMORIX_ALLOW_CARE_UPLOADS_WITHOUT_SCANNER=staging`: follows the flag; unreadable refuses.
 */
export type CareSelfHostPosture =
  | "encore_cloud"
  | "selfhost_enforced"
  | "selfhost_staging_override";

/**
 * The environment facts the gate reads. `name`, `type` and `cloud` are Encore's
 * `appMeta().environment`; the two strings are the raw process variables (undefined when unset).
 */
export interface CareGateEnvironment {
  name: string;
  type: string;
  cloud: string;
  /** The raw value of `ACADEMORIX_SELFHOST`. */
  selfHostMarker?: string;
  /** The raw value of `ACADEMORIX_ALLOW_CARE_UPLOADS_WITHOUT_SCANNER`. */
  allowWithoutScanner?: string;
}

/** The posture and the two facts behind it, for the gate and the boot log. */
export interface CareSelfHostGuard {
  posture: CareSelfHostPosture;
  /** The repo's production rule (`#lib/seed/policy` `isProduction`), on a self-host only. */
  production: boolean;
  /** A production self-host carries an override variable, which it ignores. */
  overrideIgnored: boolean;
}

/**
 * Whether an Encore environment name is a self-hosted one: exactly `production-selfhost` or
 * `staging-selfhost` (ACA-3973, CTO 3 Dec). The ONE shared rule, `isSelfhostEnvName` in
 * `@academorix/domain` (ACA-3137 h5), never a pattern: a lookalike (`selfhost-dev`, `my-selfhost`,
 * `production-selfhost-x`, `PRODUCTION-SELFHOST`, `staging-self-host`), an empty name and an unset
 * one are not self-hosted by name, so they never take the self-host path for special-category care
 * files. The marker `ACADEMORIX_SELFHOST=1` is the other, independent signal (`isSelfHosted`).
 */
export function isSelfHostEnv(encoreEnvName: string | null | undefined): boolean {
  return isSelfhostEnvName(encoreEnvName);
}

/**
 * Whether this process runs self-hosted. Two independent signals, either one is enough:
 * - the marker, exactly `ACADEMORIX_SELFHOST=1` (`isSelfhostMarker`, the region model's one marker
 *   helper, ACA-3982 r2; the approved one: the self-host compose file sets it on the
 *   app container, so it holds even if an environment is named without `selfhost`);
 * - the Encore environment name is exactly `production-selfhost` or `staging-selfhost`
 *   (`isSelfHostEnv`; holds even if a container is started without the compose file's environment,
 *   e.g. the production host's `academorix-up`, or a one-off run). A lookalike name is not one.
 * Both are kept because each covers the other's miss.
 */
export function isSelfHosted(input: { encoreEnvName: string; selfHostMarker?: string }): boolean {
  return isSelfhostMarker(input.selfHostMarker) || isSelfHostEnv(input.encoreEnvName);
}

/** Whether the staging override is set: exactly `staging` (no trimming, no other value). */
export function isStagingOverride(value: string | undefined): boolean {
  return value === CARE_UPLOADS_WITHOUT_SCANNER_VALUE;
}

/**
 * The self-host guard's posture. Production is decided the way the rest of the services decide it
 * (`isProduction` in `#lib/seed/policy`, which `providerEnvKind` and the Stripe guard use): a name
 * `production` / `prod` or `production-*` / `prod-*` whatever the type, or an Encore type
 * `production` outside the staging family. So `production-selfhost` (type production, RUNBOOK-PROD
 * §1) is production and `staging-selfhost` (type development, the compose profile) is not. A
 * self-host that is not production counts as staging: it needs the override to follow the flag.
 */
export function careSelfHostGuard(env: CareGateEnvironment): CareSelfHostGuard {
  if (!isSelfHosted({ encoreEnvName: env.name, selfHostMarker: env.selfHostMarker }))
    return { posture: "encore_cloud", production: false, overrideIgnored: false };
  const production = isProduction({ name: env.name, type: env.type, cloud: env.cloud });
  if (production)
    return {
      posture: "selfhost_enforced",
      production,
      overrideIgnored: (env.allowWithoutScanner ?? "") !== "",
    };
  return {
    posture: isStagingOverride(env.allowWithoutScanner)
      ? "selfhost_staging_override"
      : "selfhost_enforced",
    production,
    overrideIgnored: false,
  };
}

/**
 * The decision, in this order:
 * 1. No scanner here: refused (`scanner_missing`), whatever the flag says (ACA-2192, unchanged).
 * 1a. No active region (ACA-3982, `activeRegion` empty or absent: the caller passes
 *    `activeRegionFor` the environment): refused (`region_unknown`), everywhere. Fail closed: an
 *    absent value refuses too.
 * 2. The store answered ON: refused (`refused_by_flag`), everywhere.
 * 3. Encore Cloud: the store's OFF is open, and an unreadable flag is open too (the catalogue
 *    default, OFF), so a config outage there, where step 1 already fails closed, does not stop
 *    every upload. Unchanged by the guard.
 * 4. A self-host: an unreadable flag (a thrown read or a catalogue-only answer) refuses
 *    (`flag_unreadable_selfhost`). The store's OFF refuses where the guard holds
 *    (`selfhost_requires_scanner`) and is open only under the staging override.
 */
export function careUploadDecision(input: {
  scanner: boolean;
  flag: CareFlagRead;
  env: CareGateEnvironment;
  /** The cell's active cloud region (ACA-3982); null or absent = unknown = refused. */
  activeRegion?: string | null;
}): CareUploadDecision {
  if (!input.scanner) return { open: false, reason: "scanner_missing" };
  if (!input.activeRegion) return { open: false, reason: "region_unknown" };
  const f = input.flag;
  const answered = f.ok && f.source === "store";
  if (answered && f.on) return { open: false, reason: "refused_by_flag" };
  const { posture } = careSelfHostGuard(input.env);
  if (posture === "encore_cloud") return { open: true, reason: null };
  if (!answered) return { open: false, reason: "flag_unreadable_selfhost" };
  if (posture === "selfhost_enforced") return { open: false, reason: "selfhost_requires_scanner" };
  return { open: true, reason: null };
}

/**
 * What the files service logs at startup about the guard (null: nothing). Written out: it is
 * logged.
 * - `error`: the guard holds and the flag is OFF or unreadable. Every care-files write is refused
 *   until the flag is ON (and stays refused after, as the flag ON refuses too); the message names
 *   the flag so the operator sees what to set.
 * - `warn`: the staging override is in use (uploads follow the flag, with no scanner), or a
 *   production self-host carries the override, which it ignores.
 * - `info`: the guard holds and the flag is ON: care-files writes refused, as configured.
 */
export interface CareBootFinding {
  level: "error" | "warn" | "info";
  code:
    | "files_care_selfhost_flag_off"
    | "files_care_selfhost_flag_unreadable"
    | "files_care_selfhost_override_ignored"
    | "files_care_selfhost_staging_override"
    | "files_care_selfhost_refusing";
  message: string;
}

/** The startup findings for this environment and one read of the flag (empty on Encore Cloud). */
export function careFilesBootFindings(
  env: CareGateEnvironment,
  flag: CareFlagRead,
): CareBootFinding[] {
  const guard = careSelfHostGuard(env);
  if (guard.posture === "encore_cloud") return [];
  const out: CareBootFinding[] = [];
  const where = guard.production ? "production self-host" : "staging self-host";
  if (guard.overrideIgnored)
    out.push({
      level: "warn",
      code: "files_care_selfhost_override_ignored",
      message: `files: ${CARE_UPLOADS_WITHOUT_SCANNER_ENV} is set on a ${where} and is ignored there; care-files writes stay refused`,
    });
  const answered = flag.ok && flag.source === "store";
  if (guard.posture === "selfhost_staging_override") {
    out.push({
      level: "warn",
      code: "files_care_selfhost_staging_override",
      message: `files: ${CARE_UPLOADS_WITHOUT_SCANNER_ENV}=${CARE_UPLOADS_WITHOUT_SCANNER_VALUE} on a ${where}: care-files writes follow ${CARE_FILES_REQUIRE_SCANNER_FLAG} (OFF accepts uploads without a virus scanner)`,
    });
    if (!answered)
      out.push({
        level: "error",
        code: "files_care_selfhost_flag_unreadable",
        message: `files: ${CARE_FILES_REQUIRE_SCANNER_FLAG} could not be read on a ${where}: every care-files write is refused until it can be`,
      });
    return out;
  }
  if (!answered)
    out.push({
      level: "error",
      code: "files_care_selfhost_flag_unreadable",
      message: `files: ${CARE_FILES_REQUIRE_SCANNER_FLAG} could not be read on a ${where}: every care-files write is refused (no virus scanner on a self-host); turn ${CARE_FILES_REQUIRE_SCANNER_FLAG} ON`,
    });
  else if (!flag.on)
    out.push({
      level: "error",
      code: "files_care_selfhost_flag_off",
      message: `files: ${CARE_FILES_REQUIRE_SCANNER_FLAG} is OFF on a ${where}: every care-files write is refused anyway (no virus scanner on a self-host); turn ${CARE_FILES_REQUIRE_SCANNER_FLAG} ON`,
    });
  else
    out.push({
      level: "info",
      code: "files_care_selfhost_refusing",
      message: `files: ${CARE_FILES_REQUIRE_SCANNER_FLAG} is ON on a ${where}: care-files writes are refused`,
    });
  return out;
}
