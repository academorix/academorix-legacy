/**
 * @file dsl-refusal-flag.ts
 * @description Reads the ACA-2911 platform flag (`iam.dslRefusalReplay`): OFF in production. On, a
 * refused safeguarding lead grant whose confirmation request is already waiting for an owner (the
 * same request retried) does not send the academy's owners a second "confirmation needed" notice;
 * the refusal itself, the audit line and the stored request are unchanged. Off (or a read that
 * fails), iam behaves as before: every refusal notifies.
 *
 * Purpose: one per-request read of the flag for the refusal path.
 * Boundary: platform-wide (no academy or user can switch it); never logs a value.
 * Runtime: Encore service (iam).
 * Governing contract: Linear ACA-2911; packages/academorix/api/src/core/flags.ts.
 */
import { config } from "~encore/clients";

/** The platform flag behind the idempotent refusal replay (ACA-2911). */
export const DSL_REFUSAL_REPLAY_FLAG = "iam.dslRefusalReplay";

/** Whether a retried refusal stays quiet now (false when the flag can't be read). */
export async function dslRefusalReplayOn(): Promise<boolean> {
  try {
    return (await config.platformCapabilityFlag({ key: DSL_REFUSAL_REPLAY_FLAG })).on;
  } catch {
    return false;
  }
}
