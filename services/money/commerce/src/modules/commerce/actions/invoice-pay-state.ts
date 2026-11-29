import { fromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../../../../../lib/authz";
import { guard } from "../../../../../../lib/errors";
import { InvoiceRow } from "../../../database/entities/entities";
import { invoicePayments } from "../services/ledger";
import { getOrm } from "../../../database/orm";

/*
 * Internal: the live pay state of invoices, by id — number, status, amount still due and the app route
 * that pays it. People shows a registration or enrolment offer's "Pay now" from this, so a family never
 * sees the amount or the paid state the invoice had when the offer was accepted. Ids and money only
 * (integer minor units); an id that is not an invoice of the caller's academy is left out.
 */

const MAX_INVOICES = 100;

export interface InvoicePayStateWire {
  invoiceId: string;
  number: string;
  status: string;
  /**
   * Invoice total less what has been settled (paid or credited), never below zero; 0 for a VOID invoice (nothing is
   * owed on it). It is a figure, not a promise to pay: a reader must check `status` (issued, overdue or part paid)
   * before it asks anyone for this amount (a draft carries its whole total).
   */
  amountDue: { amountMinor: number; currency: string };
  /** The app route that pays it. */
  payPath: string;
}

export const invoicePayStates = api(
  { expose: false, auth: true, method: "POST", path: "/internal/commerce/invoice-pay-states" },
  async (req: { invoiceIds: string[] }): Promise<{ invoices: InvoicePayStateWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const ids = [...new Set(req.invoiceIds)].slice(0, MAX_INVOICES);
      for (const id of ids) fromPublicId("invoice", id);
      if (!ids.length) return { invoices: [] };
      return withTenant(await getOrm(), a, async (em) => {
        const rows = await em.find(
          InvoiceRow,
          { id: { $in: ids as never[] } },
          { filters: { scope: false } },
        );
        const invoices: InvoicePayStateWire[] = [];
        for (const inv of rows) {
          const settled = (await invoicePayments(em, inv.id)).settled;
          invoices.push({
            invoiceId: inv.id,
            number: inv.number,
            status: inv.status,
            amountDue: {
              amountMinor: inv.status === "void" ? 0 : Math.max(0, inv.totalMinor - settled),
              currency: inv.currency,
            },
            payPath: `/pay/${inv.id}`,
          });
        }
        return { invoices };
      });
    }),
);
