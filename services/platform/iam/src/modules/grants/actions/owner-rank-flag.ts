/**
 * @file owner-rank-flag.ts
 * @description Reads the ACA-2894 platform flag (`iam.ownerRank`): on in development and staging,
 * off in production until the staging run. On, only an owner gives owner rank (owner-rank.ts) and
 * an owner made by the giver, the grantee or whoever asked them in the last 90 days is not a
 * different owner for the safeguarding lead confirmation (dsl-nominations-rules.ts
 * `selfMadeOwners`). Off (a reading from the flag store or its defaults), both rules stand down and
 * iam behaves as before ACA-2894. A read that fails keeps the guards on: a security guard fails
 * closed.
 *
 * Purpose: one per-request read of the flag for every iam path the rules touch.
 * Boundary: platform-wide (no academy or user can switch it); never logs a value.
 * Runtime: Encore service (iam).
 * Governing contract: Linear ACA-2894; packages/academorix/api/src/core/flags.ts.
 */
import { config } from "~encore/clients";

import { OWNER_RANK_FLAG } from "./owner-rank";

/** Whether the ACA-2894 guards apply now (true when the flag can't be read). */
export async function ownerRankOn(): Promise<boolean> {
  try {
    return (await config.platformCapabilityFlag({ key: OWNER_RANK_FLAG })).on;
  } catch {
    return true;
  }
}
