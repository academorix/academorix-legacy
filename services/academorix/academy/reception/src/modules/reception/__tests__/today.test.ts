import { parseId } from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { reception as frontdesk } from "~encore/clients";

import {
  dayFromNow,
  laterToday,
  oneOff,
  opsWorld,
  type OpsWorld,
} from "../../../../../../operations/scheduling/src/__tests__/test-world";
import { InvoiceRefRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/* `GET /front-desk/today` — the desk dashboard's day: board totals + payments due. */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

let w: OpsWorld;
beforeAll(async () => {
  w = await opsWorld("deskday");
  await oneOff(w, 0, laterToday());
  // What the `invoice-changed` subscription keeps (encore test doesn't deliver Pub/Sub).
  const orm = await getOrm();
  await withTenant(orm, { tenantID: w.tenantId }, async (em) => {
    const row = (invoiceId: string, dueOn: string, amountDueMinor: number, open = true) =>
      em.create(InvoiceRefRow, {
        invoiceId,
        tenantId: parseId("tenant", w.tenantId),
        payerUserId: "usr_payer",
        amountDueMinor,
        currency: "AED",
        open,
        dueOn,
        updatedAt: new Date(),
      });
    row("inv_today", dayFromNow(0), 45000);
    row("inv_late_1", dayFromNow(-10), 30000);
    row("inv_late_2", dayFromNow(-40), 10000);
    row("inv_later", dayFromNow(5), 99900);
    row("inv_paid", dayFromNow(-3), 0, false);
    await em.flush();
  });
});

describe("front desk today", () => {
  it("totals the board and the open invoices due today / overdue", async () => {
    const t = await frontdesk.frontDeskToday({ authData: w.owner });
    expect(t.date).toBe(dayFromNow(0));
    expect(t.sessions).toBeGreaterThanOrEqual(1);
    expect(t.expected).toBeGreaterThanOrEqual(w.u10.athletes.length);
    expect(t.checkedIn).toBe(0);
    expect(t.paymentsDue).toEqual({
      currency: "AED",
      today: 1,
      todayMinor: 45000,
      overdue: 2,
      overdueMinor: 40000,
    });
  });

  it("the same board totals for the desk; families can't open it", async () => {
    const desk = await frontdesk.frontDeskToday({ authData: w.frontDesk });
    const board = await frontdesk.receptionBoard({}, { authData: w.frontDesk });
    expect(desk.sessions).toBe(board.sessions.length);
    expect(desk.expected).toBe(board.totals.expected);
    expect(desk.paymentsDue === null).toBe(!board.can.takePayment);
    expect(await code(frontdesk.frontDeskToday({ authData: w.guardian }))).toBe(
      "permission_denied",
    );
  });
});
