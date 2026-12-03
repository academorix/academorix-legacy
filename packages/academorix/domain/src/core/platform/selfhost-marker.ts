/*
 * The self-host marker (ACA-3137; ACA-3982 waves r2 and r3, CTO 3 Dec): the self-host compose file
 * and the production stack's `academorix-up` run the app container with `ACADEMORIX_SELFHOST=1`.
 * Encore Cloud never sets it.
 *
 * ONE definition, in its own file with no imports, so both sides read the same constants: the
 * backend through the region model (`data-regions.ts` re-exports all three, `@academorix/domain`),
 * and the production-selfhost CDK app that SETS it on the container (`infra/selfhost/src/config.ts`
 * `SELFHOST_MARKER`, which imports this file by path and defines nothing of its own).
 */

/** The self-host marker variable. */
export const SELFHOST_MARKER_NAME = "ACADEMORIX_SELFHOST";

/** The one value of {@link SELFHOST_MARKER_NAME} that is the marker. */
export const SELFHOST_MARKER_VALUE = "1";

/**
 * Whether a raw `ACADEMORIX_SELFHOST` value is the self-host marker (ACA-3982 wave r2): exactly `"1"`.
 * No trimming, no case folding, no other truthy word: `" 1 "`, `"true"` and `"yes"` are not the
 * marker (and the boot check refuses them, `selfhostBootRefusal` in `data-regions.ts`). The ONE
 * marker helper: every reader of the variable (cron gateway, care-files gate, AWS runtime, active
 * region) decides with it.
 */
export function isSelfhostMarker(value: string | null | undefined): boolean {
  return value === SELFHOST_MARKER_VALUE;
}

/**
 * The host's expected environment name (ACA-3982 fix round 1): the self-host compose file and the
 * production stack's `academorix-up` run every container of the backend image with this variable set
 * to the stack's exact name (`staging-selfhost` / `production-selfhost`). The Encore environment name
 * itself is baked into the image (its infra config's env_name), so this variable never sets it: the
 * boot check refuses when the variable is set and differs from the baked name (an image built under
 * the other name, run on this host), and `migrate.sh` refuses the same way against its image.
 * Encore Cloud never sets it.
 */
export const SELFHOST_ENV_NAME_VAR = "ACADEMORIX_SELFHOST_ENV_NAME";
