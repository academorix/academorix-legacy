import { toPublicId } from "@academorix/db";
import { RETENTION_WINDOWS } from "@academorix/domain";
import { api } from "encore.dev/api";
import { error } from "encore.dev/log";

import { db } from "./db";
import { sendDeletionMail, type DeletionContact } from "./account-deletion-mail";
import { accountErased } from "./events";
import { retentionWindowDays } from "./retention-window";
import { eraseSignInResidue } from "./sign-in-residue";
import { UAE_PASS_PROVIDER_ID } from "./uae-pass";

/**
 * Days within which a deletion request is erased (Legal v2.2: "individual deletion within 30
 * days"; the privacy notice, the delete-account page and the apps say the same): the platform
 * setting `retention.account.deletionGraceDays`, pinned to this default (its bounds are the default).
 */
export const ERASE_WITHIN_DAYS = RETENTION_WINDOWS["retention.account.deletionGraceDays"].default;

/**
 * How long before that deadline the hourly sweep (jobs.ts) erases an account: two runs, so the
 * erasure lands inside the window even when one run fails. An account is erased between
 * `ERASE_WITHIN_DAYS` days minus this lead and `ERASE_WITHIN_DAYS` days after the request, never later.
 */
export const ERASE_SWEEP_LEAD_MS = 2 * 3_600_000;

/** The request time at or before which an account is due now (pure; `now` and the days given). */
export function eraseThreshold(now: number, withinDays: number): Date {
  return new Date(now - withinDays * 86_400_000 + ERASE_SWEEP_LEAD_MS);
}

/**
 * Cron: erase-deleted-accounts (hourly).
 *
 * For each user whose deletion was requested long enough ago that a later sweep could miss the
 * 30-day deadline ({@link eraseThreshold}) and who is not erased yet, in ONE transaction:
 * - name → "Deleted user", email → deleted+<usr_…>@invalid.academorix.com, image cleared;
 * - accounts (passwords, OAuth), passkeys, 2FA and any session deleted;
 * - unused sign-in links and codes that carry the id, address or number (`verification`), and
 *   Ops request rows, deleted (sign-in-residue.ts);
 * - `erased_at` stamped, so the account is never erased or announced again;
 * - `account-erased` published before the commit: a failed publish rolls the erasure back and
 *   the next run retries (at-least-once, like the topic).
 *
 * identity stores no phone number (contact phones live in the academies' records). Their owners
 * react to `account-erased`: people clears the guardian contact copy and the athlete login link
 * (`academy/people/member-erasure.ts`), commerce the saved-card details
 * (`money/commerce/member-erasure.ts`), and messaging, safety, notifications, assistant, ai and
 * community their own copies. Records the academy keeps (attendance, invoices, consents, audit
 * logs) stay, linked to the anonymised user.
 */
export const eraseDeletedAccounts = api(
  { expose: false, method: "POST", path: "/internal/identity/erase-deleted-accounts" },
  async (): Promise<{ erased: number }> => {
    const withinDays = await retentionWindowDays("retention.account.deletionGraceDays");
    const threshold = eraseThreshold(Date.now(), withinDays);

    const ids: string[] = [];
    for await (const row of db.query<{ id: string }>`
      SELECT id FROM "user"
      WHERE "deletion_requested_at" IS NOT NULL
        AND "deletion_requested_at" <= ${threshold}
        AND "erased_at" IS NULL`)
      ids.push(row.id);

    let erased = 0;
    for (const id of ids) {
      const userId = toPublicId("user", id);
      // The address and name are read before the anonymisation: the "erased" email needs them.
      const contact = await db.queryRow<DeletionContact>`
        SELECT email, name, locale FROM "user" WHERE id = ${id}`;
      // The number too: a phone code row names it in its identifier (sign-in-residue.ts).
      const phone = await db.queryRow<{ phoneNumber: string | null }>`
        SELECT "phoneNumber" FROM "user" WHERE id = ${id}`;
      const tx = await db.begin();
      try {
        const claimed = await tx.queryRow<{ id: string }>`
          UPDATE "user"
          SET name = 'Deleted user',
              email = ${`deleted+${userId}@invalid.academorix.com`},
              image = NULL,
              "phoneNumber" = NULL,
              "phoneNumberVerified" = NULL,
              "preferredName" = NULL,
              "avatarChoice" = NULL,
              "avatar" = NULL,
              "erased_at" = now(),
              "updatedAt" = now()
          WHERE id = ${id} AND "erased_at" IS NULL
          RETURNING id`;
        if (!claimed) {
          await tx.rollback(); // a concurrent run erased it first
          continue;
        }
        // UAE PASS level + verified names go with the account (ADR 0011 §11).
        await tx.exec`
          DELETE FROM uae_pass_links WHERE uuid IN (
            SELECT "accountId" FROM "account" WHERE "userId" = ${id} AND "providerId" = ${UAE_PASS_PROVIDER_ID})`;
        await tx.exec`DELETE FROM "account" WHERE "userId" = ${id}`;
        await tx.exec`DELETE FROM "passkey" WHERE "userId" = ${id}`;
        await tx.exec`DELETE FROM "twoFactor" WHERE "userId" = ${id}`;
        await tx.exec`DELETE FROM "session" WHERE "userId" = ${id}`;
        // Unused links and codes that still carry the id, address or number (ACA-1450).
        await eraseSignInResidue(tx, {
          id,
          email: contact?.email ?? null,
          phoneNumber: phone?.phoneNumber ?? null,
        });
        await accountErased.publish({ version: 1, userId });
        await tx.commit();
        erased++;
        await sendDeletionMail("account_erased", contact, `${userId}:erased`);
      } catch (e) {
        await tx.rollback().catch(() => undefined);
        error("failed to erase deleted account", { userId, error: String(e) });
      }
    }

    return { erased };
  },
);
