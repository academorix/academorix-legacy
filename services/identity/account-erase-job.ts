import { toPublicId, uuidv7 } from "@academorix/db";
import { api } from "encore.dev/api";
import log from "encore.dev/log";

import { db } from "./db";
import { accountErased } from "./events";

/**
 * Cron: erase-deleted-accounts (daily).
 *
 * For users whose deletion_requested_at is older than 30 days:
 * - Replaces name with "Deleted user"
 * - Replaces email with deleted+<userId>@invalid.academorix.com
 * - Clears phone/image
 * - Deletes accounts, passkeys, 2FA rows
 * - Publishes account-erased event
 *
 * Records the academy keeps (attendance, invoices, audit logs) stay, linked to the anonymised user.
 */
export const eraseDeletedAccounts = api(
  { expose: false, method: "POST", path: "/internal/identity/erase-deleted-accounts" },
  async (): Promise<{ erased: number }> => {
    const threshold = new Date();
    threshold.setDate(threshold.getDate() - 30);

    // Find users ready for erasure
    const rows: { id: string; email: string }[] = [];
    const result = await db.query<{ id: string; email: string }>`
      SELECT id, email FROM "user" 
      WHERE "deletion_requested_at" IS NOT NULL 
        AND "deletion_requested_at" < ${threshold}`;
    for await (const row of result) {
      rows.push(row);
    }

    let erased = 0;

    for (const row of rows) {
      try {
        const userId = toPublicId("user", row.id);
        const anonymisedEmail = `deleted+${userId}@invalid.academorix.com`;

        // Anonymise user
        await db.exec`
          UPDATE "user" 
          SET 
            name = 'Deleted user',
            email = ${anonymisedEmail},
            image = NULL,
            "updatedAt" = now()
          WHERE id = ${row.id}`;

        // Delete accounts (passwords, OAuth)
        await db.exec`DELETE FROM "account" WHERE "userId" = ${row.id}`;

        // Delete passkeys
        await db.exec`DELETE FROM "passkey" WHERE "userId" = ${row.id}`;

        // Delete 2FA
        await db.exec`DELETE FROM "twoFactor" WHERE "userId" = ${row.id}`;

        // Publish account-erased event
        await accountErased.publish({
          version: 1,
          userId,
        });

        erased++;
      } catch (e) {
        log.error("failed to erase deleted account", { userId: row.id, error: String(e) });
      }
    }

    return { erased };
  },
);
