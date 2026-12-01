import {
  deferRevenueEntries,
  deferredBreakageEntries,
  deferredShare,
  recogniseRevenueEntries,
  reverseRecognitionEntries,
} from "@academorix/domain";

import { post } from "../../commerce/services/ledger.service";
import type { Tx } from "../../commerce/services/op.service";

/*
 * Spec 058 E.17 — deferred revenue on the money ledger. A pack is paid up front for sessions not
 * yet delivered, so its net price is a liability until the sessions are used:
 *
 *   pack sale (invoice paid)    revenue_deferred     Dr revenue          Cr deferred_revenue
 *   session consumed/forfeited  revenue_recognised   Dr deferred_revenue Cr revenue
 *   correction of that mark     revenue_reversed     Dr revenue          Cr deferred_revenue
 *   paid units expired unused   deferred_breakage    Dr deferred_revenue Cr breakage
 *
 * Only lots with a `deferred_revenue_lots` row take part (paid packs). Allowances are billed per
 * cycle and recognised by the invoice itself; make-up, trial, adjustment and exception lots were
 * never paid for. What a lot has recognised or broken is a SUM over `deferred_revenue_postings`,
 * and the last units of a lot take the rounding remainder (`deferredShare`), so a lot's postings
 * always add up to exactly what was deferred.
 *
 * Every posting has a key unique per tenant (`recognise:<attendanceEvent>:<grant>`,
 * `recognise:forfeit:<booking>:<grant>`, `breakage:<grant>:<day>`, `rev:<postingKey>`): a replay
 * posts once. Callers hold the athlete's unit lock (`lockAthleteUnits`), so two postings of one
 * lot never race. Ids and amounts only.
 */

const T = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";

/** Pack sale: defer the net price of one lot. Idempotent on the grant. */
export async function deferPackSale(
  tx: Tx,
  lot: {
    grantUuid: string;
    invoiceUuid: string | null;
    invoiceId: string | null;
    units: number;
    netMinor: number;
    currency: string;
  },
): Promise<boolean> {
  if (lot.netMinor <= 0 || lot.units <= 0) return false;
  const rows = await tx.em.execute<{ grant_id: string }[]>(
    `INSERT INTO deferred_revenue_lots (grant_id, tenant_id, currency, total_units, deferred_minor,
       invoice_id, created_at)
     VALUES (?, ${T}, ?, ?, ?, ?, ?)
     ON CONFLICT (grant_id) DO NOTHING RETURNING grant_id`,
    [lot.grantUuid, lot.currency, lot.units, lot.netMinor, lot.invoiceUuid, tx.now.toISOString()],
  );
  if (!rows.length) return false;
  await post(tx.em, {
    kind: "revenue_deferred",
    memo: "Pack sale deferred until the sessions are used",
    entries: deferRevenueEntries(lot.netMinor, lot.currency),
    ref: { invoiceId: lot.invoiceId },
    key: `deferred:sale:${lot.grantUuid}`,
    at: tx.now,
  });
  return true;
}

interface LotState {
  currency: string;
  totalUnits: number;
  deferredMinor: number;
  settledUnits: number;
  settledMinor: number;
}

async function lotState(tx: Tx, grantUuid: string): Promise<LotState | null> {
  const rows = await tx.em.execute<
    {
      currency: string;
      total_units: number;
      deferred_minor: string;
      units: string;
      minor: string;
    }[]
  >(
    `SELECT l.currency, l.total_units, l.deferred_minor::text AS deferred_minor,
            COALESCE(SUM(p.units), 0)::text AS units,
            COALESCE(SUM(p.amount_minor), 0)::text AS minor
       FROM deferred_revenue_lots l
       LEFT JOIN deferred_revenue_postings p ON p.tenant_id = l.tenant_id AND p.grant_id = l.grant_id
      WHERE l.tenant_id = ${T} AND l.grant_id = ?
      GROUP BY l.grant_id`,
    [grantUuid],
  );
  const r = rows[0];
  if (!r) return null;
  return {
    currency: r.currency,
    totalUnits: r.total_units,
    deferredMinor: Number(r.deferred_minor),
    settledUnits: Number(r.units),
    settledMinor: Number(r.minor),
  };
}

const POSTING_KEY_TAKEN = `SELECT 1 FROM deferred_revenue_postings WHERE tenant_id = ${T} AND key = ?`;

/**
 * `units` of a lot were used (`revenue_recognised`) or expired unused (`deferred_breakage`).
 * Returns the minor units moved; 0 when the lot is not a deferred pack, the key was posted
 * already, or nothing is left to settle.
 */
export async function settleLot(
  tx: Tx,
  s: {
    grantUuid: string;
    units: number;
    kind: "revenue_recognised" | "deferred_breakage";
    key: string;
    /** The ledger memo, when the default ("used" / "expired unused") would say the wrong thing. */
    memo?: string;
  },
): Promise<number> {
  if ((await tx.em.execute(POSTING_KEY_TAKEN, [s.key])).length) return 0;
  const lot = await lotState(tx, s.grantUuid);
  if (!lot) return 0;
  const amount = deferredShare({ ...lot, units: s.units });
  if (amount <= 0) return 0;
  await tx.em.execute(
    `INSERT INTO deferred_revenue_postings (tenant_id, grant_id, key, kind, units, amount_minor, at)
     VALUES (${T}, ?, ?, ?, ?, ?, ?)`,
    [s.grantUuid, s.key, s.kind, s.units, amount, tx.now.toISOString()],
  );
  await post(tx.em, {
    kind: s.kind,
    memo:
      s.memo ??
      (s.kind === "revenue_recognised"
        ? "Pack sessions used: deferred revenue earned"
        : "Pack sessions expired unused: deferred revenue released"),
    entries:
      s.kind === "revenue_recognised"
        ? recogniseRevenueEntries(amount, lot.currency)
        : deferredBreakageEntries(amount, lot.currency),
    key: `deferred:${s.key}`,
    at: tx.now,
  });
  return amount;
}

/**
 * A correction undoes the recognitions whose key starts with `prefix` (one attendance mark's
 * `recognise:<attendanceEvent>:`): each goes back to deferred as a `revenue_reversed`
 * posting, once. Returns the minor units put back.
 */
export async function reverseRecognitions(tx: Tx, prefix: string): Promise<number> {
  const rows = await tx.em.execute<
    { grant_id: string; key: string; units: number; amount_minor: string }[]
  >(
    `SELECT p.grant_id::text AS grant_id, p.key, p.units, p.amount_minor::text AS amount_minor
       FROM deferred_revenue_postings p
      WHERE p.tenant_id = ${T} AND p.kind = 'revenue_recognised' AND starts_with(p.key, ?)
        AND NOT EXISTS (SELECT 1 FROM deferred_revenue_postings r
                         WHERE r.tenant_id = p.tenant_id AND r.key = 'rev:' || p.key)
      ORDER BY p.id`,
    [prefix],
  );
  let total = 0;
  for (const r of rows) {
    const lot = await lotState(tx, r.grant_id);
    if (!lot) continue;
    const amount = Number(r.amount_minor);
    await tx.em.execute(
      `INSERT INTO deferred_revenue_postings (tenant_id, grant_id, key, kind, units, amount_minor, at)
       VALUES (${T}, ?, ?, 'revenue_reversed', ?, ?, ?)`,
      [r.grant_id, `rev:${r.key}`, -r.units, -amount, tx.now.toISOString()],
    );
    await post(tx.em, {
      kind: "revenue_reversed",
      memo: "Attendance corrected: revenue back to deferred",
      entries: reverseRecognitionEntries(amount, lot.currency),
      key: `deferred:rev:${r.key}`,
      at: tx.now,
    });
    total += amount;
  }
  return total;
}

/** Recognise every draw of a funding that was consumed or forfeited, under `keyBase`. */
export async function recogniseDraws(
  tx: Tx,
  draws: readonly { grantId: string; units: number }[],
  keyBase: string,
): Promise<number> {
  let total = 0;
  for (const d of draws)
    total += await settleLot(tx, {
      grantUuid: d.grantId,
      units: d.units,
      kind: "revenue_recognised",
      key: `${keyBase}:${d.grantId}`,
    });
  return total;
}

/** The liability still deferred, per currency — what the trial balance's account shows, by lot. */
export async function deferredLiability(
  tx: Pick<Tx, "em">,
): Promise<{ currency: string; minor: number }[]> {
  const rows = await tx.em.execute<{ currency: string; minor: string }[]>(
    `SELECT l.currency,
            (SUM(l.deferred_minor) - COALESCE(SUM(s.settled), 0))::text AS minor
       FROM deferred_revenue_lots l
       LEFT JOIN (SELECT grant_id, SUM(amount_minor) AS settled
                    FROM deferred_revenue_postings WHERE tenant_id = ${T} GROUP BY grant_id) s
              ON s.grant_id = l.grant_id
      WHERE l.tenant_id = ${T}
      GROUP BY l.currency ORDER BY l.currency`,
  );
  return rows.map((r) => ({ currency: r.currency, minor: Number(r.minor) }));
}
