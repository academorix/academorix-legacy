import { fromPublicId, toPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { reports } from "~encore/clients";

import { invoiceEventReporting } from "../../billing/functions/billing.function";
import { InvoiceRow } from "../../../database/entities/entities";
import {
  ensureEcbHistory,
  freezeFx,
  frozenFxOfRefund,
  reportingCurrencyOf,
} from "../services/fx.service";
import { systemActor, tenantRoot, writeOp } from "../services/op.service";
import { loadSettings } from "../../settings/functions/settings.function";

/*
 * FX backfill (row 2.48, decision D-2). An invoice, payment or processed refund written with no
 * frozen conversion — before `17_fx`, or in a currency nothing had a rate for then (KWD) — is
 * converted once, at the rate in effect on the day its money moved: the ECB publication of that
 * day (history fetched on demand), else the rate the academy entered for the pair. Stripe's rate
 * is not asked for afterwards. A row converted here is append-only like any other; nothing
 * already frozen is touched. The reports read model then takes the new conversions.
 */

/** shortcut: bounded per run so one transaction stays small; the daily cron drains the rest. */
const BATCH = 500;

interface Missing {
  subject: "invoice" | "payment" | "refund";
  subjectKey: string;
  invoiceId: string;
  currency: string;
  amountMinor: number;
  day: string;
}

/** What reports' `syncFxBackfill` takes (academorix/reports/src/modules/read_models/actions/internal.action.ts `FxBackfillSync`). */
interface FxBackfillSync {
  invoices: {
    invoiceId: string;
    reporting: { currency: string; totalMinor: number; amountDueMinor: number };
  }[];
  refunds: { refundId: string; reporting: { currency: string; amountMinor: number } }[];
}

const TENANT = `NULLIF(current_setting('app.tenant_id', true), '')::uuid`;

/** Movements with no frozen conversion, oldest first. */
async function missing(em: EntityManager): Promise<Missing[]> {
  const invoices = await em.execute<{ id: string; currency: string; total: string; day: string }[]>(
    `SELECT i.id::text AS id, i.currency, i.total_minor::text AS total, i.issued_on::text AS day
       FROM invoices i
      WHERE i.tenant_id = ${TENANT} AND i.total_minor > 0
        AND NOT EXISTS (SELECT 1 FROM fx_conversions c
                         WHERE c.tenant_id = i.tenant_id AND c.subject = 'invoice' AND c.invoice_id = i.id)
      ORDER BY i.issued_on, i.id LIMIT ${BATCH}`,
  );
  // A payment's amount is what left the receivable (applyPayment freezes the same number).
  const payments = await em.execute<
    { key: string; invoice_id: string; currency: string; amount: string; day: string }[]
  >(
    `SELECT t.idempotency_key AS key, t.invoice_id::text AS invoice_id, t.currency,
            SUM(-e.amount_minor)::text AS amount, ((t.at AT TIME ZONE 'UTC')::date)::text AS day
       FROM ledger_transactions t JOIN ledger_entries e ON e.txn_id = t.id
      WHERE t.tenant_id = ${TENANT} AND t.invoice_id IS NOT NULL
        AND t.kind IN ('card_payment', 'wallet_payment', 'desk_payment')
        AND e.account LIKE 'receivable:%'
        AND NOT EXISTS (SELECT 1 FROM fx_conversions c
                         WHERE c.tenant_id = t.tenant_id AND c.subject = 'payment'
                           AND c.subject_key = t.idempotency_key)
      GROUP BY t.id
     HAVING SUM(-e.amount_minor) > 0
      ORDER BY t.at, t.id LIMIT ${BATCH}`,
  );
  const refunds = await em.execute<
    { key: string; invoice_id: string; currency: string; amount: string; day: string }[]
  >(
    `SELECT t.idempotency_key AS key, t.invoice_id::text AS invoice_id, r.currency,
            r.amount_minor::text AS amount, ((t.at AT TIME ZONE 'UTC')::date)::text AS day
       FROM ledger_transactions t JOIN refunds r ON r.id = t.refund_id AND r.tenant_id = t.tenant_id
      WHERE t.tenant_id = ${TENANT} AND t.invoice_id IS NOT NULL
        AND t.kind IN ('refund_to_card', 'refund_to_wallet') AND t.idempotency_key LIKE 'refund:%'
        AND NOT EXISTS (SELECT 1 FROM fx_conversions c
                         WHERE c.tenant_id = t.tenant_id AND c.subject = 'refund'
                           AND c.subject_key = t.idempotency_key)
      ORDER BY t.at, t.id LIMIT ${BATCH}`,
  );
  const inv = (uuid: string) => toPublicId("invoice", uuid);
  return [
    ...invoices.map((r) => ({
      subject: "invoice" as const,
      subjectKey: inv(r.id),
      invoiceId: inv(r.id),
      currency: r.currency,
      amountMinor: Number(r.total),
      day: r.day,
    })),
    ...payments.map((r) => ({
      subject: "payment" as const,
      subjectKey: r.key,
      invoiceId: inv(r.invoice_id),
      currency: r.currency,
      amountMinor: Number(r.amount),
      day: r.day,
    })),
    ...refunds.map((r) => ({
      subject: "refund" as const,
      subjectKey: r.key,
      invoiceId: inv(r.invoice_id),
      currency: r.currency,
      amountMinor: Number(r.amount),
      day: r.day,
    })),
  ];
}

/** Invoices (of `ids`) with a payment still unconverted: their reporting due isn't complete yet. */
async function withOpenPayments(em: EntityManager, ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const rows = await em.execute<{ invoice_id: string }[]>(
    `SELECT DISTINCT t.invoice_id::text AS invoice_id
       FROM ledger_transactions t
      WHERE t.tenant_id = ${TENANT}
        AND t.invoice_id IN (${ids.map(() => "?::uuid").join(", ")})
        AND t.kind IN ('card_payment', 'wallet_payment', 'desk_payment')
        AND NOT EXISTS (SELECT 1 FROM fx_conversions c
                         WHERE c.tenant_id = t.tenant_id AND c.subject = 'payment'
                           AND c.subject_key = t.idempotency_key)`,
    ids.map((id) => fromPublicId("invoice", id)),
  );
  return new Set(rows.map((r) => toPublicId("invoice", r.invoice_id)));
}

export interface FxBackfillResult {
  converted: number;
  /** Still without a rate (no ECB day and no entered rate for the pair). */
  unconverted: number;
}

/**
 * One academy's backfill. `key` makes a run idempotent (the daily cron: the day; a newly
 * entered rate: that request's key). The reports push runs inside the transaction, so a failed
 * push rolls the conversions back and the next run retries both.
 */
export async function backfillFxFor(tenantId: string, key: string): Promise<FxBackfillResult> {
  return writeOp(
    systemActor(tenantId, "FX backfill"),
    { op: "fxBackfill", key: `fx-backfill:${key}`, request: { key } },
    async (tx) => {
      const todo = await missing(tx.em);
      if (!todo.length) return { converted: 0, unconverted: 0 };
      const to = reportingCurrencyOf(await loadSettings(tx.em));
      const foreign = todo.filter((m) => m.currency !== to);
      if (foreign.length)
        await ensureEcbHistory(
          tx.em,
          foreign.reduce((d, m) => (m.day < d ? m.day : d), foreign[0]!.day),
          tx.now,
        );
      const done: Missing[] = [];
      for (const m of todo)
        if (
          await freezeFx(tx, {
            subject: m.subject,
            subjectKey: m.subjectKey,
            invoiceId: m.invoiceId,
            currency: m.currency,
            amountMinor: m.amountMinor,
            to,
            on: m.day,
          })
        )
          done.push(m);
      if (!done.length) return { converted: 0, unconverted: todo.length };

      const touched = [
        ...new Set(done.filter((m) => m.subject !== "refund").map((m) => m.invoiceId)),
      ];
      const open = await withOpenPayments(tx.em, touched);
      const invoices: FxBackfillSync["invoices"] = [];
      for (const id of touched) {
        if (open.has(id)) continue;
        const row = await tx.em.findOne(InvoiceRow, { id: id as never });
        const fx = row && (await invoiceEventReporting(tx.em, row));
        if (fx)
          invoices.push({
            invoiceId: id,
            reporting: {
              currency: fx.currency,
              totalMinor: fx.totalMinor,
              amountDueMinor: fx.amountDueMinor,
            },
          });
      }
      const refunds: FxBackfillSync["refunds"] = [];
      for (const m of done.filter((d) => d.subject === "refund")) {
        const fx = await frozenFxOfRefund(tx.em, m.subjectKey);
        if (fx)
          refunds.push({
            refundId: m.subjectKey.slice("refund:".length),
            reporting: { currency: fx.currency, amountMinor: fx.amountMinor },
          });
      }
      if (invoices.length || refunds.length)
        await reports.syncFxBackfill({ tenantId, invoices, refunds });
      await tx.audit({
        action: "fx.backfilled",
        scopePath: await tenantRoot(tx),
        target: { type: "settings", id: "fx", label: "Exchange rates" },
        changes: [
          { field: "converted", after: done.length, class: "public" },
          { field: "reportingCurrency", after: to, class: "public" },
        ],
      });
      return { converted: done.length, unconverted: todo.length - done.length };
    },
  );
}

/** Per currency, how many movements still have no conversion into `to` (the rates screen). */
export async function unconvertedByCurrency(
  em: EntityManager,
  to: string,
): Promise<{ currency: string; count: number }[]> {
  const rows = await em.execute<{ currency: string; n: string }[]>(
    `SELECT currency, count(*)::text AS n FROM (
       SELECT i.currency FROM invoices i
        WHERE i.tenant_id = ${TENANT} AND i.total_minor > 0
          AND NOT EXISTS (SELECT 1 FROM fx_conversions c
                           WHERE c.tenant_id = i.tenant_id AND c.subject = 'invoice' AND c.invoice_id = i.id)
       UNION ALL
       SELECT t.currency FROM ledger_transactions t
        WHERE t.tenant_id = ${TENANT} AND t.invoice_id IS NOT NULL
          AND t.kind IN ('card_payment', 'wallet_payment', 'desk_payment',
                         'refund_to_card', 'refund_to_wallet')
          AND NOT EXISTS (SELECT 1 FROM fx_conversions c
                           WHERE c.tenant_id = t.tenant_id AND c.subject_key = t.idempotency_key
                             AND c.subject IN ('payment', 'refund'))
     ) m WHERE currency <> ? GROUP BY currency ORDER BY currency`,
    [to],
  );
  return rows.map((r) => ({ currency: r.currency, count: Number(r.n) }));
}
