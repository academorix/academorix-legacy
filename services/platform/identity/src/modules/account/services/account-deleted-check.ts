import { db } from "../../../infra/database";
import { coded } from "../../../../../../lib/errors";

/*
 * Sign-in refusal for deleted accounts.
 * Better Auth's session.create.before hook checks deletion_requested_at and refuses.
 */

/**
 * Checks if the user has requested account deletion.
 * Called from session.create.before hook to refuse sign-in.
 */
export async function refuseDeletedAccount(userId: string): Promise<void> {
  const user = await db.queryRow<{ deletion_requested_at: Date | null }>`
    SELECT "deletion_requested_at" FROM "user" WHERE id = ${userId}`;

  if (user?.deletion_requested_at) {
    throw coded.permissionDenied("identity_account_deleted", "account deleted");
  }
}
