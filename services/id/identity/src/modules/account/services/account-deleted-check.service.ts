import { db } from "../../../infra/database";
import { coded } from "#lib/errors";

/*
 * Sign-in refusal for deleted and merged accounts.
 * Better Auth's session.create.before hook checks deletion_requested_at and merged_into and refuses.
 */

/** Stable message for a closed merged account (ACA-2777): it names no other account. */
export const ACCOUNT_MERGED_MESSAGE =
  "this account was merged into another one; sign in with the account you kept";

/**
 * Checks if the user has requested account deletion, or was merged into another account and closed
 * (ACA-2777: no session is ever made for it again, whatever credential reached here).
 * Called from session.create.before hook to refuse sign-in.
 */
export async function refuseDeletedAccount(userId: string): Promise<void> {
  const user = await db.queryRow<{
    deletion_requested_at: Date | null;
    merged_into: string | null;
  }>`
    SELECT "deletion_requested_at", merged_into FROM "user" WHERE id = ${userId}`;

  if (user?.deletion_requested_at) {
    throw coded.permissionDenied("identity_account_deleted", "account deleted");
  }
  if (user?.merged_into) {
    throw coded.permissionDenied("identity_account_merged", ACCOUNT_MERGED_MESSAGE);
  }
}
