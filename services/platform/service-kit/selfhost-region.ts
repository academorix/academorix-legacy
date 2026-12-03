/**
 * The self-hosted host's region (ACA-3137): `ACADEMORIX_SELFHOST_REGION`, which production-selfhost's
 * `academorix-up` sets from the stack's region (infra/selfhost/src/app-stack.ts, RUNBOOK-PROD.md
 * "Interim EU hosting"). Encore Cloud never sets it. Its own file with no imports, so ./env-config.ts
 * reads it without loading anything else; ./residency-interim.ts decides what it means.
 */

/** The host's region variable (the one environment read of this module). */
export const SELFHOST_REGION_ENV = "ACADEMORIX_SELFHOST_REGION";

/** The cloud region the self-hosted host says it runs in; undefined when it says nothing. */
export function readSelfhostRegion(): string | undefined {
  return process.env[SELFHOST_REGION_ENV];
}
