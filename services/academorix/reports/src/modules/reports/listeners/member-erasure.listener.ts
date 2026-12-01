import { fromPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import { Subscription } from "encore.dev/pubsub";
import { error as logError } from "encore.dev/log";
import { safety } from "~encore/clients";

import { alertOnLastAttempt } from "../../../../../../platform/service-kit/account-erased-retry";
import {
  accountErased,
  type AccountErasedV1,
} from "../../../../../../id/identity/src/infra/topics";
import { recordSystemAudit } from "../functions/audit-publish.function";
import { getOrm } from "../../../database/orm";

/*
 * One member's account erased (`identity.account-erased`, DPIA C8, ACA-2104). Identity has
 * anonymised the user; reports masks its own copies of them, academy by academy:
 *
 *   MASKED   `rpt_people` (the staff / payer directory): name → identity's "Deleted user",
 *            e-mail → "" (so no digest or schedule is addressed to it), `erased_at` set;
 *            `saved_reports.owner_name` of the reports they saved → "Deleted user";
 *            `rpt_athletes` of an ADULT athlete whose own login this was: name → "Deleted user",
 *            photo → NULL, `erased_at` set. The adult rule is medical's (from 18 the athlete
 *            decides and is erased; below it the record is the guardians' child and stays).
 *   KEPT     ids and figures: marks, enrollments, invoices, collections, schedules (recipient
 *            ids only), so the academy's numbers do not change. A guardian's children are not
 *            the member: their rows stay.
 *
 * `erased_at` keeps a masked row masked: the apply functions (staff-changed, athlete-registered,
 * the internal syncs) and `rememberCaller` skip it, so a late or redelivered event never writes
 * the name, e-mail or photo back. The athlete link comes from safety's `memberErasureLinks`
 * (it remembers the login after its own unlink, so the handlers' order does not matter). The
 * academies are those where reports holds the user (one cross-academy read of tenant ids only)
 * plus those safety names. A redelivery changes nothing. One `reports_member.erased` audit event
 * per academy where something changed: the user id and counts only, never a name or address.
 */
export const ERASED_NAME = "Deleted user";
/** From this age the athlete themself decides (and is erased); below it the guardians' child. */
const ADULT_AGE = 18;

/** One academy of safety's `memberErasureLinks` answer (ids and ages only). */
interface ErasureLink {
  tenantId: string;
  selfAthletes: { athleteId: string; age: number }[];
}

export interface ReportsErasureCounts {
  people: number;
  savedReports: number;
  athletes: number;
}

/** The audit changes of one academy's erasure: counts only. */
export const erasureAuditChanges = (
  c: ReportsErasureCounts,
): { field: string; after: number; class: "internal" }[] => [
  { field: "directoryRowsMasked", after: c.people, class: "internal" },
  { field: "savedReportOwnersMasked", after: c.savedReports, class: "internal" },
  { field: "athleteRowsMasked", after: c.athletes, class: "internal" },
];

/** Academies where reports holds something of the user (tenant ids only, across academies). */
async function tenantsHolding(u: string): Promise<string[]> {
  const rows = await withGlobal(await getOrm(), async (em) => {
    await em.execute("select set_config('app.bypass_rls', 'on', true)");
    return em.execute<{ tenant_id: string }[]>(
      `SELECT tenant_id::text AS tenant_id FROM rpt_people WHERE user_id = ?::uuid
        UNION
       SELECT tenant_id::text FROM saved_reports WHERE owner_user_id = ?::uuid`,
      [u, u],
    );
  });
  return rows.map((r) => toPublicId("tenant", r.tenant_id));
}

export async function onAccountErased(
  msg: AccountErasedV1,
): Promise<{ tenants: number; rows: number }> {
  if (msg.version !== 1) return { tenants: 0, rows: 0 };
  const u = fromPublicId("user", msg.userId);
  const orm = await getOrm();

  // A failure here throws: at-least-once redelivers rather than keep the member's name.
  const links: ErasureLink[] = (await safety.memberErasureLinks({ userId: msg.userId })).tenants;
  const adultsOf = new Map<string, string[]>(
    links.map((x) => [
      x.tenantId,
      x.selfAthletes.filter((a) => a.age >= ADULT_AGE).map((a) => a.athleteId),
    ]),
  );
  const tenantIds = new Set<string>([
    ...(await tenantsHolding(u)),
    ...[...adultsOf].filter(([, ids]) => ids.length > 0).map(([t]) => t),
  ]);

  let tenants = 0;
  let rows = 0;
  for (const tenantID of tenantIds) {
    try {
      const total = await withTenant(orm, { tenantID }, async (em): Promise<number> => {
        const t = fromPublicId("tenant", tenantID);
        const n = async (sql: string, params: unknown[]): Promise<number> =>
          (
            await em.execute<{ n: number }[]>(
              `WITH d AS (${sql} RETURNING 1) SELECT count(*)::int AS n FROM d`,
              params,
            )
          )[0]?.n ?? 0;

        const people = await n(
          `UPDATE rpt_people
              SET name = ?, email = '', erased_at = COALESCE(erased_at, now()), updated_at = now()
            WHERE tenant_id = ?::uuid AND user_id = ?::uuid
              AND (erased_at IS NULL OR name <> ? OR email <> '')`,
          [ERASED_NAME, t, u, ERASED_NAME],
        );
        const savedReports = await n(
          `UPDATE saved_reports SET owner_name = ?
            WHERE tenant_id = ?::uuid AND owner_user_id = ?::uuid AND owner_name <> ?`,
          [ERASED_NAME, t, u, ERASED_NAME],
        );
        const ids = (adultsOf.get(tenantID) ?? []).map((a) => fromPublicId("athlete", a));
        const athletes = ids.length
          ? await n(
              `UPDATE rpt_athletes
                  SET name = ?, photo_url = NULL, erased_at = COALESCE(erased_at, now()),
                      updated_at = now()
                WHERE tenant_id = ?::uuid AND id IN (${ids.map(() => "?::uuid").join(", ")})
                  AND (erased_at IS NULL OR name <> ? OR photo_url IS NOT NULL)`,
              [ERASED_NAME, t, ...ids, ERASED_NAME],
            )
          : 0;

        const c = { people, savedReports, athletes };
        const sum = people + savedReports + athletes;
        // Inside the academy's transaction, before it commits: a failed publish rolls the
        // change back and the redelivery tries again.
        if (sum > 0)
          await recordSystemAudit(tenantID, "Account erasure", {
            action: "reports_member.erased",
            scopePath: "",
            target: { type: "user", id: msg.userId, label: null },
            changes: erasureAuditChanges(c),
            dedupeKey: `reports.erased:${tenantID}:${msg.userId}`,
          });
        return sum;
      });
      if (total > 0) tenants++;
      rows += total;
    } catch (e) {
      logError("reports member erasure failed for a tenant", {
        tenant: tenantID,
        error: e instanceof Error ? e.message : "unknown",
      });
      throw e;
    }
  }
  return { tenants, rows };
}

export const _accountErased = new Subscription(accountErased, "reports-account-erased", {
  handler: async (msg) => {
    await alertOnLastAttempt("reports-account-erased", msg.userId, () => onAccountErased(msg));
  },
  // ACCOUNT_ERASED_RETRY (lib/account-erased-retry.ts): done well inside the 2-day erase margin.
  retryPolicy: { minBackoff: "10s", maxBackoff: "10m", maxRetries: 20 },
});
