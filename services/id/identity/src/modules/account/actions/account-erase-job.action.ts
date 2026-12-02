import { toPublicId } from "@academorix/db";
import { RETENTION_WINDOWS } from "@academorix/domain";
import { api } from "encore.dev/api";
import { error } from "encore.dev/log";

import { db } from "../../../infra/database";
import { endAccountAccess } from "../../identity/actions/account-deletion-access";
import { sendDeletionMail, type DeletionContact } from "../services/account-deletion-mail.service";
import { ACCOUNT_ERASE_FAILED_LOG } from "../../identity/actions/account-erase-log";
import { accountErased } from "../../../infra/topics";
import { retentionWindowDays } from "../../identity/services/retention-window.service";
import { eraseSignInResidue } from "../../sign_in/actions/sign-in-residue.action";
import { UAE_PASS_PROVIDER_ID } from "../../identity/services/uae-pass.service";

/**
 * The promise: days within which a deletion request is fully erased (Legal v2.2: "individual
 * deletion within 30 days"; the privacy notice, the delete-account page, the apps and the emails
 * state it). The platform setting `retention.account.deletionGraceDays`, pinned to this default.
 * The sweep does not wait for this deadline: it erases {@link ERASE_MARGIN_DAYS} earlier.
 */
export const ERASE_WITHIN_DAYS = RETENTION_WINDOWS["retention.account.deletionGraceDays"].default;

/**
 * Days before the promised deadline at which the sweep erases an account: the room left for
 * everything after the threshold to finish by day 30 — missed or failed hourly runs (jobs.ts), the
 * time a run takes, and every `account-erased` subscriber's retries (`ACCOUNT_ERASED_RETRY`,
 * `lib/account-erased-retry.ts`, about seven hours at worst). account-erase-job.test.ts checks
 * the budget fits.
 */
export const ERASE_MARGIN_DAYS = 2;

/** Days after the request at which the sweep erases an account: 30 promised less 2 of margin, 28. */
export const ERASE_AFTER_DAYS = ERASE_WITHIN_DAYS - ERASE_MARGIN_DAYS;

/**
 * The request time at or before which an account is due now (pure): `promiseDays` (the setting)
 * less {@link ERASE_MARGIN_DAYS} before `now`.
 */
export function eraseThreshold(now: number, promiseDays: number): Date {
  return new Date(now - (promiseDays - ERASE_MARGIN_DAYS) * 86_400_000);
}

/**
 * Cron: erase-deleted-accounts (hourly).
 *
 * For each user whose deletion was requested at least {@link ERASE_AFTER_DAYS} days ago (28: the
 * 30 days promised less the 2-day margin, {@link eraseThreshold}) and who is not erased yet, oldest
 * request first, in ONE transaction:
 * - name → "Deleted user", email → deleted+<usr_…>@invalid.academorix.com, image cleared;
 * - accounts (passwords, OAuth), passkeys, device keys (ACA-810), 2FA and any session deleted;
 * - unused sign-in links and codes that carry the id, address or number (`verification`), and
 *   Ops request rows, deleted (sign-in-residue.ts);
 * - `erased_at` stamped, so the account is never erased or announced again;
 * - before the transaction, the person's access to every academy is ended again (ACA-2769,
 *   account-deletion-access.ts; a no-op when the request already ended it): memberships, grants,
 *   API keys, invites and feeds. If an academy fails, the account is not erased this run: the
 *   failure pages the on-call like any failed erase ({@link ACCOUNT_ERASE_FAILED_LOG}) and the next
 *   hourly run tries again, inside the 2-day margin;
 * - `account-erased` published before the commit: a failed publish rolls the erasure back and
 *   the next run retries (at-least-once, like the topic).
 *
 * identity stores no phone number (contact phones live in the academies' records). Their owners
 * react to `account-erased`: people clears the guardian contact copy and the athlete login link
 * (`academorix/people/src/modules/guardians/listeners/member-erasure.listener.ts`), commerce the saved-card details
 * (`pay/commerce/src/modules/commerce/listeners/member-erasure.listener.ts`), and workforce, medical, safety, mediaday, community,
 * marketing (site operations and site asks), messaging, assistant, reports, ai, notifications and
 * tenancy (custom domains, requirements, staff photos) their own copies: the seventeen
 * subscriptions in `ACCOUNT_ERASED_SUBSCRIPTIONS`. Every one of them retries on
 * `ACCOUNT_ERASED_RETRY` (`platform/service-kit/account-erased-retry.ts`: hours at worst, inside the 2-day margin)
 * and logs the alert `identity.account_erased_dead_letter` on every failure of its last attempts
 * (from attempt 18 of 21), before the message dead-letters; the Better Stack log alert on it pages
 * the on-call (incident runbook §5). A failed erase here logs {@link ACCOUNT_ERASE_FAILED_LOG},
 * which pages the same on-call; the next hourly run tries that account again.
 * Records the academy keeps (attendance, invoices, consents, audit logs) stay, linked to the
 * anonymised user.
 *
 * Timeline of one request (account-erase-job.test.ts): requested at T; due from T + 28 days; the
 * next hourly run (at most an hour later, more if runs fail) erases it; the subscribers finish
 * within hours; everything is gone before T + 30 days.
 */
export const eraseDeletedAccounts = api(
  { expose: false, method: "POST", path: "/internal/identity/erase-deleted-accounts" },
  async (): Promise<{ erased: number }> => {
    const promiseDays = await retentionWindowDays("retention.account.deletionGraceDays");
    const threshold = eraseThreshold(Date.now(), promiseDays);

    // ACA-2777: an account closed by a merge goes with the account it was merged into. Its rows in
    // the services that keep "who did something" still name it, so once the kept account is erased
    // it is erased too (the next run after) and `account-erased` reaches them. It is never mailed:
    // its address is the closed one (`merged+…@invalid…`) and the kept account was told already.
    const ids: { id: string; merged: boolean }[] = [];
    for await (const row of db.query<{ id: string; merged: boolean }>`
      SELECT id, merged_into IS NOT NULL AS merged FROM "user" u
      WHERE u."erased_at" IS NULL
        AND ((u."deletion_requested_at" IS NOT NULL AND u."deletion_requested_at" <= ${threshold})
          OR (u.merged_into IS NOT NULL
              AND EXISTS (SELECT 1 FROM "user" k WHERE k.id = u.merged_into AND k."erased_at" IS NOT NULL)))
      ORDER BY u."deletion_requested_at", u.id`)
      ids.push(row);

    let erased = 0;
    for (const { id, merged } of ids) {
      const userId = toPublicId("user", id);
      // The backstop: before the address is anonymised (iam finds invites by it).
      const access = await endAccountAccess(userId);
      if (access.failed > 0) {
        error(ACCOUNT_ERASE_FAILED_LOG, { userId, error: "academy access not ended" });
        continue;
      }
      // The address and name are read before the anonymisation: the "erased" email needs them.
      const contact = merged
        ? null
        : await db.queryRow<DeletionContact>`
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
        await tx.exec`DELETE FROM device_credentials WHERE user_id = ${id}`;
        await tx.exec`DELETE FROM device_binding_challenges WHERE user_id = ${id}`;
        await tx.exec`DELETE FROM "twoFactor" WHERE "userId" = ${id}`;
        await tx.exec`DELETE FROM "session" WHERE "userId" = ${id}`;
        // Outside assistants' OAuth grants, with their codes and tokens (ON DELETE CASCADE): the
        // user row is anonymised, never deleted, so its own cascade never fires (ACA-2755).
        await tx.exec`DELETE FROM oauth_grants WHERE user_id = ${id}`;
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
        error(ACCOUNT_ERASE_FAILED_LOG, { userId, error: String(e) });
      }
    }

    return { erased };
  },
);
