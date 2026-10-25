import {
  addDaysIso,
  addMonthsIso,
  carryoverGrant,
  entitlementKeys,
  unitMoves,
} from "@academorix/domain";
import { toPublicId } from "@academorix/db";

import { tenantRoot, type Tx } from "../op";
import { lockAthleteUnits, postUnits } from "./consumption";
import { carryDeferred } from "./deferred";
import { grantUnits } from "./units";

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
 *   carryover (E.38): an allowance lot ending with units left, on a membership that renews into
 *       the next cycle (active / past_due, not cancelling, next bill = the day after the lot),
 *       carries up to its plan version's `carryoverMax` into a `carryover` lot expiring at the
 *       next cycle's end (`carryover:<membership>:<nextStart>`, granted once). The carried units
 *       leave the old lot as the `expire` txn `carryover:<grant>`; the rest expire as usual.
 *
 * Spec 058 §6: a deferred lot's expired units post `deferred_breakage` on the money ledger
 * (`syncDeferred`, inside `postUnits`); carried units move their value with `carryDeferred`.
 */

const TENANT = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";
const AVAILABLE = `(SELECT COALESCE(SUM(e.units), 0)::int FROM entitlement_entries e
   WHERE e.tenant_id = ${TENANT} AND e.grant_id = g.id AND e.bucket = 'available')`;

export const UNIT_EXPIRY_NOTICE_DAYS = [7, 1] as const;

// The cycle lengths the renewal cron uses (internal.ts PERIOD_MONTHS).
const CYCLE_MONTHS: Record<string, number> = { monthly: 1, termly: 4, annual: 12 };

/** E.38: carry up to the plan's cap of an ending allowance lot into the next cycle; units carried. */
async function carryOver(tx: Tx, grantId: string, units: number): Promise<number> {
  const [row] = await tx.em.execute<
    {
      athlete_id: string;
      payer_user_id: string;
      membership_id: string;
      next_start: string;
      cadence: string;
      cap: number;
      price_version_id: string;
      eligibility: Record<string, unknown>;
    }[]
  >(
    `SELECT g.athlete_id::text AS athlete_id, g.payer_user_id::text AS payer_user_id,
            g.membership_id::text AS membership_id, (g.cycle_end + 1)::text AS next_start,
            m.cadence, g.price_version_id::text AS price_version_id, g.eligibility,
            CASE WHEN jsonb_typeof(pv.terms->'carryoverMax') = 'number'
                 THEN (pv.terms->>'carryoverMax')::int ELSE 0 END AS cap
       FROM entitlement_grants g
       JOIN price_versions pv ON pv.id = g.price_version_id
       JOIN memberships m ON m.tenant_id = g.tenant_id AND m.id = g.membership_id
      WHERE g.tenant_id = ${TENANT} AND g.id = ? AND g.source = 'allowance'
        AND g.cycle_end IS NOT NULL AND m.status IN ('active', 'past_due')
        AND NOT m.cancel_at_period_end AND m.next_bill_on = g.cycle_end + 1`,
    [grantId],
  );
  const months = row ? CYCLE_MONTHS[row.cadence] : undefined;
  if (!row || !months) return 0;
  const c = carryoverGrant({
    unusedUnits: units,
    carryoverMax: row.cap,
    membershipId: row.membership_id,
    nextPeriodStart: row.next_start,
    nextPeriodEnd: addDaysIso(addMonthsIso(row.next_start, months), -1),
  });
  if (!c) return 0;
  const granted = await grantUnits(tx, {
    key: c.key,
    source: c.source,
    athleteUuid: row.athlete_id,
    payerUuid: row.payer_user_id,
    units: c.units,
    validFrom: row.next_start,
    expiresOn: c.expiresOn,
    membershipUuid: row.membership_id,
    priceVersionId: row.price_version_id,
    eligibility: row.eligibility,
  });
  // Already carried (a unit released after the first run): what is left now simply expires.
  if (!granted.created || !granted.id) return 0;
  await postUnits(
    tx,
    { kind: "expire", key: `carryover:${grantId}`, athleteId: row.athlete_id, skipDeferred: true },
    unitMoves.expire(grantId, c.units),
  );
  // Spec 058 §6: the carried units keep their value, deferred on the carry-over lot.
  await carryDeferred(tx, grantId, granted.id);
  return c.units;
}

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
    const target = {
      type: "session_units",
      id: toPublicId("entitlementGrant", lot.id),
      athleteId: toPublicId("athlete", lot.athlete_id),
    };
    const carried = await carryOver(tx, lot.id, units);
    if (carried > 0)
      await tx.audit({
        action: "session_units.carried_over",
        scopePath: root,
        target,
        changes: [{ field: "carriedUnits", after: carried, class: "public" }],
        dedupeKey: `session_units.carried_over:${lot.id}`,
      });
    const left = units - carried;
    if (left <= 0) continue;
    const posted = await postUnits(
      tx,
      { kind: "expire", key: entitlementKeys.expire(lot.id, tx.today), athleteId: lot.athlete_id },
      unitMoves.expire(lot.id, left),
    );
    if (!posted.fresh) continue;
    expired += left;
    await tx.audit({
      action: "session_units.expired",
      scopePath: root,
      target,
      changes: [{ field: "expiredUnits", after: left, class: "public" }],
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
