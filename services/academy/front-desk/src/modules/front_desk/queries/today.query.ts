// Academorix file contract:
// Purpose: today query, part of the front_desk module.
// Boundary: what today.query declares and nothing the rest of the front_desk module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../../../../../lib/authz";
import { guard } from "../../../../../../lib/errors";
import { InvoiceRefRow } from "../../../../entities";
import { getOrm } from "../../../../orm";
import { buildBoard } from "../../../../reception";
import type { FrontDeskTodayWire } from "../../../../wire";

/*
 * The front desk's day (`frontDeskToday` in @academorix/api `AnalyticsApi`): today's board
 * totals and the open invoices due today / already overdue — one call for the desk dashboard.
 * Same access as the board (desk roles, head coaches); the payment figures only for callers
 * who can take payments (`orders.manage`). Amounts come from the desk's own invoice read model
 * (`desk_invoices`, fed by commerce's `invoice-changed`), never from commerce's database.
 */

export const frontDeskToday = api(
  { expose: true, auth: true, method: "GET", path: "/front-desk/today" },
  async (): Promise<FrontDeskTodayWire> =>
    guard(async () => {
      const a = tenantCaller();
      const board = await buildBoard(a, undefined);
      let paymentsDue: FrontDeskTodayWire["paymentsDue"] = null;
      if (board.can.takePayment) {
        const orm = await getOrm();
        const rows = await withTenant(orm, a, (em) => em.find(InvoiceRefRow, { open: true }));
        // One reporting currency: the academy's dominant invoice currency.
        const byCur = new Map<string, number>();
        for (const r of rows) byCur.set(r.currency, (byCur.get(r.currency) ?? 0) + 1);
        const currency = [...byCur].sort((x, y) => y[1] - x[1])[0]?.[0] ?? "AED";
        const mine = rows.filter((r) => r.currency === currency && r.amountDueMinor > 0 && r.dueOn);
        const dueToday = mine.filter((r) => r.dueOn === board.date);
        const late = mine.filter((r) => r.dueOn! < board.date);
        const sum = (xs: typeof mine) => xs.reduce((n, r) => n + r.amountDueMinor, 0);
        paymentsDue = {
          currency,
          today: dueToday.length,
          todayMinor: sum(dueToday),
          overdue: late.length,
          overdueMinor: sum(late),
        };
      }
      return {
        date: board.date,
        sessions: board.sessions.length,
        expected: board.totals.expected,
        checkedIn: board.totals.here + board.totals.pickedUp,
        pickedUp: board.totals.pickedUp,
        visitorsOnSite: board.visitorsOnSite,
        paymentsDue,
      };
    }),
);
