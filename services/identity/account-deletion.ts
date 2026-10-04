import { fromPublicId } from "@academorix/db";
import { api, APIError, type Header } from "encore.dev/api";

import type { AuthData } from "../lib/auth-data";
import { caller } from "../lib/authz";
import { guard } from "../lib/errors";
import { idempotent } from "../lib/idempotency";
import { db } from "./db";
import { idempotencyStore } from "./cache";
import { accountDeletionRequested } from "./events";

/**
 * `POST /identity/me/deletion` — request account deletion.
 *
 * Sets `deletion_requested_at = now()` for the caller (from AuthData, never from input),
 * deletes all the caller's sessions, and publishes `account-deletion-requested`.
 * A second call is a no-op (200). Sign-in is refused for users with this flag set.
 * A daily cron erases the account data 30 days later.
 */
export const requestDeletion = api(
  { expose: true, auth: true, method: "POST", path: "/identity/me/deletion" },
  async (req: { idempotencyKey: Header<"Idempotency-Key"> }): Promise<void> =>
    guard(async () => {
      const a = caller();
      return idempotent(
        idempotencyStore,
        { tenant: null, op: `requestDeletion:${a.userID}`, key: req.idempotencyKey },
        async () => {
          const userUuid = fromPublicId("user", a.userID);

          // Check if already requested (no-op 200 on second call)
          const existing = await db.queryRow<{ deletion_requested_at: Date | null }>`
            SELECT "deletion_requested_at" FROM "user" WHERE id = ${userUuid}`;

          if (existing?.deletion_requested_at) {
            // Already requested, no-op (success)
            return;
          }

          // Set deletion_requested_at
          const now = new Date();
          await db.exec`
            UPDATE "user" 
            SET "deletion_requested_at" = ${now}, "updatedAt" = now()
            WHERE id = ${userUuid}`;

          // Delete all sessions for this user
          await db.exec`
            DELETE FROM "session" 
            WHERE "userId" = ${userUuid}`;

          // Publish account-deletion-requested event
          await accountDeletionRequested.publish({
            version: 1,
            userId: a.userID,
            requestedAt: now.toISOString(),
          });
        },
      );
    }),
);
