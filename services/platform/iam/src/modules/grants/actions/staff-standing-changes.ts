/**
 * @file staff-standing-changes.ts
 * @description Whose standing as staff may have changed in a time window, across academies
 * (ACA-2935). Tenancy's leaver photo check (`tenancy-staff-photo-leaver-check`, every 15 minutes)
 * asks for the people whose role grants were given, edited, revoked, started or ended in the window
 * since its last good run (its watermark), plus the holders of a custom role edited in it, and then
 * asks `activeStaff` about only those who have an official photo. That catches a leaver whose
 * `grant-changed` event was lost, and a grant that ended by its date (which never sends one), within
 * one run, without visiting every academy's staff.
 *
 * Purpose: a cheap, idempotent feed for the staff-photo leaver check; iam stays the only judge of
 * who is staff (`activeStaff`), this only says whom to ask about.
 * Boundary: internal (expose: false, no caller: a cron's chain); the one cross-academy read here,
 * with RLS bypassed for this transaction only; tenant and user ids only, never a name, a role, a
 * scope or a note. Family roles (guardian, parent / guardian, athlete) and plain permission grants
 * are left out: they never make anyone staff.
 * Runtime: Encore (iam service).
 * Governing contract: Linear ACA-2935 (CTO freeze promotion #4, privacy).
 */
import { toPublicId, withGlobal } from "@academorix/db";
import { api } from "encore.dev/api";

import { coded, guard } from "../../../../../service-kit/errors";
import { FAMILY_ROLE_KEYS } from "../../../../../service-kit/staff-role";
import { customRoleKey } from "../../custom_roles/functions/custom-roles-core.function";
import { getOrm } from "../../../database/orm";

/** At most this many (academy, person) pairs per answer; more sets `truncated`. */
export const MAX_STANDING_CHANGES = 5000;

/** One person whose role grants changed in an academy (public ids). */
export interface StandingChange {
  tenantId: string;
  userId: string;
}

/** The answer: the pairs (each once), and whether there were more than `MAX_STANDING_CHANGES`. */
export interface StandingChangesWire {
  changes: StandingChange[];
  truncated: boolean;
}

/** A timestamp from the request, or null when it is not one. */
const instant = (s: unknown): Date | null => {
  if (typeof s !== "string" || !s) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
};

/**
 * The (academy, person) pairs whose role grants changed in `(since, until]`: given, edited,
 * revoked, started or ended in it, or holding a custom role edited in it. Each pair once.
 *
 * @param since - the window's start (exclusive).
 * @param until - the window's end (inclusive).
 * @returns at most `MAX_STANDING_CHANGES` pairs, and whether there were more.
 */
export async function standingChanges(since: Date, until: Date): Promise<StandingChangesWire> {
  const rows = await withGlobal(await getOrm(), async (em) => {
    await em.execute("select set_config('app.bypass_rls', 'on', true)");
    // guard-queries: global custom role ids edited in the window (ids only), to find their holders.
    const edited = await em.execute<{ id: string }[]>(
      `SELECT id::text AS id FROM custom_roles WHERE updated_at > ? AND updated_at <= ?`,
      [since, until],
    );
    const roles = edited.map((r) => customRoleKey(toPublicId("customRole", r.id)));
    // guard-queries: global tenant + user ids of role grants changed in the window, nothing else.
    return em.execute<{ tenant_id: string; user_id: string }[]>(
      `SELECT DISTINCT tenant_id::text AS tenant_id, subject_user_id::text AS user_id
         FROM grants
        WHERE role IS NOT NULL AND role <> ALL(?::text[])
          AND (    (created_at > ? AND created_at <= ?)
                OR (updated_at > ? AND updated_at <= ?)
                OR (revoked_at > ? AND revoked_at <= ?)
                OR (starts_at  > ? AND starts_at  <= ?)
                OR (expires_at > ? AND expires_at <= ?)
                OR role = ANY(?::text[]))
        ORDER BY tenant_id, user_id
        LIMIT ?`,
      [
        `{${FAMILY_ROLE_KEYS.join(",")}}`,
        since,
        until,
        since,
        until,
        since,
        until,
        since,
        until,
        since,
        until,
        `{${roles.join(",")}}`,
        MAX_STANDING_CHANGES + 1,
      ],
    );
  });
  return {
    changes: rows.slice(0, MAX_STANDING_CHANGES).map((r) => ({
      tenantId: toPublicId("tenant", r.tenant_id),
      userId: toPublicId("user", r.user_id),
    })),
    truncated: rows.length > MAX_STANDING_CHANGES,
  };
}

/**
 * Internal (tenancy's leaver photo check, ACA-2935): who may have started or stopped being staff
 * in an academy in `(since, until]`. Ids only. `since` must be before `until`, and `until` not in
 * the future.
 */
export const staffStandingChanges = api(
  { expose: false, method: "POST", path: "/internal/iam/staff-standing-changes" },
  async (req: { since: string; until: string }): Promise<StandingChangesWire> =>
    guard(async () => {
      const since = instant(req.since);
      const until = instant(req.until);
      if (!since || !until || since >= until || until.getTime() > Date.now() + 60_000)
        throw coded.invalidArgument(
          "iam_invalid_argument",
          "since and until must be times, since before until, until not in the future",
        );
      return standingChanges(since, until);
    }),
);
