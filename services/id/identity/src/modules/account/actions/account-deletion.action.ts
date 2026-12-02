import { fromPublicId } from "@academorix/db";
import { api, type Header } from "encore.dev/api";
import { iam, support, tenancy } from "~encore/clients";
import { caller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { db } from "../../../infra/database";
import { authAs } from "../../../../../../platform/service-kit/synthetic-auth";
import { idempotencyStore } from "../../../infra/cache";
import { accountDeletionRequested } from "../../../infra/topics";
import { forgetAccountClosed } from "../../identity/actions/account-closed";
import { endAccountAccess } from "../../identity/actions/account-deletion-access";
import { sendDeletionMail } from "../services/account-deletion-mail.service";
import { activeMembershipsOf } from "../../identity/services/membership-store.service";
import { revokeTokensBefore } from "../../identity/actions/token-revocation";

/** Stable message the apps match to show "Transfer ownership in the console first" (spec 054 B9). */
export const OWNER_DELETION_REFUSED = "transfer ownership first";

/**
 * ACA-2774: what `userID` is the ONLY owner of. An academy counts when they are its one owner (an
 * owner grant on its root, read by iam inside that academy); an organization when they are its one
 * owner (tenancy). An owner with a co-owner may go: the academy or organization keeps an owner.
 */
export async function soleOwnerships(
  userID: string,
): Promise<{ academies: number; organizations: number }> {
  let academies = 0;
  for (const m of await activeMembershipsOf(userID)) {
    const { userIds } = await iam.rootOwners({
      authData: authAs({ tenantID: String(m.tenantId), name: "Account deletion" }),
    });
    if (userIds.length === 1 && userIds[0] === userID) academies += 1;
  }
  const { organizations } = await tenancy.soleOrganizationOwner({ userId: userID });
  return { academies, organizations };
}

/** True when the user is on the Ops roster or invited to it; an unreadable roster counts as one. */
export async function isOperatorAccount(userID: string): Promise<boolean> {
  return support.isOperator({ userId: userID }).then(
    (r) => r.operator,
    () => true,
  );
}

/**
 * What marking an account for deletion did:
 *   requested           the request is saved now (sessions deleted, event published, mail sent);
 *   already_requested   it was saved before: nothing changes (a repeat is a no-op);
 *   owner_must_transfer the user is the sole owner of an academy or an organization: nothing is
 *                       saved (spec 054 B9, ACA-2774).
 */
export type DeletionMark = "requested" | "already_requested" | "owner_must_transfer";

/**
 * The one way an account is marked for deletion, for every door (the app and console
 * `requestDeletion`, the website's emailed link `confirmWebDeletion`): a sole owner is refused,
 * a repeat changes nothing; otherwise `deletion_requested_at = now()`, every session of the account
 * is deleted (sign-in is refused from now on, `account-deleted-check.ts`), the person's access to
 * every academy ends (ACA-2769, account-deletion-access.ts: memberships, grants, API keys, invites,
 * feeds), `account-deletion-requested` is published and the member is told once by email. The account data is erased within 30 days
 * (`account-erase-job.ts`). `userID` is a public id (`usr_…`) the caller proved: the session's
 * user, or the user an emailed single-use link was minted for. Never a client-supplied id.
 */
export async function markDeletionRequested(userID: string): Promise<DeletionMark> {
  const userUuid = fromPublicId("user", userID);

  // ACA-2774: only the SOLE owner of an academy or an organization is refused, at every door.
  const sole = await soleOwnerships(userID);
  if (sole.academies > 0 || sole.organizations > 0) return "owner_must_transfer";

  const existing = await db.queryRow<{ deletion_requested_at: Date | null }>`
    SELECT "deletion_requested_at" FROM "user" WHERE id = ${userUuid}`;
  if (existing?.deletion_requested_at) return "already_requested";

  // Claimed in one statement, so two doors racing for the same account save and announce it once.
  const now = new Date();
  const claimed = await db.queryRow<{ id: string }>`
    UPDATE "user"
    SET "deletion_requested_at" = ${now}, "updatedAt" = now()
    WHERE id = ${userUuid} AND "deletion_requested_at" IS NULL
    RETURNING id`;
  if (!claimed) return "already_requested";
  // ACA-2769: from here the authHandler refuses every credential of the account, whatever the
  // revoked-before switch says (account-closed.ts); other instances see it within 5 s.
  forgetAccountClosed(userUuid);

  // ACA-2919: every token issued before the request is refused within 5 s, a JWT included.
  await revokeTokensBefore({ userId: userID, cause: "account_deleted" });
  await db.exec`
    DELETE FROM "session"
    WHERE "userId" = ${userUuid}`;
  // ACA-2769: every membership ends and every API key the person made is revoked, in every academy.
  // Never fails the request (it is saved already): a failed academy is logged and the erase job runs
  // it again; meanwhile their keys are refused at the door (api-key-lookup.ts) and sign-in is closed.
  await endAccountAccess(userID);

  await accountDeletionRequested.publish({
    version: 1,
    userId: userID,
    requestedAt: now.toISOString(),
  });
  // After the request is saved: tell the member, once. Best effort, never fails it.
  const who = await db.queryRow<{ email: string; name: string; locale: string | null }>`
    SELECT email, name, locale FROM "user" WHERE id = ${userUuid}`;
  await sendDeletionMail("account_deletion_requested", who, `${userID}:requested`);
  return "requested";
}

/**
 * `POST /identity/me/deletion` — request account deletion (the app's Me > Settings > Delete
 * account and the console's Sign-in & security > Delete your account).
 *
 * Marks the caller (from AuthData, never from input) for deletion through
 * {@link markDeletionRequested}: every session is deleted, `account-deletion-requested` is
 * published, sign-in is refused from now on and the account data is erased within 30 days. A
 * second call is a no-op (200). The SOLE owner of an academy or an organization is refused
 * (`failed_precondition`, {@link OWNER_DELETION_REFUSED}) until they hand ownership over (ACA-2774,
 * iam / tenancy ownership transfer), so nothing is left without an owner; an owner with a co-owner,
 * or one who has handed it over, may delete their account.
 */
export const requestDeletion = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/identity/me/deletion" },
  async (req: { idempotencyKey: Header<"Idempotency-Key"> }): Promise<void> =>
    guard(async () => {
      const a = caller();
      // ACA-2438: an operator (on the roster or invited, read fresh; an unreadable roster counts as
      // one) must have proved a second factor in this session, so someone who holds only the inbox
      // cannot lock the operator out. Before anything is marked or any session deleted, and outside
      // the idempotent step so a retry after confirming is not answered with this refusal. Members
      // are not affected.
      if (!a.secondFactor && (await isOperatorAccount(a.userID)))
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
          if ((await markDeletionRequested(a.userID)) === "owner_must_transfer")
            throw coded.failedPrecondition(
              "identity_owner_deletion_refused",
              OWNER_DELETION_REFUSED,
            );
        },
      );
    }),
);
