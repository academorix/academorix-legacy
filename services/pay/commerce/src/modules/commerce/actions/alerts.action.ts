import { fromPublicId, toPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header } from "encore.dev/api";

import { coded, guard } from "#lib/errors";
import { gate } from "../functions/gate.function";
import { tenantRoot, userActor, writeOp } from "../services/op.service";
import { me, read, staff } from "../services/shared.service";

/*
 * Finance alerts (audit 1, B2 / L6): money facts staff must see, as rows instead of log lines.
 * Written inside the transaction that found them (so the alert and the money move together),
 * once per dedupe key. The row holds ids, integer minor units and one sentence: no card data and
 * no payer name. Staff with `finance.manage` list the open ones and resolve each with a note.
 */

export type FinanceAlertKind =
  | "unmatched_payment"
  | "overpayment_credited"
  | "reconciliation_drift"
  | "dispute_funds"
  | "refund_payout_due"
  | "issuing_blocked"
  /** Billing day 1: a cancelled part-paid PAYG invoice on a ZATCA issuer whose balance stays open. */
  | "payg_balance_open"
  /** Review M2: a walk-in visitor's cancelled PAYG session is refunded the way they paid (held). */
  | "walk_in_refund_due"
  /** F-09 (ACA-2212): a card payment in another currency than its invoice's, left unapplied. */
  | "currency_mismatch";

export interface FinanceAlertInput {
  kind: FinanceAlertKind;
  detail: string;
  dedupeKey: string;
  providerRef?: string | null;
  invoiceId?: string | null;
  payerUserId?: string | null;
  amountMinor?: number | null;
  currency?: string | null;
}

/** Write an alert (no-op when the key was already raised). Returns whether a row was created. */
export async function raiseFinanceAlert(em: EntityManager, a: FinanceAlertInput): Promise<boolean> {
  const rows = await em.execute<{ id: string }[]>(
    `INSERT INTO finance_alerts
       (id, tenant_id, kind, provider_ref, invoice_id, payer_user_id, amount_minor, currency, detail, dedupe_key, created_at)
     VALUES (gen_random_uuid(), NULLIF(current_setting('app.tenant_id', true), '')::uuid,
             ?, ?, ?, ?, ?, ?, ?, ?, now())
     ON CONFLICT (tenant_id, dedupe_key) DO NOTHING RETURNING id::text AS id`,
    [
      a.kind,
      a.providerRef ?? null,
      a.invoiceId ? fromPublicId("invoice", a.invoiceId) : null,
      a.payerUserId ? fromPublicId("user", a.payerUserId) : null,
      a.amountMinor ?? null,
      a.currency ?? null,
      a.detail.slice(0, 500),
      a.dedupeKey,
    ],
  );
  return rows.length > 0;
}

export interface FinanceAlertWire {
  id: string;
  kind: FinanceAlertKind;
  providerRef: string | null;
  invoiceId: string | null;
  payerUserId: string | null;
  amountMinor: number | null;
  currency: string | null;
  detail: string;
  createdAt: string;
  resolvedAt: string | null;
  resolution: string | null;
}

interface AlertRow {
  id: string;
  kind: FinanceAlertKind;
  provider_ref: string | null;
  invoice_id: string | null;
  payer_user_id: string | null;
  amount_minor: string | null;
  currency: string | null;
  detail: string;
  created_at: Date | string;
  resolved_at: Date | string | null;
  resolution: string | null;
}

const SELECT = `id::text AS id, kind, provider_ref, invoice_id::text AS invoice_id,
  payer_user_id::text AS payer_user_id, amount_minor::text AS amount_minor, currency, detail,
  created_at, resolved_at, resolution`;

const wire = (r: AlertRow): FinanceAlertWire => ({
  id: toPublicId("financeAlert", r.id),
  kind: r.kind,
  providerRef: r.provider_ref,
  invoiceId: r.invoice_id ? toPublicId("invoice", r.invoice_id) : null,
  payerUserId: r.payer_user_id ? toPublicId("user", r.payer_user_id) : null,
  amountMinor: r.amount_minor === null ? null : Number(r.amount_minor),
  currency: r.currency,
  detail: r.detail,
  createdAt: new Date(r.created_at).toISOString(),
  resolvedAt: r.resolved_at ? new Date(r.resolved_at).toISOString() : null,
  resolution: r.resolution,
});

/** `GET /commerce/admin/finance-alerts` — open alerts first, newest first (finance.manage). */
export const financeAlerts = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/commerce/admin/finance-alerts",
    tags: ["read-only-exempt"],
  },
  async (): Promise<{ alerts: FinanceAlertWire[] }> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("financeOps", a.tenantID);
      staff(a, "finance.manage");
      return read(a, async (em) => {
        const rows = await em.execute<AlertRow[]>(
          `SELECT ${SELECT} FROM finance_alerts
            WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
            ORDER BY (resolved_at IS NOT NULL), created_at DESC LIMIT 200`,
        );
        return { alerts: rows.map(wire) };
      });
    }),
);

/** `POST /commerce/admin/finance-alerts/:id/resolve` — a note is required; audited. */
export const resolveFinanceAlert = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/commerce/admin/finance-alerts/:id/resolve",
    tags: ["financial"],
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
    resolution: string;
  }): Promise<FinanceAlertWire> =>
    guard(async () => {
      const a = me();
      await gate.requireModule("financeOps", a.tenantID);
      staff(a, "finance.manage");
      const uuid = fromPublicId("financeAlert", req.id);
      const note = req.resolution.trim();
      if (note.length < 3 || note.length > 500)
        throw coded.invalidArgument(
          "commerce_say_in_few_words_how_this_was",
          "Say in a few words how this was resolved",
        );
      return writeOp(
        userActor(a),
        { op: "resolveFinanceAlert", key: req.idempotencyKey, request: req },
        async (tx) => {
          const rows = await tx.em.execute<AlertRow[]>(
            `UPDATE finance_alerts SET resolved_at = COALESCE(resolved_at, now()),
                    resolved_by = COALESCE(resolved_by, ?), resolution = COALESCE(resolution, ?)
              WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid AND id = ?
          RETURNING ${SELECT}`,
            [fromPublicId("user", a.userID), note, uuid],
          );
          if (!rows[0]) throw coded.notFound("commerce_alert_not_found", "alert not found");
          await tx.audit({
            action: "finance_alert.resolved",
            scopePath: await tenantRoot(tx),
            target: { type: "finance_alert", id: req.id },
            changes: [],
            reason: note,
          });
          return wire(rows[0]);
        },
      );
    }),
);
