import { fromPublicId, toPublicId, tryFromPublicId, withGlobal, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { Subscription } from "encore.dev/pubsub";
import { error as logError } from "encore.dev/log";

import { alertOnLastAttempt } from "../../../../../../platform/service-kit/account-erased-retry";
import {
  accountErased,
  type AccountErasedV1,
} from "../../../../../../id/identity/src/infra/topics";
import { authAs } from "#lib/synthetic-auth";
import { recordSystemAudit } from "../../safety/functions/audit-publish.function";
import { coded, guard } from "#lib/errors";
import { ageOf, ERASED_NAME } from "../services/core.service";
import { knownTenants } from "./internal.action";
import { getOrm } from "../../../database/orm";
import { files } from "~encore/clients";

/*
 * One member's account erased (`identity.account-erased`, DPIA C8), in every academy:
 *   CLEARED  `directory.name` → identity's "Deleted user"; `athletes.athlete_user_id` (the
 *            athlete's own login mirror: people's sync keeps a stored login on a null, so the
 *            unlink needs this handler); on the pickup rows that ARE the erased guardian
 *            (`is_guardian` + `guardian_user_id`): their name, phone and photo (`photo_ref` →
 *            NULL, the `pickup_photo` file removed through `files.removeOwnedFiles`; a failure
 *            throws, the whole academy's change rolls back and the redelivery retries). That row is
 *            also REVOKED (`revoked_at` = now, owner decision 21 Nov 2026, ACA-2018): the erased
 *            person is no longer an authorised pickup. The table has no reason column, so the
 *            reason ("account erased") is in the audit event only; a later sync of the kept
 *            guardian link leaves the row revoked (`linkGuardian`). ACA-2769: every live pickup
 *            code they issued is CANCELLED, and the people they added to a child's pickup list are
 *            SUSPENDED (kept; back only when a remaining guardian confirms them) with their live
 *            codes cancelled.
 *            The unlinked login is remembered as `athletes.erased_login_user_id` (an id only), so
 *            medical's handler for the same event, which runs in no fixed order, can still tell the
 *            athlete themself from a guardian (`memberErasureLinks`).
 *   KEPT     everything the academy's safety record holds: pickup people and emergency contacts
 *            a guardian entered about OTHER people, the gate log, timeline, consents, access log,
 *            incidents (never revoked: only the erased guardian's OWN row is), safeguarding cases (ids only: who raised / read is the anonymised user),
 *            credentials, and the DSL rota / staff names (see the report: a decision).
 * Idempotent: a redelivery changes nothing. Where something changed, one `safety_member.erased`
 * audit event (ids and counts only) is published inside the academy's transaction, before it
 * commits, with a stable dedupeKey: a failed publish rolls the change back for the redelivery.
 */
export { ERASED_NAME };
/** Why the erased guardian's own pickup authorisation is revoked (audit only: no table column). */
export const REVOKE_REASON = "account erased";

export async function onAccountErased(msg: AccountErasedV1): Promise<{ rows: number }> {
  if (msg.version !== 1) return { rows: 0 };
  const u = fromPublicId("user", msg.userId);
  const orm = await getOrm();
  let rows = 0;
  for (const tenantID of await knownTenants()) {
    try {
      rows += await withTenant(orm, { tenantID }, async (em) => {
        const t = fromPublicId("tenant", tenantID);
        const n = async (sql: string, params: unknown[]): Promise<number> =>
          (
            await em.execute<{ n: number }[]>(
              `WITH d AS (${sql} RETURNING 1) SELECT count(*)::int AS n FROM d`,
              params,
            )
          )[0]?.n ?? 0;
        const directory = await n(
          `UPDATE directory SET name = ?, updated_at = now()
            WHERE tenant_id = ?::uuid AND user_id = ?::uuid AND name <> ?`,
          [ERASED_NAME, t, u, ERASED_NAME],
        );
        const logins = await n(
          `UPDATE athletes SET erased_login_user_id = athlete_user_id, athlete_user_id = NULL,
                  updated_at = now()
            WHERE tenant_id = ?::uuid AND athlete_user_id = ?::uuid`,
          [t, u],
        );
        // The erased person's own pickup row: the photo file goes first, then the reference.
        const photos = await em.execute<{ id: string; photo_ref: string }[]>(
          `SELECT id::text AS id, photo_ref FROM pickup_authorisations
            WHERE tenant_id = ?::uuid AND guardian_user_id = ?::uuid AND is_guardian
              AND photo_ref IS NOT NULL`,
          [t, u],
        );
        const as = { authData: authAs({ tenantID, name: "Account erasure" }) };
        for (const p of photos)
          if (tryFromPublicId("file", p.photo_ref))
            await files.removeOwnedFiles(
              {
                ownerId: toPublicId("pickupAuthorisation", p.id),
                purpose: "pickup_photo",
                fileIds: [p.photo_ref],
              },
              as,
            );
        // Rows entered about OTHER people (`is_guardian` false) are never matched.
        const revoking = (
          await em.execute<{ n: number }[]>(
            `SELECT count(*)::int AS n FROM pickup_authorisations
              WHERE tenant_id = ?::uuid AND guardian_user_id = ?::uuid AND is_guardian
                AND revoked_at IS NULL`,
            [t, u],
          )
        )[0]?.n;
        const pickup = await n(
          `UPDATE pickup_authorisations
              SET name = ?, phone = NULL, photo_ref = NULL, revoked_at = COALESCE(revoked_at, now())
            WHERE tenant_id = ?::uuid AND guardian_user_id = ?::uuid AND is_guardian
              AND (name <> ? OR phone IS NOT NULL OR photo_ref IS NOT NULL OR revoked_at IS NULL)`,
          [ERASED_NAME, t, u, ERASED_NAME],
        );
        // ACA-2769 (SAFEGUARDING): the erased member's guardian link is kept, but nothing they
        // left behind releases a child: every live code they issued is cancelled, the people they
        // added to a child's list are suspended (kept, until a remaining guardian confirms them
        // again) and those people's live codes are cancelled. verifyPickup also refuses a code
        // whose issuer's own pickup row is revoked, as this one now is.
        const codesCancelled = await n(
          `UPDATE pickup_codes SET cancelled_at = now()
            WHERE tenant_id = ?::uuid AND issued_by = ?::uuid
              AND used_at IS NULL AND cancelled_at IS NULL AND expires_at > now()`,
          [t, u],
        );
        const peopleSuspended = await n(
          `UPDATE pickup_authorisations SET suspended_at = now()
            WHERE tenant_id = ?::uuid AND added_by = ?::uuid AND NOT is_guardian
              AND revoked_at IS NULL AND suspended_at IS NULL`,
          [t, u],
        );
        const theirCodesCancelled = await n(
          `UPDATE pickup_codes c SET cancelled_at = now()
             FROM pickup_authorisations p
            WHERE c.tenant_id = ?::uuid AND p.tenant_id = c.tenant_id AND p.id = c.authorisation_id
              AND p.added_by = ?::uuid AND NOT p.is_guardian AND p.suspended_at IS NOT NULL
              AND c.used_at IS NULL AND c.cancelled_at IS NULL AND c.expires_at > now()`,
          [t, u],
        );
        const total =
          directory + logins + pickup + codesCancelled + peopleSuspended + theirCodesCancelled;
        if (total > 0)
          await recordSystemAudit(tenantID, "Account erasure", {
            action: "safety_member.erased",
            scopePath: "",
            target: { type: "user", id: msg.userId, label: null },
            changes: [
              { field: "directoryNamesCleared", after: directory, class: "internal" },
              { field: "athleteLoginsUnlinked", after: logins, class: "internal" },
              { field: "pickupRowsCleared", after: pickup, class: "internal" },
              { field: "pickupPhotosRemoved", after: photos.length, class: "internal" },
              { field: "pickupRowsRevoked", after: revoking ?? 0, class: "internal" },
              {
                field: "pickupCodesCancelled",
                after: codesCancelled + theirCodesCancelled,
                class: "internal",
              },
              { field: "pickupPeopleSuspended", after: peopleSuspended, class: "internal" },
            ],
            reason: REVOKE_REASON,
            dedupeKey: `safety.erased:${tenantID}:${msg.userId}`,
          });
        return total;
      });
    } catch (e) {
      logError("safety member erasure failed for a tenant", {
        tenant: tenantID,
        error: e instanceof Error ? e.message : "unknown",
      });
      throw e;
    }
  }
  return { rows };
}

export const _accountErased = new Subscription(accountErased, "safety-account-erased", {
  handler: async (msg) => {
    await alertOnLastAttempt("safety-account-erased", msg.userId, () => onAccountErased(msg));
  },
  // ACCOUNT_ERASED_RETRY (lib/account-erased-retry.ts): done well inside the 2-day erase margin.
  retryPolicy: { minBackoff: "10s", maxBackoff: "10m", maxRetries: 20 },
});

/**
 * How one erased member is linked to athletes, per academy, for medical's account-erasure
 * handler (the athlete themself: an adult's medical card is erased; a guardian: the child's card
 * is kept). Read from safety's own read model: the athlete's login mirror (live, or remembered
 * after the unlink by `erased_login_user_id`) and the guardian links (kept after an erasure).
 * Only the user id comes from the caller; nothing else is trusted. Ids and ages only, never a
 * name.
 *
 * Callers: medical's erasure handler only (`care/medical/src/modules/medical/listeners/member-erasure.listener.ts`). Encore does not tell
 * an endpoint which service called it, so the allow-list is kept in the source by
 * `member-erasure-callers.test.ts`: a second caller fails CI until it is argued for there.
 * The academies come from `safety_tenants_of_user()` (migration 10: tenant ids only, one bypass
 * statement), so only the few academies that link the user are entered under RLS, not every
 * known academy on every call.
 */
export interface MemberErasureLinksWire {
  tenants: {
    tenantId: string;
    /** Athletes whose own login was this user's. */
    selfAthletes: { athleteId: string; age: number }[];
    /** Athletes this user is a guardian of. */
    guardedAthleteIds: string[];
  }[];
}

export const memberErasureLinks = api(
  { expose: false, method: "POST", path: "/internal/safety/member-erasure-links" },
  async (req: { userId: string }): Promise<MemberErasureLinksWire> =>
    guard(async () => {
      if (typeof req.userId !== "string" || !tryFromPublicId("user", req.userId))
        throw coded.invalidArgument("invalid_input", "userId must be a user id (usr_…)");
      const u = fromPublicId("user", req.userId);
      const orm = await getOrm();
      const tenants: MemberErasureLinksWire["tenants"] = [];
      const linked = await withGlobal(orm, (em) =>
        em.execute<{ safety_tenants_of_user: string }[]>(`SELECT safety_tenants_of_user(?::uuid)`, [
          u,
        ]),
      );
      for (const tenantID of linked.map((r) => toPublicId("tenant", r.safety_tenants_of_user))) {
        const t = fromPublicId("tenant", tenantID);
        const found = await withTenant(orm, { tenantID }, async (em) => ({
          self: await em.execute<{ id: string; date_of_birth: string }[]>(
            `SELECT id::text AS id, date_of_birth FROM athletes
              WHERE tenant_id = ?::uuid AND (athlete_user_id = ?::uuid OR erased_login_user_id = ?::uuid)`,
            [t, u, u],
          ),
          guarded: await em.execute<{ athlete_id: string }[]>(
            `SELECT athlete_id::text AS athlete_id FROM athlete_guardians
              WHERE tenant_id = ?::uuid AND user_id = ?::uuid`,
            [t, u],
          ),
        }));
        if (found.self.length === 0 && found.guarded.length === 0) continue;
        tenants.push({
          tenantId: tenantID,
          selfAthletes: found.self.map((x) => ({
            athleteId: toPublicId("athlete", x.id),
            age: ageOf({ dateOfBirth: x.date_of_birth }),
          })),
          guardedAthleteIds: found.guarded.map((x) => toPublicId("athlete", x.athlete_id)),
        });
      }
      return { tenants };
    }),
);
