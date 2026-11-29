import { api } from "encore.dev/api";

import { guard } from "../../../../../../lib/errors";
import { InvoiceRow } from "../../../database/entities/entities";
import { holds, me, read } from "../services/shared";

/*
 * Room admission for presence (spec 047, row 2.65): may the caller read this invoice? Staff
 * holding `finance.manage` at the invoice's scope (the Finance › Invoices check), or its payer.
 * Called by presence as the Member; anything else is `readable: false`.
 */
export const invoiceRecordAccess = api(
  { expose: false, auth: true, method: "POST", path: "/internal/commerce/record-access" },
  async (req: { id: string }): Promise<{ readable: boolean }> =>
    guard(async () => {
      const a = me();
      return read(a, async (em) => {
        const inv = await em
          .findOne(InvoiceRow, { id: req.id as never }, { filters: { scope: false } })
          .catch(() => null);
        if (!inv) return { readable: false };
        return {
          readable: inv.payerUserId === a.userID || holds(a, "finance.manage", inv.scopePath),
        };
      });
    }),
);
