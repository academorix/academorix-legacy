import { withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { error } from "encore.dev/log";

import { raiseFinanceAlert } from "../actions/alerts.action";
import { connectRow } from "../actions/api-connect.action";
import { systemActor, tenantRoot, writeOp } from "./op.service";
import { getOrm } from "../../../database/orm";
import { paymentProviderFor, type ConnectBalanceLine, type ConnectPayout } from "./stripe.service";

/*
 * Row 2.46 — Stripe ↔ ledger reconciliation of the academy's connected account (ADR 0006: the
 * ledger's `cash` account IS the academy's Stripe balance). Daily, per `connect_accounts` row:
 *
 *   Stripe (available + pending)  vs  ledger cash − payouts in transit
 *
 * (Stripe takes a payout off the balance when it is created; the ledger books it on `payout.paid`.)
 * Plus the refs the ledger has no posting for: Stripe payouts since the last run that are paid but
 * not booked, or failed but booked and never reversed; our succeeded intents / processed card
 * refunds with a provider ref but no posting. A drift ≠ 0 is audited and alerted (ids + amounts).
 */

/** Payouts Stripe has already taken off the balance that `payout.paid` hasn't booked yet. */
const IN_TRANSIT = new Set(["pending", "in_transit"]);
const UNMATCHED_MAX = 50;

export interface ReconLine {
  currency: string;
  stripeMinor: number;
  ledgerMinor: number;
  driftMinor: number;
}

/** Per currency: Stripe's balance against the ledger's cash minus payouts in transit. */
export function compareBalances(
  stripe: readonly ConnectBalanceLine[],
  cash: ReadonlyMap<string, number>,
  payouts: readonly ConnectPayout[],
): ReconLine[] {
  const transit = new Map<string, number>();
  for (const p of payouts)
    if (IN_TRANSIT.has(p.status))
      transit.set(p.currency, (transit.get(p.currency) ?? 0) + p.amountMinor);
  const stripeBy = new Map<string, number>();
  for (const l of stripe)
    stripeBy.set(l.currency, (stripeBy.get(l.currency) ?? 0) + l.availableMinor + l.pendingMinor);
  const currencies = [...new Set([...stripeBy.keys(), ...cash.keys()])].sort();
  return currencies.map((currency) => {
    const stripeMinor = stripeBy.get(currency) ?? 0;
    const ledgerMinor = (cash.get(currency) ?? 0) - (transit.get(currency) ?? 0);
    return { currency, stripeMinor, ledgerMinor, driftMinor: stripeMinor - ledgerMinor };
  });
}

/** Payout refs whose Stripe status the ledger doesn't reflect (given the booked posting keys). */
export function unmatchedPayouts(
  payouts: readonly ConnectPayout[],
  bookedKeys: ReadonlySet<string>,
): string[] {
  return payouts
    .filter((p) =>
      p.status === "paid"
        ? !bookedKeys.has(`payout:${p.id}`)
        : p.status === "failed" &&
          bookedKeys.has(`payout:${p.id}`) &&
          !bookedKeys.has(`payout_failed:${p.id}`),
    )
    .map((p) => p.id);
}

async function ledgerCash(em: EntityManager): Promise<Map<string, number>> {
  const rows = await em.execute<{ currency: string; s: string }[]>(
    `SELECT currency, SUM(amount_minor)::text AS s FROM ledger_entries
      WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid AND account = 'cash'
      GROUP BY currency`,
  );
  return new Map(rows.map((r) => [r.currency, Number(r.s)]));
}

/** Our provider refs (intents, card refunds) the ledger never posted. */
async function unpostedRefs(em: EntityManager, accountRef: string): Promise<string[]> {
  const rows = await em.execute<{ ref: string }[]>(
    `SELECT p.provider_ref AS ref FROM payment_intents p
      WHERE p.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND p.status = 'succeeded' AND p.account_ref = ?
        AND NOT EXISTS (SELECT 1 FROM ledger_transactions t
                         WHERE t.tenant_id = p.tenant_id
                           AND t.idempotency_key = 'card_payment:' || p.provider_ref)
     UNION ALL
     SELECT r.provider_ref AS ref FROM refunds r
      WHERE r.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND r.destination = 'card' AND r.status = 'processed' AND r.provider_ref IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM ledger_transactions t
                         WHERE t.tenant_id = r.tenant_id AND t.refund_id = r.id
                           AND t.kind = 'refund_to_card')
     LIMIT ${UNMATCHED_MAX}`,
    [accountRef],
  );
  return rows.map((r) => r.ref);
}

async function bookedPayoutKeys(em: EntityManager, ids: readonly string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const keys = ids.flatMap((id) => [`payout:${id}`, `payout_failed:${id}`]);
  const rows = await em.execute<{ k: string }[]>(
    `SELECT idempotency_key AS k FROM ledger_transactions
      WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND idempotency_key IN (${keys.map(() => "?").join(", ")})`,
    keys,
  );
  return new Set(rows.map((r) => r.k));
}

export interface ReconResult {
  lines: (ReconLine & { unmatchedRefs: string[] })[];
}

/**
 * Reconciles one tenant's connected account for `day`. Deterministic per day + tenant: a replayed
 * cron run replays the stored result (writeOp), never a second row. 0 lines: no connected account.
 */
export async function reconcileTenant(tenantId: string, day: string): Promise<ReconResult> {
  const row = await withTenant(await getOrm(), { tenantID: tenantId }, connectRow);
  if (!row) return { lines: [] };
  // Stripe first, outside the transaction (a network call never holds the tenant's lock).
  const provider = await paymentProviderFor(tenantId);
  const [stripe, payouts] = await Promise.all([
    provider.retrieveBalance(row.account_ref),
    provider.listPayouts(row.account_ref, 100),
  ]);
  return writeOp(
    systemActor(tenantId, "Reconciliation"),
    { op: "reconcile", key: `reconcile:${day}:${tenantId}`, request: { day } },
    async (tx) => {
      const last = await tx.em.execute<{ at: Date | string | null }[]>(
        `SELECT MAX(created_at) AS at FROM reconciliation_runs
          WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`,
      );
      const since = last[0]?.at ? new Date(last[0].at).toISOString() : "";
      const recent = payouts.filter((p) => p.createdAt >= since);
      const booked = await bookedPayoutKeys(
        tx.em,
        recent.map((p) => p.id),
      );
      const payoutRefs = unmatchedPayouts(recent, booked);
      const ours = await unpostedRefs(tx.em, row.account_ref);
      const byCurrency = new Map<string, string[]>();
      for (const p of recent)
        if (payoutRefs.includes(p.id))
          byCurrency.set(p.currency, [...(byCurrency.get(p.currency) ?? []), p.id]);

      const lines = compareBalances(stripe, await ledgerCash(tx.em), payouts).map((l) => ({
        ...l,
        // shortcut: our unposted intent / refund refs are listed on every currency line (the
        // query keeps no currency); split them once an academy settles in more than one.
        unmatchedRefs: [...(byCurrency.get(l.currency) ?? []), ...ours].slice(0, UNMATCHED_MAX),
      }));
      for (const l of lines) {
        await tx.em.execute(
          `INSERT INTO reconciliation_runs
             (id, tenant_id, account_ref, day, currency, stripe_minor, ledger_minor, drift_minor,
              unmatched_refs, created_at)
           VALUES (gen_random_uuid(), NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, ?, ?, ?, ?, ?::text[], ?)
           ON CONFLICT (tenant_id, day, currency) DO NOTHING`,
          [
            row.account_ref,
            day,
            l.currency,
            l.stripeMinor,
            l.ledgerMinor,
            l.driftMinor,
            // A Postgres array literal: the driver would spread a JS array into the VALUES list.
            `{${l.unmatchedRefs.map((r) => JSON.stringify(r)).join(",")}}`,
            tx.now,
          ],
        );
        if (l.driftMinor === 0 && !l.unmatchedRefs.length) continue;
        await tx.audit({
          action: "connect.drift_detected",
          scopePath: await tenantRoot(tx),
          target: {
            type: "connect_account",
            id: row.account_ref,
            label: `acct_…${row.account_ref.slice(-4)}`,
          },
          changes: [
            { field: "currency", after: l.currency, class: "public" },
            { field: "stripeMinor", after: l.stripeMinor, class: "internal" },
            { field: "ledgerMinor", after: l.ledgerMinor, class: "internal" },
            { field: "driftMinor", after: l.driftMinor, class: "internal" },
            { field: "unmatchedRefs", after: l.unmatchedRefs, class: "internal" },
          ],
          dedupeKey: `connect.drift_detected:${tenantId}:${day}:${l.currency}`,
        });
        // A row staff see in the console (finance alerts), written once per day and currency.
        await raiseFinanceAlert(tx.em, {
          kind: "reconciliation_drift",
          amountMinor: l.driftMinor,
          currency: l.currency,
          providerRef: row.account_ref,
          detail:
            l.driftMinor !== 0
              ? `The Stripe balance and the ledger differ by ${l.driftMinor} (minor units, ${l.currency}) on ${day}.${l.unmatchedRefs.length ? ` ${l.unmatchedRefs.length} Stripe payment(s) have no matching booking.` : ""} Check payouts, disputes and payments not booked.`
              : `${l.unmatchedRefs.length} Stripe payment(s) on ${day} have no matching booking in the ledger.`,
          dedupeKey: `reconciliation_drift:${day}:${l.currency}`,
        });
        // The ops alert: a stable message for the log-based alert rule (ids + amounts only).
        // shortcut: no ops channel exists yet; route to Slack with row 20.41's SlackOpsWebhook.
        error("commerce reconciliation drift", {
          code: "commerce.reconcile_drift",
          tenant: tenantId,
          account: row.account_ref,
          currency: l.currency,
          driftMinor: l.driftMinor,
          unmatched: l.unmatchedRefs.length,
        });
      }
      return { lines };
    },
  );
}
