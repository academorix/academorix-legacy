import { warn } from "encore.dev/log";
import { config } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { coded } from "../../../../../../platform/service-kit/errors";
import { db } from "../../../database/database";

/*
 * ACA-2771: the platform flag `identity.accountChanges` (packages/academorix/api/src/core/flags.ts) behind
 * the person's own change of email and password and an owner's or admin's proposed change. A kill
 * switch read per request: off, or a store that cannot be read, and those endpoints answer not_found
 * as if they did not exist. The undo link ("This wasn't me") is never behind it: switching the flag
 * off must not strand a change already made. On in development and staging; OFF in production until
 * the change-email boards exist (ACA-2786 item 2) and the flows have passed their staging run.
 */

export const ACCOUNT_CHANGES_FLAG = "identity.accountChanges";

/** Whether the flows are switched on: only an answer from the flag store is a reading. */
async function readAccountChangesFlag(): Promise<boolean> {
  try {
    const answer = await config.platformCapabilityFlag({ key: ACCOUNT_CHANGES_FLAG });
    return answer.source === "store" && answer.on;
  } catch (e) {
    warn("account changes: flag unreadable; the endpoints stay dark", {
      error: e instanceof Error ? e.name : "error",
    });
    return false;
  }
}

/** Where the flag is read; a test switches it in its own process by replacing `flag`. */
export const accountChangesGate: { flag: () => Promise<boolean> } = {
  flag: readAccountChangesFlag,
};

/** not_found unless the flag is on. */
export async function requireAccountChanges(): Promise<void> {
  if (!(await accountChangesGate.flag()))
    throw coded.notFound("identity_account_changes_unavailable", "not found");
}

/**
 * The person's own account changes are made by the person, signed in: never inside a support
 * (impersonation) session, never with an academy API key or AuthData built for a job.
 */
export function refuseNonPerson(a: AuthData): void {
  if (a.actingFor)
    throw coded.permissionDenied(
      "identity_not_available_in_support_session",
      "not available in a support session",
    );
  if (a.method === "api_key" || a.readOnly === true || a.purpose)
    throw coded.permissionDenied(
      "identity_account_change_person_only",
      "only the person, signed in, can change their account",
    );
}

/** Whether the account has a factor to prove (the step-up's "turn one on" hint). */
export async function enrolledOf(userUuid: string): Promise<{ enrolled: boolean }> {
  const row = await db.queryRow<{ passkeys: number; totp: boolean | null }>`
    SELECT (SELECT count(*)::int FROM passkey WHERE "userId" = ${userUuid}) AS passkeys,
           (SELECT "twoFactorEnabled" FROM "user" WHERE id = ${userUuid}) AS totp`;
  return { enrolled: (row?.passkeys ?? 0) > 0 || row?.totp === true };
}
