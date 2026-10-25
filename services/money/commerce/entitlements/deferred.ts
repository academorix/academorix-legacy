import {
  carryoverEntries,
  deferralEntries,
  deferredClassOf,
  deferredTarget,
  deferredTrueUp,
  entitlementKeys,
  type UnitEntry,
} from "@academorix/domain";
import { fromPublicId, toPublicId } from "@academorix/db";

import type { Invoice } from "../entities";
import { post } from "../ledger";
import { revenueRecognitionFor } from "../settings-read";
import type { Tx } from "../op";

/*
 * Spec 058 §6 (ACA-517) — deferred revenue on the money ledger for session lots, on rows. Rules
 * live in the domain (`deferred-revenue.ts`); this file reads a lot's state and posts.
 *
 *   deferLot          a paid-for lot is granted → `revenue_deferred` (Dr revenue · Cr deferred),
 *                     key `rev:issued:<lot>`; only on `revenue.recognition = consumption`.
 *   syncDeferred      after every unit txn: true the lot's deferred balance up to live units ×
 *                     unit value → `revenue_recognised` / `deferred_breakage` / `revenue_reversed`,
 *                     key `rev:<class>:<lot>:<unit txn key>` (a replayed unit txn posts nothing).
 *   carryDeferred     E.38 carry-over: the carried units' value moves lot → lot.
 *   undeferInvoice    a voided invoice: its lots' remaining deferral goes back to revenue (the
 *                     void already reversed the invoice's revenue) and the lot is closed — its
 *                     units stay usable but earn nothing more.
 *
 * Lots granted before this landed, make-up / trial / staff lots and lots granted on `invoice`
 * books carry no deferral: syncDeferred leaves them alone. PAYG is not invoiced at booking yet
 * (INTEGRATION spec 058 E.22), so it has nothing to defer; an extra / post-attendance PAYG
 * invoice is earned at once.
 */

const T = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";

interface LotState {
  units: number;
  live: number;
  valueMinor: number;
  deferredMinor: number;
  currency: string | null;
  costCentre: string | null;
  invoiceUuid: string | null;
  closed: boolean;
}

async function lotState(tx: Tx, lotUuid: string): Promise<LotState | null> {
  const [r] = await tx.em.execute<
    {
      units: number;
      live: string;
      value: string;
      deferred: string;
      currency: string | null;
      cost_centre: string | null;
      invoice_id: string | null;
      closed: boolean | null;
    }[]
  >(
    `SELECT g.units,
            COALESCE((SELECT SUM(u.units) FROM entitlement_entries u
                       WHERE u.tenant_id = g.tenant_id AND u.grant_id = g.id
                         AND u.bucket IN ('available', 'reserved')), 0)::text AS live,
            d.value::text AS value, d.deferred::text AS deferred, d.currency, d.cost_centre,
            d.invoice_id, d.closed
       FROM entitlement_grants g
       CROSS JOIN LATERAL (
         SELECT -COALESCE(SUM(e.amount_minor) FILTER (WHERE t.kind = 'revenue_deferred'
                   OR (t.kind = 'deferred_carryover' AND e.amount_minor < 0)), 0) AS value,
                -COALESCE(SUM(e.amount_minor), 0) AS deferred,
                MIN(e.currency) AS currency,
                (array_agg(t.cost_centre ORDER BY t.at, t.id))[1] AS cost_centre,
                (array_agg(t.invoice_id::text ORDER BY t.at, t.id))[1] AS invoice_id,
                bool_or(t.idempotency_key LIKE 'rev:undefer:%') AS closed
           FROM ledger_entries e
           JOIN ledger_transactions t ON t.tenant_id = e.tenant_id AND t.id = e.txn_id
          WHERE e.tenant_id = g.tenant_id AND e.lot_id = g.id AND e.account = 'deferred_revenue'
       ) d
      WHERE g.tenant_id = ${T} AND g.id = ?`,
    [lotUuid],
  );
  if (!r) return null;
  return {
    units: Number(r.units),
    live: Number(r.live),
    valueMinor: Number(r.value),
    deferredMinor: Number(r.deferred),
    currency: r.currency,
    costCentre: r.cost_centre,
    invoiceUuid: r.invoice_id,
    closed: r.closed === true,
  };
}

const invoiceRef = (uuid: string | null) => (uuid ? toPublicId("invoice", uuid) : null);

/** Defer a just-granted lot's net value (consumption books only; a replay posts once). */
export async function deferLot(
  tx: Tx,
  lot: {
    uuid: string;
    valueMinor: number;
    currency: string;
    invoiceId: string | null;
    costCentre: string | null;
  },
): Promise<boolean> {
  if (lot.valueMinor <= 0) return false;
  if ((await revenueRecognitionFor(tx.tenantID)) !== "consumption") return false;
  const r = await post(tx.em, {
    kind: "revenue_deferred",
    memo: `Session lot ${toPublicId("entitlementGrant", lot.uuid)} deferred`,
    entries: deferralEntries(lot.uuid, lot.valueMinor, lot.currency),
    ref: { invoiceId: lot.invoiceId },
    costCentre: lot.costCentre,
    key: `rev:issued:${lot.uuid}`,
    at: tx.now,
  });
  return r.created;
}

/**
 * The plan cycle's allowance lot of `membershipId` starting `cycleStart`, deferred at the net of
 * its invoice line `lineIndex` (cycle net ÷ included sessions per unit).
 */
export async function deferAllowance(
  tx: Tx,
  inv: Invoice,
  lineIndex: number,
  membershipId: string,
  cycleStart: string,
): Promise<void> {
  const line = inv.lines[lineIndex];
  if (!line || line.netMinor <= 0) return;
  const [lot] = await tx.em.execute<{ id: string }[]>(
    `SELECT id::text AS id FROM entitlement_grants WHERE tenant_id = ${T} AND grant_key = ?`,
    [entitlementKeys.allowance(fromPublicId("membership", membershipId), cycleStart)],
  );
  if (!lot) return;
  await deferLot(tx, {
    uuid: lot.id,
    valueMinor: line.netMinor,
    currency: inv.currency,
    invoiceId: inv.id,
    costCentre: inv.scopePath,
  });
}

const MONEY_BUCKETS = new Set(["issued", "consumed", "forfeited", "expired"]);

/** After a unit txn: true up the deferred balance of every deferred lot it moved. */
export async function syncDeferred(
  tx: Tx,
  unitKey: string,
  entries: readonly UnitEntry[],
): Promise<void> {
  const lots = [
    ...new Set(entries.filter((e) => MONEY_BUCKETS.has(e.bucket)).map((e) => e.grantId)),
  ];
  for (const lot of lots) {
    const s = await lotState(tx, lot);
    if (!s || s.valueMinor <= 0 || s.closed || !s.currency) continue;
    const cls = deferredClassOf(entries, lot);
    const up = deferredTrueUp({
      lotId: lot,
      valueMinor: s.valueMinor,
      units: s.units,
      live: s.live,
      deferredMinor: s.deferredMinor,
      currency: s.currency,
      cls,
    });
    if (!up) continue;
    await post(tx.em, {
      kind: up.kind,
      memo: `Session lot ${toPublicId("entitlementGrant", lot)} · ${cls}`,
      entries: up.entries,
      ref: { invoiceId: invoiceRef(s.invoiceUuid) },
      costCentre: s.costCentre,
      key: `rev:${cls}:${lot}:${unitKey}`,
      at: tx.now,
    });
  }
}

/** E.38: after `fromLot`'s carried units left it, move their deferred value onto `toLot`. */
export async function carryDeferred(tx: Tx, fromLot: string, toLot: string): Promise<void> {
  const s = await lotState(tx, fromLot);
  if (!s || s.valueMinor <= 0 || s.closed || !s.currency) return;
  const carried = s.deferredMinor - deferredTarget(s.valueMinor, s.units, s.live);
  if (carried <= 0) return;
  await post(tx.em, {
    kind: "deferred_carryover",
    memo: `Session lot ${toPublicId("entitlementGrant", fromLot)} carried over`,
    entries: carryoverEntries(fromLot, toLot, carried, s.currency),
    ref: { invoiceId: invoiceRef(s.invoiceUuid) },
    costCentre: s.costCentre,
    key: `rev:carryover:${toLot}`,
    at: tx.now,
  });
}

/** A voided invoice: release what its lots still defer back to revenue and close them. */
export async function undeferInvoice(tx: Tx, inv: Invoice): Promise<void> {
  const lots = await tx.em.execute<{ lot: string }[]>(
    `SELECT DISTINCT e.lot_id::text AS lot
       FROM ledger_transactions t
       JOIN ledger_entries e ON e.tenant_id = t.tenant_id AND e.txn_id = t.id
      WHERE t.tenant_id = ${T} AND t.invoice_id = ? AND t.kind = 'revenue_deferred'
        AND e.lot_id IS NOT NULL`,
    [fromPublicId("invoice", inv.id)],
  );
  for (const { lot } of lots) {
    const s = await lotState(tx, lot);
    if (!s || s.closed || !s.currency || s.deferredMinor <= 0) continue;
    await post(tx.em, {
      kind: "revenue_recognised",
      memo: `Void ${inv.number}: session lot ${toPublicId("entitlementGrant", lot)} released`,
      entries: [
        {
          account: "deferred_revenue",
          amountMinor: s.deferredMinor,
          currency: s.currency,
          lotId: lot,
        },
        { account: "revenue", amountMinor: -s.deferredMinor, currency: s.currency },
      ],
      ref: { invoiceId: inv.id },
      costCentre: s.costCentre,
      key: `rev:undefer:${lot}`,
      at: tx.now,
    });
  }
}
