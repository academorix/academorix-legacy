import { lateStanding, toIsoDate, type LateInvoiceInput } from "@academorix/domain";
import { fromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "#lib/authz";
import { guard, coded } from "#lib/errors";
import { PAYABLE } from "../../billing/functions/billing.function";
import { InvoiceRow } from "../../../database/entities/entities";
import { invoicePayments } from "../services/ledger.service";
import { getOrm } from "../../../database/orm";

/*
 * Internal: what each athlete's family still owes — the sum over payable invoices of
 * total − payments posted to the ledger (never a stored balance). People's household read
 * (`GET /people/households`) composes it; that endpoint has already decided which athletes
 * the caller may see, so this answers only for the ids it is given, inside the caller's tenant.
 * ACA-2678: each answer also says how late the family is (`late`: the oldest payable invoice past
 * its due day that still has something owed, in whole days, and the late total), which the athletes
 * list shows as its "N days late" chip; `late` is null when nothing is past due.
 */

const MAX_ATHLETES = 500;

/** How late an athlete's payable invoices are (`lateStanding`); integer minor units. */
export interface AthleteLateWire {
  /** The due day (YYYY-MM-DD) of the oldest invoice that is past due and still owed. */
  oldestDueOn: string;
  /** Whole calendar days from `oldestDueOn` to today; at least 1. */
  daysLate: number;
  /** Still owed across the late invoices, integer minor units. */
  overdueMinor: number;
}

export interface AthleteBalanceWire {
  athleteId: string;
  amountMinor: number;
  currency: string;
  /** Null when no payable invoice is past due. */
  late: AthleteLateWire | null;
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
        const day = toIsoDate(new Date());
        const owed = new Map<string, AthleteBalanceWire>();
        const dues = new Map<string, LateInvoiceInput[]>();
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
            late: null,
          });
          const list = dues.get(inv.athleteId) ?? [];
          list.push({ dueOn: inv.dueOn as string, dueMinor: due });
          dues.set(inv.athleteId, list);
        }
        for (const [athleteId, list] of dues) {
          const late = lateStanding(list, day);
          const row = owed.get(athleteId);
          if (late && row) row.late = late;
        }
        return { balances: [...owed.values()] };
      });
    }),
);
