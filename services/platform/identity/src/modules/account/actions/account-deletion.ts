import { fromPublicId } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { iam, support } from "~encore/clients";
import { caller } from "../../../../../../lib/authz";
import { coded, guard } from "../../../../../../lib/errors";
import { idempotent, idempotencyActor } from "../../../../../../lib/idempotency";
import { db } from "../../../infra/database";
import { idempotencyStore } from "../../../infra/cache";
import { accountDeletionRequested } from "../../../infra/topics";
import { sendDeletionMail } from "../services/account-deletion-mail";
import { activeMembershipsOf } from "../../identity/services/membership-store";

/** Stable message the apps match to show "Transfer ownership in the console first" (spec 054 B9). */
export const OWNER_DELETION_REFUSED = "transfer ownership first";

/** True when the user holds an `owner` grant in any academy they are an active member of. */
export async function ownsAnAcademy(userID: string): Promise<boolean> {
  for (const m of await activeMembershipsOf(userID)) {
    const { grants } = await iam.resolve({ userID, tenantID: m.tenantId });
    if (grants.some((g) => g.role === "owner")) return true;
  }
  return false;
}

/**
 * `POST /identity/me/deletion` — request account deletion.
 *
 * Sets `deletion_requested_at = now()` for the caller (from AuthData, never from input),
 * deletes all the caller's sessions, and publishes `account-deletion-requested`.
 * A second call is a no-op (200). Sign-in is refused for users with this flag set.
 * A daily cron erases the account data 30 days later. An academy owner is refused
 * (`failed_precondition`, {@link OWNER_DELETION_REFUSED}) until ownership is transferred in the
 * console, so no academy is left without an owner.
 */
export const requestDeletion = api(
  { expose: true, auth: true, method: "POST", path: "/identity/me/deletion" },
  async (req: { idempotencyKey: Header<"Idempotency-Key"> }): Promise<void> =>
    guard(async () => {
      const a = caller();
      // ACA-2438: an operator (on the roster or invited, read fresh; an unreadable roster counts as
      // one) must have proved a second factor in this session, so someone who holds only the inbox
      // cannot lock the operator out. Before anything is marked or any session deleted, and outside
      // the idempotent step so a retry after confirming is not answered with this refusal. Members
      // are not affected.
      if (
        !a.secondFactor &&
        (await support.isOperator({ userId: a.userID }).then(
          (r) => r.operator,
          () => true,
        ))
      )
        throw coded.permissionDenied(
          "identity_operator_factor_not_proven",
          "confirm it's you first: sign in again with your authenticator or passkey",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `requestDeletion:${a.userID}`,
          key: req.idempotencyKey,
        },
        async () => {
          const userUuid = fromPublicId("user", a.userID);

          if (await ownsAnAcademy(a.userID))
            throw coded.failedPrecondition(
              "identity_owner_deletion_refused",
              OWNER_DELETION_REFUSED,
            );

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
          // After the request is saved: tell the member, once. Best effort, never fails it.
          const who = await db.queryRow<{ email: string; name: string; locale: string | null }>`
            SELECT email, name, locale FROM "user" WHERE id = ${userUuid}`;
          await sendDeletionMail("account_deletion_requested", who, `${a.userID}:requested`);
        },
      );
    }),
);
