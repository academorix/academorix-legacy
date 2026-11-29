import { fromPublicId } from "@academorix/db";
import { api } from "encore.dev/api";

import { guard } from "../../../../../../lib/errors";
import { authAs } from "../../../../../../lib/synthetic-auth";
import { InvoiceRow, PaymentIntentRow, RefundRow } from "../../../database/entities/entities";
import { read, type Caller } from "../services/shared";

/*
 * The account data export's part from commerce (spec 057 V.30): for one academy, the invoices
 * the member is the payer of, the payments posted against them, their card payment attempts
 * and the refunds paid back to them. Called by identity's export job only, for the member's own
 * request; the tenant and user come from the job (never a client) and every row is filtered on
 * `payer_user_id` = that user. Money is integer minor units. No card number, provider secret or
 * client secret is exported — brand / last 4 never leave this service here.
 */

export interface AccountCommerceExportWire {
  invoices: {
    number: string;
    status: string;
    currency: string;
    issuedOn: string;
    dueOn: string;
    paidOn: string | null;
    lines: {
      description: string;
      quantity: number;
      unitMinor: number;
      discountMinor: number;
      netMinor: number;
      taxMinor: number;
    }[];
    subtotalMinor: number;
    discountMinor: number;
    taxMinor: number;
    totalMinor: number;
    voidedAt: string | null;
    notes: string | null;
  }[];
  payments: {
    invoiceNumber: string | null;
    kind: "card_payment" | "wallet_payment" | "desk_payment";
    at: string;
    currency: string;
    amountMinor: number;
  }[];
  paymentAttempts: {
    invoiceNumber: string | null;
    amountMinor: number;
    currency: string;
    status: string;
    createdAt: string;
  }[];
  refunds: {
    invoiceNumber: string | null;
    amountMinor: number;
    currency: string;
    destination: string;
    reason: string;
    status: string;
    requestedAt: string;
    processedAt: string | null;
  }[];
}

const iso = (d: Date | null | undefined) => (d ? new Date(d).toISOString() : null);
const day = (d: Date | string | null | undefined) =>
  d ? (typeof d === "string" ? d : new Date(d).toISOString()).slice(0, 10) : null;

export const accountExportInternal = api(
  { expose: false, method: "POST", path: "/internal/commerce/account-export" },
  async (req: {
    tenantId: string;
    userId: string;
    /** identity's export id (kept for symmetry with the other services' parts). */
    exportId: string;
  }): Promise<AccountCommerceExportWire> =>
    guard(async () => {
      fromPublicId("tenant", req.tenantId);
      fromPublicId("user", req.userId);
      const a: Caller = {
        ...authAs({ tenantID: req.tenantId, userID: req.userId, name: "Account data export" }),
        tenantID: req.tenantId,
      };
      return read(a, async (em) => {
        const invoices = await em.find(
          InvoiceRow,
          { payerUserId: req.userId as never },
          { orderBy: { issuedOn: "asc", createdAt: "asc" } },
        );
        const numberOf = new Map(invoices.map((i) => [i.id as string, i.number]));
        const intents = await em.find(
          PaymentIntentRow,
          { payerUserId: req.userId as never },
          { orderBy: { createdAt: "asc" } },
        );
        const refunds = await em.find(
          RefundRow,
          { payerUserId: req.userId as never },
          { orderBy: { requestedAt: "asc" } },
        );
        const payments = invoices.length
          ? await em.execute<
              {
                invoice_id: string;
                kind: "card_payment" | "wallet_payment" | "desk_payment";
                at: Date;
                currency: string;
                amount: string;
              }[]
            >(
              `SELECT t.invoice_id::text AS invoice_id, t.kind, t.at, t.currency,
                      COALESCE(SUM(-e.amount_minor), 0)::text AS amount
                 FROM ledger_transactions t JOIN ledger_entries e ON e.txn_id = t.id
                WHERE t.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
                  AND t.invoice_id = ANY(?::uuid[])
                  AND e.account LIKE 'receivable:%'
                  AND t.kind IN ('card_payment', 'wallet_payment', 'desk_payment')
                GROUP BY t.id, t.invoice_id, t.kind, t.at, t.currency
                ORDER BY t.at ASC`,
              [`{${invoices.map((i) => fromPublicId("invoice", i.id as string)).join(",")}}`],
            )
          : [];
        const uuidToNumber = new Map(
          invoices.map((i) => [fromPublicId("invoice", i.id as string), i.number]),
        );
        return {
          invoices: invoices.map((i) => ({
            number: i.number,
            status: i.status,
            currency: i.currency,
            issuedOn: day(i.issuedOn) ?? "",
            dueOn: day(i.dueOn) ?? "",
            paidOn: day(i.paidOn),
            lines: i.lines.map((l) => ({
              description: l.description,
              quantity: l.quantity,
              unitMinor: l.unitMinor,
              discountMinor: l.discountMinor,
              netMinor: l.netMinor,
              taxMinor: l.taxMinor,
            })),
            subtotalMinor: Number(i.subtotalMinor),
            discountMinor: Number(i.discountMinor),
            taxMinor: Number(i.taxMinor),
            totalMinor: Number(i.totalMinor),
            voidedAt: iso(i.voidedAt),
            notes: i.notes ?? null,
          })),
          payments: payments.map((p) => ({
            invoiceNumber: uuidToNumber.get(p.invoice_id) ?? null,
            kind: p.kind,
            at: new Date(p.at).toISOString(),
            currency: p.currency,
            amountMinor: Number(p.amount),
          })),
          paymentAttempts: intents.map((x) => ({
            invoiceNumber: numberOf.get(x.invoiceId as string) ?? null,
            amountMinor: Number(x.amountMinor),
            currency: x.currency,
            status: x.status,
            createdAt: new Date(x.createdAt).toISOString(),
          })),
          refunds: refunds.map((r) => ({
            invoiceNumber: r.invoiceId ? (numberOf.get(r.invoiceId as string) ?? null) : null,
            amountMinor: Number(r.amountMinor),
            currency: r.currency,
            destination: r.destination,
            reason: r.reason,
            status: r.status,
            requestedAt: new Date(r.requestedAt).toISOString(),
            processedAt: iso(r.processedAt),
          })),
        };
      });
    }),
);
