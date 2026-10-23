import { entitlementKeys, unitMoves } from "@academorix/domain";
import { toPublicId } from "@academorix/db";

import { tenantRoot, type Tx } from "../op";
import { lockAthleteUnits, postUnits } from "./consumption";

/*
 * Spec 058 E.18 — unit lots past their last day (`expires_on`, inclusive) expire, and families
 * hear 7 days and 1 day before (R-61, AC-13). Both run in the daily unit-expiry cron
 * (internal.ts), one `writeOp` per tenant keyed by the day, so a replayed run is a no-op.
 *
 *   expire: every available unit of an expired lot moves available → expired, under the athlete
 *       lock (E.10 / E.14 take it too). Reserved units stay: their session is on or before the
 *       last day (funding never draws an expired lot). If a cancel releases them later, the next
 *       run expires them — the key carries the day (`expire:<grant>:<day>`) for that reason.
 *   notice: lots with units left whose last day is exactly 7 or 1 days away emit
 *       `session-units-expiring`; notifications tells the payer once per lot and threshold.
 *       shortcut: a day the cron does not run skips that day's notices; upgrade to a sent-notice
 *       table if the cron proves unreliable.
 *       Allowance lots are left out: they end with every billing cycle by design.
 *
 * INTEGRATION(spec 058 E.17): a paid pack's expired units become deferred_breakage on the money
 * ledger once deferred revenue lands; this slice moves units only.
 */

const TENANT = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";
const AVAILABLE = `(SELECT COALESCE(SUM(e.units), 0)::int FROM entitlement_entries e
   WHERE e.tenant_id = ${TENANT} AND e.grant_id = g.id AND e.bucket = 'available')`;

export const UNIT_EXPIRY_NOTICE_DAYS = [7, 1] as const;

/** Expire the available units of every lot whose last day is before `tx.today`. */
export async function expireUnits(tx: Tx): Promise<number> {
  const lots = await tx.em.execute<{ id: string; athlete_id: string }[]>(
    `SELECT g.id::text AS id, g.athlete_id::text AS athlete_id FROM entitlement_grants g
      WHERE g.tenant_id = ${TENANT} AND g.expires_on < ?::date AND ${AVAILABLE} > 0
      ORDER BY g.athlete_id, g.id`,
    [tx.today],
  );
  let expired = 0;
  const root = lots.length ? await tenantRoot(tx) : "";
  for (const lot of lots) {
    await lockAthleteUnits(tx, lot.athlete_id);
    // Re-read under the lock: a booking may have drawn or released units since the scan.
    const [{ units } = { units: 0 }] = await tx.em.execute<{ units: number }[]>(
      `SELECT ${AVAILABLE} AS units FROM entitlement_grants g WHERE g.tenant_id = ${TENANT} AND g.id = ?`,
      [lot.id],
    );
    if (units <= 0) continue;
    const posted = await postUnits(
      tx,
      { kind: "expire", key: entitlementKeys.expire(lot.id, tx.today), athleteId: lot.athlete_id },
      unitMoves.expire(lot.id, units),
    );
    if (!posted.fresh) continue;
    expired += units;
    await tx.audit({
      action: "session_units.expired",
      scopePath: root,
      target: {
        type: "session_units",
        id: toPublicId("entitlementGrant", lot.id),
        athleteId: toPublicId("athlete", lot.athlete_id),
      },
      changes: [{ field: "expiredUnits", after: units, class: "public" }],
      dedupeKey: `session_units.expired:${lot.id}:${tx.today}`,
    });
  }
  return expired;
}

/** Emit `session-units-expiring` for lots 7 or 1 days from their last day with units left. */
export async function noticeExpiringUnits(tx: Tx): Promise<number> {
  const lots = await tx.em.execute<
    {
      id: string;
      athlete_id: string;
      payer_user_id: string;
      expires_on: string;
      days_left: number;
      units: number;
    }[]
  >(
    `SELECT g.id::text AS id, g.athlete_id::text AS athlete_id,
            g.payer_user_id::text AS payer_user_id, g.expires_on::text AS expires_on,
            (g.expires_on - ?::date) AS days_left, ${AVAILABLE} AS units
       FROM entitlement_grants g
      WHERE g.tenant_id = ${TENANT} AND g.source <> 'allowance'
        AND (g.expires_on - ?::date) = ANY(?::int[]) AND ${AVAILABLE} > 0
      ORDER BY g.id`,
    [tx.today, tx.today, `{${UNIT_EXPIRY_NOTICE_DAYS.join(",")}}`],
  );
  for (const lot of lots) {
    const grantId = toPublicId("entitlementGrant", lot.id);
    await tx.emit({
      topic: "session-units-expiring",
      message: {
        version: 1,
        dedupeKey: `session-units-expiring:${grantId}:${lot.days_left}`,
        tenantId: tx.tenantID,
        grantId,
        athleteId: toPublicId("athlete", lot.athlete_id),
        payerUserId: toPublicId("user", lot.payer_user_id),
        units: lot.units,
        expiresOn: lot.expires_on,
        daysLeft: lot.days_left,
        occurredAt: tx.now.toISOString(),
      },
    });
  }
  return lots.length;
}
