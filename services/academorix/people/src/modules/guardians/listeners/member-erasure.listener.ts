import { fromPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { Subscription } from "encore.dev/pubsub";
import { error as logError } from "encore.dev/log";

import { alertOnLastAttempt } from "../../../../../../platform/service-kit/account-erased-retry";
import {
  accountErased,
  type AccountErasedV1,
} from "../../../../../../id/identity/src/infra/topics";
import type { AuditInput } from "#lib/audit";
import { recordSystemAudit } from "../../people/functions/audit-publish.function";
import { getOrm } from "../../../database/orm";

/*
 * One member's account erased (`identity.account-erased`, DPIA C8). Identity has anonymised the
 * user (name "Deleted user", email deleted+<usr_…>@invalid.academorix.com, no phone). The
 * academies keep their own copy of the contact details; this removes them, academy by academy,
 * and nothing else:
 *
 *   CLEARED   guardians: phone, email, first / last name (the academy's contact copy of the
 *             person); registrations.guardian (name, email, phone copy; the user id stays);
 *             family_invites: the invited address (and a held / sent invite is revoked);
 *             athletes.user_id (an athlete's own login link);
 *             family_invite_inbox rows of the user (global, ids only);
 *             waitlist_entries / offers `guardian_name` (→ "Deleted user", by `guardian_user_id`).
 *   KEPT      the guardian ↔ child link, relationship, consents + consent_log (who decided is the
 *             anonymised user id, when, what), custody_note (the academy's note), the athlete
 *             record, attendance, documents, enrollments, `athletes.payer_user_id` and every
 *             `by_user_id` / `created_by` (ids only, linked to the anonymised user).
 *
 * The names use identity's anonymised wording: identity writes the one string "Deleted user"
 * (`account-erase-job.ts`); people stores first and last name apart, so it is "Deleted" + "user".
 * The email is identity's `deleted+<usr_…>@invalid.academorix.com`.
 *
 * Academies are found by `people_tenants_of_user()` (migration 19: tenant ids only, bypass
 * transaction-local, as migration 18's function); each is then entered with `withTenant`. A
 * redelivery finds nothing to change (every statement is guarded by "not erased yet"). One audit
 * event per academy with counts only, published inside the academy's transaction (before its
 * commit) the first time something changed there.
 */
export const ERASED_FIRST_NAME = "Deleted";
export const ERASED_LAST_NAME = "user";
/** identity's one string, written to `guardian_name` on a waitlist entry and an offer. */
export const ERASED_NAME = `${ERASED_FIRST_NAME} ${ERASED_LAST_NAME}`;
export const erasedEmail = (userId: string): string => `deleted+${userId}@invalid.academorix.com`;

export interface PeopleErasureCounts {
  guardians: number;
  registrations: number;
  invites: number;
  invitesRevoked: number;
  athleteLogins: number;
  waitlistEntries: number;
  offers: number;
  root: string;
}

const totalOf = (c: PeopleErasureCounts): number =>
  c.guardians +
  c.registrations +
  c.invites +
  c.invitesRevoked +
  c.athleteLogins +
  c.waitlistEntries +
  c.offers;

async function count(em: EntityManager, sql: string, params: unknown[]): Promise<number> {
  const r = await em.execute<{ n: number }[]>(
    `WITH d AS (${sql} RETURNING 1) SELECT count(*)::int AS n FROM d`,
    params,
  );
  return r[0]?.n ?? 0;
}

/** The audit event of one academy's erasure: the user id and counts only. */
export function erasureAudit(tenantID: string, userId: string, c: PeopleErasureCounts): AuditInput {
  return {
    action: "people_member.erased",
    scopePath: c.root,
    target: { type: "user", id: userId, label: null },
    changes: [
      { field: "guardianRecordsCleared", after: c.guardians, class: "internal" },
      { field: "registrationCopiesCleared", after: c.registrations, class: "internal" },
      { field: "inviteAddressesCleared", after: c.invites, class: "internal" },
      { field: "invitesRevoked", after: c.invitesRevoked, class: "internal" },
      { field: "athleteLoginsUnlinked", after: c.athleteLogins, class: "internal" },
      { field: "waitlistNamesCleared", after: c.waitlistEntries, class: "internal" },
      { field: "offerNamesCleared", after: c.offers, class: "internal" },
    ],
    dedupeKey: `people.erased:${tenantID}:${userId}`,
  };
}

export async function onAccountErased(
  msg: AccountErasedV1,
): Promise<{ tenants: number; rows: number }> {
  if (msg.version !== 1) return { tenants: 0, rows: 0 };
  const u = fromPublicId("user", msg.userId);
  const orm = await getOrm();
  const email = erasedEmail(msg.userId);

  const found = await withGlobal(orm, (em) =>
    em.execute<{ people_tenants_of_user: string }[]>(`SELECT people_tenants_of_user(?::uuid, ?)`, [
      u,
      msg.userId,
    ]),
  );

  let tenants = 0;
  let rows = 0;
  for (const f of found) {
    const tenantID = toPublicId("tenant", f.people_tenants_of_user);
    let c: PeopleErasureCounts;
    try {
      c = await withTenant(orm, { tenantID }, async (em) => {
        const guardians = await count(
          em,
          `UPDATE guardians SET first_name = ?, last_name = ?, email = ?, phone = NULL,
                  updated_at = now()
            WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
              AND user_id = ?::uuid
              AND (email <> ? OR phone IS NOT NULL OR first_name <> ? OR last_name <> ?)`,
          [
            ERASED_FIRST_NAME,
            ERASED_LAST_NAME,
            email,
            u,
            email,
            ERASED_FIRST_NAME,
            ERASED_LAST_NAME,
          ],
        );
        const registrations = await count(
          em,
          `UPDATE registrations
              SET guardian = guardian || jsonb_build_object(
                    'firstName', ?::text, 'lastName', ?::text, 'email', ?::text, 'phone', NULL)
            WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
              AND guardian->>'userId' = ?
              AND (guardian->>'email' IS DISTINCT FROM ? OR guardian->>'phone' IS NOT NULL
                   OR guardian->>'firstName' IS DISTINCT FROM ?
                   OR guardian->>'lastName' IS DISTINCT FROM ?)`,
          [
            ERASED_FIRST_NAME,
            ERASED_LAST_NAME,
            email,
            msg.userId,
            email,
            ERASED_FIRST_NAME,
            ERASED_LAST_NAME,
          ],
        );
        // An invite nobody has used goes first (never sent or accepted later), then every copy
        // of the address, whatever the invite's state.
        const invitesRevoked = await count(
          em,
          `UPDATE family_invites SET status = 'revoked', revoked_at = now(), updated_at = now()
            WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
              AND guardian_user_id = ?::uuid AND status IN ('held', 'sent')`,
          [u],
        );
        const invites = await count(
          em,
          `UPDATE family_invites SET guardian_email = ?, updated_at = now()
            WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
              AND guardian_user_id = ?::uuid AND guardian_email <> ?`,
          [email, u, email],
        );
        const athleteLogins = await count(
          em,
          `UPDATE athletes SET user_id = NULL
            WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
              AND user_id = ?::uuid`,
          [u],
        );
        const waitlistEntries = await count(
          em,
          `UPDATE waitlist_entries SET guardian_name = ?
            WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
              AND guardian_user_id = ?::uuid AND guardian_name <> ?`,
          [ERASED_NAME, u, ERASED_NAME],
        );
        const offers = await count(
          em,
          `UPDATE offers SET guardian_name = ?
            WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
              AND guardian_user_id = ?::uuid AND guardian_name <> ?`,
          [ERASED_NAME, u, ERASED_NAME],
        );
        const root = (
          await em.execute<{ path: string | null }[]>(
            `SELECT path::text AS path FROM tenant_roots LIMIT 1`,
          )
        )[0]?.path;
        const done: PeopleErasureCounts = {
          guardians,
          registrations,
          invites,
          invitesRevoked,
          athleteLogins,
          waitlistEntries,
          offers,
          root: root ?? "",
        };
        // The audit goes out BEFORE the commit, with its stable dedupeKey: if the publish throws
        // the change rolls back and the redelivery redoes both; if the commit fails after a
        // publish, the redelivery publishes the same event again (deduplicated by key). Publishing
        // after the commit would leave a redelivery with zero counts and no audit, ever.
        if (totalOf(done) > 0)
          await recordSystemAudit(
            tenantID,
            "Account erasure",
            erasureAudit(tenantID, msg.userId, done),
          );
        return done;
      });
    } catch (e) {
      logError("people member erasure failed for a tenant", {
        tenant: tenantID,
        error: e instanceof Error ? e.message : "unknown",
      });
      throw e; // at-least-once: redeliver rather than keep the member's contact details
    }
    const total = totalOf(c);
    if (total === 0) continue;
    tenants++;
    rows += total;
  }

  // The invite inbox is global (ids only): which academy holds an invite for which user.
  await withGlobal(orm, (em) =>
    em.execute(`DELETE FROM family_invite_inbox WHERE user_id = ?::uuid`, [u]),
  );
  return { tenants, rows };
}

export const _accountErased = new Subscription(accountErased, "people-account-erased", {
  handler: async (msg) => {
    await alertOnLastAttempt("people-account-erased", msg.userId, () => onAccountErased(msg));
  },
  // ACCOUNT_ERASED_RETRY (lib/account-erased-retry.ts): done well inside the 2-day erase margin.
  retryPolicy: { minBackoff: "10s", maxBackoff: "10m", maxRetries: 20 },
});
