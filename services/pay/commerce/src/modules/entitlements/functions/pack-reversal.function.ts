import {
  entitlementExceptionKeys,
  lineShareOfReturn,
  packUnitsOwedBack,
  reverseEntries,
  unitMoves,
} from "@academorix/domain";
import { fromPublicId, newPublicId, toPublicId } from "@academorix/db";

import {
  DisputeRow,
  OrderRow,
  RefundRow,
  ReturnRow,
  type Invoice,
} from "../../../database/entities/entities";
import { tenantRoot, type Tx } from "../../commerce/services/op.service";
import { settleLot } from "./deferred.function";
import { postUnits } from "../services/units.service";

/*
 * Billing day 1 (risk R3): a session pack whose money went back keeps no free credits. When a
 * pack's invoice is refunded (any refund, processed) or its card payment is lost in a dispute (lost
 * or accepted), each lot it granted gives back the share of ITS OWN invoice line that went back,
 * in credits (`packUnitsOwedBack`, rounded up). A refund of a return belongs to the returned line
 * only (a refund of another line takes nothing); a refund or dispute on the whole invoice is shared
 * by the lines in proportion to their gross (`lineShareOfReturn`). Two siblings' packs on one
 * invoice are two lines, each with its own lot:
 *
 *   - unused (available) credits are taken back — a `reverse` unit txn of the grant keyed
 *     `pack-return:<grant>:<owed>`, so a replay or a second event takes nothing twice — and the
 *     pack's deferred revenue for them is released (like an admin removal, `adjust.ts`);
 *   - credits already used or booked can't be taken back: they are never pushed below zero, and the
 *     shortfall goes to Finance > Exceptions as ONE `pack_reversed` row per lot (units = credits
 *     staff should look at; a later refund adds to it).
 *
 * Runs inside the transaction that processed the refund or recorded the dispute's loss.
 */

const T = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";

/** Money of this invoice that went back for one line: its refunds (by return line, or shared) and
 * lost / accepted disputes (shared). */
async function returnedForLine(
  tx: Tx,
  inv: Invoice,
  line: { id: string; grossMinor: number },
  invoiceGrossMinor: number,
): Promise<number> {
  const refunds = await tx.em.find(RefundRow, { invoiceId: inv.id as never, status: "processed" });
  const returnIds = refunds.flatMap((r) => (r.returnId ? [r.returnId as string] : []));
  const returns = returnIds.length
    ? await tx.em.find(ReturnRow, { id: { $in: returnIds as never[] } })
    : [];
  const lineOfReturn = new Map(returns.map((r) => [r.id as string, r.lineId]));
  const disputes = await tx.em.find(DisputeRow, {
    invoiceId: inv.id as never,
    status: { $in: ["lost", "accepted"] },
  });
  const share = (amountMinor: number, returnLineId: string | null) =>
    lineShareOfReturn({
      amountMinor,
      returnLineId,
      lineId: line.id,
      lineGrossMinor: line.grossMinor,
      invoiceGrossMinor,
    });
  const total =
    refunds.reduce(
      (s, r) =>
        s +
        share(r.amountMinor, r.returnId ? (lineOfReturn.get(r.returnId as string) ?? null) : null),
      0,
    ) + disputes.reduce((s, d) => s + share(d.amountMinor, null), 0);
  return Math.min(total, line.grossMinor);
}

interface LotRow {
  id: string;
  athlete_id: string;
  units: number;
  available: string;
  taken: string;
  flagged: number | null;
}

/** Take back what the pack lots of `inv` owe after money went back; returns the credits taken. */
export async function reversePackCredits(tx: Tx, inv: Invoice): Promise<number> {
  const invoiceUuid = fromPublicId("invoice", inv.id);
  const lots = await tx.em.execute<{ id: string; athlete_id: string; grant_key: string }[]>(
    `SELECT id::text AS id, athlete_id::text AS athlete_id, grant_key FROM entitlement_grants
      WHERE tenant_id = ${T} AND invoice_id = ? AND source = 'pack' ORDER BY athlete_id, id`,
    [invoiceUuid],
  );
  if (!lots.length || !inv.orderId) return 0;
  const order = await tx.em.findOne(OrderRow, { id: inv.orderId as never });
  if (!order) return 0;
  const gross = (l: { netMinor: number; taxMinor: number }) => l.netMinor + l.taxMinor;
  const invoiceGross = order.lines.reduce((s, l) => s + gross(l), 0);
  let takenTotal = 0;
  for (const lot of lots) {
    // The lot's own line (`pack:<invoice>:<line>`) and what went back for it.
    const line = order.lines.find((l) => `pack:${invoiceUuid}:${l.id}` === lot.grant_key);
    if (!line) continue;
    const lineGross = gross(line);
    const returned = await returnedForLine(
      tx,
      inv,
      { id: line.id, grossMinor: lineGross },
      invoiceGross,
    );
    if (returned <= 0) continue;
    // The athlete's unit lock (the same one funding and consumption take; inlined, so refunds don't
    // import the consumption subscribers).
    await tx.em.execute(`SELECT pg_advisory_xact_lock(hashtextextended(?, 0))`, [
      `${tx.tenantID}|athlete-units|${lot.athlete_id}`,
    ]);
    const [g] = await tx.em.execute<LotRow[]>(
      `SELECT g.id::text AS id, g.athlete_id::text AS athlete_id, g.units,
              COALESCE((SELECT SUM(e.units) FROM entitlement_entries e
                         WHERE e.tenant_id = g.tenant_id AND e.grant_id = g.id
                           AND e.bucket = 'available'), 0)::text AS available,
              COALESCE((SELECT SUM(e.units) FROM entitlement_entries e
                          JOIN entitlement_txns t ON t.id = e.txn_id
                         WHERE e.tenant_id = g.tenant_id AND e.grant_id = g.id
                           AND e.bucket = 'issued'
                           AND starts_with(t.key, 'pack-return:' || g.id::text || ':')), 0)::text AS taken,
              (SELECT x.units FROM entitlement_exceptions x
                WHERE x.tenant_id = g.tenant_id
                  AND x.exception_key = 'pack_reversed:' || g.id::text) AS flagged
         FROM entitlement_grants g WHERE g.tenant_id = ${T} AND g.id = ?`,
      [lot.id],
    );
    if (!g) continue;
    const owed = packUnitsOwedBack({
      lotUnits: g.units,
      returnedMinor: returned,
      paidMinor: lineGross,
    });
    const need = owed - Number(g.taken) - (g.flagged ?? 0);
    if (need <= 0) continue;
    const take = Math.min(need, Math.max(0, Number(g.available)));
    if (take > 0) {
      await postUnits(tx, {
        // A compensating reverse of the grant (the credits were never earned): system actors (a
        // webhook's lost dispute, a system-rule refund) may post it, unlike a staff `adjust`.
        kind: "reverse",
        key: `pack-return:${g.id}:${owed}`,
        athleteUuid: g.athlete_id,
        entries: reverseEntries(unitMoves.grant(g.id, take)),
        reason: "Pack money returned",
      });
      // The pack's deferred revenue for those credits is no longer owed in sessions.
      await settleLot(tx, {
        grantUuid: g.id,
        units: take,
        kind: "deferred_breakage",
        key: `breakage:pack-return:${g.id}:${owed}`,
        memo: "Pack money returned: unused sessions taken back, deferred revenue released",
      });
      takenTotal += take;
    }
    const short = need - take;
    if (short > 0) await flagShortfall(tx, g, invoiceUuid, short);
    await tx.audit({
      action: "session_pack.credits_reversed",
      scopePath: await tenantRoot(tx),
      target: {
        type: "session_units",
        id: toPublicId("entitlementGrant", g.id),
        athleteId: toPublicId("athlete", g.athlete_id),
      },
      changes: [
        { field: "creditsTaken", after: take, class: "public" },
        { field: "creditsFlagged", after: short, class: "public" },
        { field: "invoiceId", after: inv.id, class: "public" },
      ],
      reason: "Pack money returned",
      dedupeKey: `session_pack.credits_reversed:${g.id}:${owed}`,
    });
  }
  return takenTotal;
}

/** One `pack_reversed` row per lot; a later refund adds its shortfall to it and opens it again. */
async function flagShortfall(tx: Tx, g: LotRow, invoiceUuid: string, short: number) {
  const now = tx.now.toISOString();
  const key = entitlementExceptionKeys.packReversed(g.id);
  const rows = await tx.em.execute<{ id: string; fresh: boolean }[]>(
    `INSERT INTO entitlement_exceptions (id, tenant_id, exception_key, kind, athlete_id, grant_id,
       invoice_id, units, first_seen_at, last_seen_at)
     VALUES (?, ${T}, ?, 'pack_reversed', ?, ?, ?, ?, ?, ?)
     ON CONFLICT (tenant_id, exception_key) DO UPDATE
       SET units = COALESCE(entitlement_exceptions.units, 0) + EXCLUDED.units,
           occurrences = entitlement_exceptions.occurrences + 1,
           last_seen_at = EXCLUDED.last_seen_at,
           status = 'open', resolution = NULL, resolved_by = NULL, resolved_at = NULL,
           resolution_reason = NULL
     RETURNING id::text AS id, (xmax = 0) AS fresh`,
    [
      fromPublicId("entitlementException", newPublicId("entitlementException")),
      key,
      g.athlete_id,
      g.id,
      invoiceUuid,
      short,
      now,
      now,
    ],
  );
  if (rows[0]?.fresh)
    await tx.audit({
      action: "entitlement_exception.raised",
      scopePath: await tenantRoot(tx),
      target: {
        type: "entitlement_exception",
        id: toPublicId("entitlementException", rows[0].id),
        athleteId: toPublicId("athlete", g.athlete_id),
      },
      changes: [
        { field: "kind", after: "pack_reversed", class: "public" },
        { field: "units", after: short, class: "public" },
      ],
      dedupeKey: `entitlement_exception.raised:${key}`,
    });
}
