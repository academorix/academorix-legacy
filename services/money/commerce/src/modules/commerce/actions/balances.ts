import { fromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../../../../../lib/authz";
import { guard, coded } from "../../../../../../lib/errors";
import { PAYABLE } from "../../billing/functions/billing";
import { InvoiceRow } from "../../../database/entities/entities";
import { invoicePayments } from "../services/ledger";
import { getOrm } from "../../../database/orm";

/*
 * Internal: what each athlete's family still owes — the sum over payable invoices of
 * total − payments posted to the ledger (never a stored balance). People's household read
 * (`GET /people/households`) composes it; that endpoint has already decided which athletes
 * the caller may see, so this answers only for the ids it is given, inside the caller's tenant.
 */

const MAX_ATHLETES = 500;

export interface AthleteBalanceWire {
  athleteId: string;
  amountMinor: number;
  currency: string;
}

export const athleteBalances = api(
  { expose: false, auth: true, method: "POST", path: "/internal/commerce/athlete-balances" },
  async (req: { athleteIds: string[] }): Promise<{ balances: AthleteBalanceWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      if (req.athleteIds.length > MAX_ATHLETES)
        throw coded.invalidArgument(
          "commerce_most_2",
          `at most ${MAX_ATHLETES} athletes at a time`,
        );
      for (const id of req.athleteIds) fromPublicId("athlete", id);
      if (!req.athleteIds.length) return { balances: [] };
      return withTenant(await getOrm(), a, async (em) => {
        const invoices = await em.find(InvoiceRow, {
          athleteId: { $in: req.athleteIds as never[] },
          status: { $in: [...PAYABLE] },
        });
        const owed = new Map<string, AthleteBalanceWire>();
        for (const inv of invoices) {
          if (!inv.athleteId) continue;
          const paid = await invoicePayments(em, inv.id);
          const due = Math.max(0, inv.totalMinor - paid.settled);
          if (!due) continue;
          const prev = owed.get(inv.athleteId);
          owed.set(inv.athleteId, {
            athleteId: inv.athleteId,
            amountMinor: (prev?.amountMinor ?? 0) + due,
            currency: inv.currency,
          });
        }
        return { balances: [...owed.values()] };
      });
    }),
);
