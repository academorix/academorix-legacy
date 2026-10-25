import { fromPublicId } from "@academorix/db";
import { api } from "encore.dev/api";

import { auditMessage } from "../../lib/audit";
import { guard } from "../../lib/errors";
import { authAs } from "../../lib/synthetic-auth";
import { auditRecorded } from "../../platform/audit/events";
import { invoiceWire } from "./billing";
import { InvoiceRow, PaymentMethodRow, RefundRow } from "./entities";
import { loadSettings } from "./settings";
import { read, today } from "./shared";
import { walletView } from "./wallet";
import type { InvoiceWire, WalletViewWire } from "./wire";

/*
 * The account data export's part from commerce (spec 057 V.30): for one academy, what the member
 * owes and paid AS PAYER — invoices (with each payment posted against them), refunds, their
 * wallet (balance, credit lots, movements) and saved cards with the autopay consent. Money stays
 * in integer minor units with its currency. Card numbers are never stored, so only brand / last 4
 * / expiry appear; the provider's card reference is left out. Called by identity's export job
 * only; tenant and user come from that job. Audited once per academy as `record.exported`.
 */

/** Bound per academy (the 512 MiB instance): the newest invoices first. */
export const EXPORT_INVOICE_LIMIT = 1_000;

export interface AccountPaymentsExportWire {
  invoices: (InvoiceWire & {
    payments: { id: string; kind: string; at: string; amountMinor: number; currency: string }[];
  })[];
  refunds: {
    id: string;
    invoiceId: string | null;
    orderId: string | null;
    amountMinor: number;
    currency: string;
    destination: string;
    reason: string;
    status: string;
    requestedAt: string;
    processedAt: string | null;
  }[];
  wallet: (WalletViewWire & { currency: string }) | null;
  paymentMethods: {
    brand: string;
    last4: string | null;
    expMonth: number | null;
    expYear: number | null;
    isDefault: boolean;
    /** The member's standing consent to charge this card automatically. */
    autopay: boolean;
    addedAt: string;
    removedAt: string | null;
  }[];
  truncated: boolean;
}

export const accountExportInternal = api(
  { expose: false, method: "POST", path: "/internal/commerce/account-export" },
  async (req: {
    tenantId: string;
    userId: string;
    exportId: string;
  }): Promise<AccountPaymentsExportWire> =>
    guard(async () => {
      fromPublicId("tenant", req.tenantId);
      fromPublicId("user", req.userId);
      const a = {
        ...authAs({ tenantID: req.tenantId, userID: req.userId, name: "Account data export" }),
        tenantID: req.tenantId,
      };
      const out = await read(a, async (em) => {
        const rows = await em.find(
          InvoiceRow,
          { payerUserId: req.userId as never },
          { orderBy: { issuedOn: "desc", createdAt: "desc" }, limit: EXPORT_INVOICE_LIMIT + 1 },
        );
        const kept = rows.slice(0, EXPORT_INVOICE_LIMIT);
        const payments = kept.length
          ? await em.execute<
              { id: string; invoice_id: string; kind: string; at: Date; s: string }[]
            >(
              `SELECT t.id::text AS id, t.invoice_id::text AS invoice_id, t.kind, t.at,
                      SUM(-e.amount_minor)::text AS s
                 FROM ledger_transactions t JOIN ledger_entries e ON e.txn_id = t.id
                WHERE t.tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
                  AND t.invoice_id = ANY(?::uuid[]) AND e.account LIKE 'receivable:%'
                  AND t.kind IN ('card_payment', 'wallet_payment', 'desk_payment')
                GROUP BY t.id ORDER BY t.at`,
              [`{${kept.map((i) => fromPublicId("invoice", i.id)).join(",")}}`],
            )
          : [];
        const invoices = [];
        for (const inv of kept) {
          const uuid = fromPublicId("invoice", inv.id);
          invoices.push({
            ...(await invoiceWire(em, inv)),
            payments: payments
              .filter((p) => p.invoice_id === uuid)
              .map((p) => ({
                id: p.id,
                kind: p.kind,
                at: new Date(p.at).toISOString(),
                amountMinor: Number(p.s),
                currency: inv.currency,
              })),
          });
        }
        const refunds = await em.find(
          RefundRow,
          { payerUserId: req.userId as never },
          { orderBy: { requestedAt: "desc" }, limit: EXPORT_INVOICE_LIMIT },
        );
        const methods = await em.find(
          PaymentMethodRow,
          { userId: req.userId as never },
          { orderBy: { addedAt: "asc" } },
        );
        const s = await loadSettings(em);
        const wallet = await walletView(em, req.userId, s.currency, today());
        return {
          invoices,
          refunds: refunds.map((r) => ({
            id: r.id as string,
            invoiceId: (r.invoiceId as string | null) ?? null,
            orderId: (r.orderId as string | null) ?? null,
            amountMinor: r.amountMinor,
            currency: r.currency,
            destination: r.destination,
            reason: r.reason,
            status: r.status,
            requestedAt: r.requestedAt.toISOString(),
            processedAt: r.processedAt?.toISOString() ?? null,
          })),
          wallet:
            wallet.history.length || wallet.grants.length
              ? { currency: s.currency, ...wallet }
              : null,
          paymentMethods: methods.map((m) => ({
            brand: m.brand,
            last4: m.last4 ?? null,
            expMonth: m.expMonth ?? null,
            expYear: m.expYear ?? null,
            isDefault: m.isDefault,
            autopay: m.autopay,
            addedAt: m.addedAt.toISOString(),
            removedAt: m.removedAt?.toISOString() ?? null,
          })),
          truncated: rows.length > EXPORT_INVOICE_LIMIT,
          scopePath: kept[0]?.scopePath ?? "",
        };
      });
      const { scopePath, ...doc } = out;
      if (doc.invoices.length || doc.refunds.length || doc.wallet || doc.paymentMethods.length)
        await auditRecorded.publish(
          auditMessage(a, req.tenantId, {
            action: "record.exported",
            scopePath: scopePath.split(".")[0] ?? "",
            target: { type: "payer", id: req.userId, label: "Own payments" },
            reason: "Account data export requested by the member",
            idempotencyKey: `account-export:${req.exportId}:commerce`,
            dedupeKey: `account-export:${req.exportId}:commerce`,
          }),
        );
      return doc;
    }),
);
