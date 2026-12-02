/**
 * An account deletion ends the person's access to every academy (ACA-2769). Before this, asking
 * for deletion deleted the person's sessions and nothing else: their memberships stayed `active`,
 * their grants stayed live, and every API key they had made still answered as them, until the erase
 * job 28 days later (which did not touch them either).
 *
 * `endAccountAccess` runs the one removal (`endAccess`, academy-removal.ts) in every academy the
 * person has a membership row in, whatever its status, each time with AuthData bound to that
 * academy and naming the person as the actor (they asked for it):
 *   - the membership ends as `left`, cause `account_deleted`, ended by the academy (so an
 *     organization's sync never makes it active again);
 *   - every grant and every pending staff invite to or from them is revoked (iam);
 *   - the academy's revoked-before stamp moves, and every session there ends;
 *   - every API key they made there is revoked (`revoked_by` = the person), audited with no key
 *     name (the person chose it), and the academy's owners are told a count;
 *   - their open family and own-login invites and their calendar feed links end.
 * A membership already ended (a removal before the deletion) still has its keys, invites and feeds
 * swept, so a key the removal missed is revoked here.
 *
 * It runs twice: when the deletion is requested (account-deletion.ts `markDeletionRequested`), and
 * again as a backstop when the erase job erases the account (account-erase-job.ts). Every step is a
 * no-op the second time. Each academy is taken under its removal lock, and the owner rule is judged
 * again there: the academy's only owner is never ended (the request already refuses a sole owner,
 * ACA-2774; this covers two co-owners deleting their accounts at the same moment). Such an academy is
 * skipped and logged; the person can't use it anyway: their sign-in is refused and their keys are
 * refused at the door (api-key-lookup.ts).
 *
 * Nothing here names the person: the audit and the security events carry ids and counts only.
 */

import { toPublicId, fromPublicId } from "@academorix/db";
import { error, warn } from "encore.dev/log";
import { iam, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { authAs } from "../../../../../../platform/service-kit/synthetic-auth";
import { endAccess, underAcademyRemovalLock } from "./academy-removal";
import { leaveRefusal } from "./academy-removal-rule";
import { withUser } from "../services/membership-store.service";

/** The alert logged when one academy's access could not be ended for a deleted account. */
export const ACCOUNT_ACCESS_END_FAILED_LOG = "identity.account_access_end_failed";

/** What ending a deleted account's access did, across its academies: counts only. */
export interface AccountAccessEnded {
  /** Academies the removal ran in. */
  academies: number;
  /** Academies skipped because the person is their only owner. */
  soleOwner: number;
  /** Academies where the removal failed (logged as {@link ACCOUNT_ACCESS_END_FAILED_LOG}). */
  failed: number;
}

/** The AuthData a deletion acts with in one academy: the person themself, no grants, no name. */
export function deletionAuth(tenantId: string, userId: string): AuthData & { tenantID: string } {
  const a = authAs({ tenantID: tenantId, userID: userId, name: "Account deletion" });
  return { ...a, tenantID: tenantId };
}

/** Every academy the person has a membership row in, any status (RLS: their own rows). */
async function academiesOf(userId: string): Promise<string[]> {
  const rows = await withUser(userId, (em) =>
    em.execute<{ tenant_id: string }[]>(
      `SELECT tenant_id::text AS tenant_id FROM memberships WHERE user_id = ?::uuid
        ORDER BY created_at`,
      [fromPublicId("user", userId)],
    ),
  );
  return [...new Set(rows.map((r) => toPublicId("tenant", r.tenant_id)))];
}

/**
 * End the person's access to every academy they belong to (see the file header). `userId` is the
 * account's public id (`usr_…`), proven by the caller (the session's user, an emailed single-use
 * link's user, or the erase job's row), never a client-supplied id. Never throws for one academy:
 * a failure is logged and counted, and the next run (the erase job) tries again.
 */
export async function endAccountAccess(userId: string): Promise<AccountAccessEnded> {
  const out: AccountAccessEnded = { academies: 0, soleOwner: 0, failed: 0 };
  let tenants: string[];
  try {
    tenants = await academiesOf(userId);
  } catch (e) {
    error(ACCOUNT_ACCESS_END_FAILED_LOG, { userId, step: "memberships", error: String(e) });
    return { ...out, failed: 1 };
  }
  for (const tenantId of tenants) {
    const a = deletionAuth(tenantId, userId);
    try {
      const root = await tenancy.rootScope({ authData: a });
      const ran = await underAcademyRemovalLock(tenantId, async () => {
        const owners = (await iam.rootOwners({ authData: a })).userIds;
        if (leaveRefusal({ userId, owners })) return false;
        await endAccess(a, {
          userId,
          cause: "account_deleted",
          via: "academy",
          rootPath: root.path,
        });
        return true;
      });
      if (ran) out.academies += 1;
      else {
        out.soleOwner += 1;
        warn("account deletion: the only owner of an academy; its access is left as it is", {
          userId,
          tenantId,
        });
      }
    } catch (e) {
      out.failed += 1;
      error(ACCOUNT_ACCESS_END_FAILED_LOG, { userId, tenantId, error: String(e) });
    }
  }
  return out;
}
