import { newPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { reports } from "~encore/clients";

import { authAs } from "../../../../../../lib/testing";
import {
  RptCollectionRow,
  RptEnrollmentRow,
  RptInvoiceRow,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";

/*
 * The organization roll-up figures (BL 2.12): counts and integer minor units for the CALLER's
 * academy only, from reports' own read models; money in the asked currency only.
 */

describe("academyRollupFigures", () => {
  const A = newPublicId("tenant");
  const B = newPublicId("tenant");
  const payer = newPublicId("user");
  const day = (offset: number) =>
    new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

  beforeAll(async () => {
    const orm = await getOrm();
    const now = new Date();
    await withTenant(orm, { tenantID: A }, async (em) => {
      const athlete = newPublicId("athlete");
      const team = newPublicId("team");
      // Two open enrolments of one athlete count once; an ended one doesn't count.
      for (const endedOn of [null, null, day(-3)])
        em.create(RptEnrollmentRow, {
          id: newPublicId("enrollment") as never,
          tenantId: A as never,
          athleteId: (endedOn ? newPublicId("athlete") : athlete) as never,
          teamId: team as never,
          startedOn: day(-60),
          endedOn,
          endReason: null,
          updatedAt: now,
        });
      const invoice = (status: string, dueOn: string, due: number, currency = "AED") =>
        em.create(RptInvoiceRow, {
          invoiceId: newPublicId("invoice") as never,
          tenantId: A as never,
          number: "INV",
          payerUserId: payer as never,
          athleteId: null,
          currency,
          totalMinor: due,
          amountDueMinor: due,
          issuedAt: now,
          dueOn,
          status,
          updatedAt: now,
        });
      invoice("issued", day(-10), 30_000); // overdue
      invoice("partially_paid", day(-1), 5_000); // overdue
      invoice("issued", day(5), 99_000); // not yet due
      invoice("paid", day(-10), 0); // settled
      invoice("issued", day(-10), 7_000, "BHD"); // other currency: never mixed
      for (const [at, amount] of [
        [now, 12_000],
        [new Date(Date.now() - 40 * 86_400_000), 50_000], // older than 30 days
      ] as const)
        em.create(RptCollectionRow, {
          dedupeKey: `${A}:${newPublicId("event")}`,
          tenantId: A as never,
          invoiceId: newPublicId("invoice") as never,
          amountMinor: amount,
          currency: "AED",
          at,
        });
      await em.flush();
    });
  });

  it("counts active athletes, overdue invoices and 30-day collections in one currency", async () => {
    const r = await reports.academyRollupFigures(
      { currency: "AED" },
      { authData: authAs({ tenantID: A }) },
    );
    expect(r).toEqual({
      activeAthletes: 1,
      overdueInvoices: 2,
      overdueMinor: 35_000,
      collected30dMinor: 12_000,
    });
  });

  it("answers for the bound academy only", async () => {
    const r = await reports.academyRollupFigures(
      { currency: "AED" },
      { authData: authAs({ tenantID: B }) },
    );
    expect(r).toEqual({
      activeAthletes: 0,
      overdueInvoices: 0,
      overdueMinor: 0,
      collected30dMinor: 0,
    });
  });

  it("refuses a malformed currency", async () => {
    await expect(
      reports.academyRollupFigures({ currency: "aed" }, { authData: authAs({ tenantID: A }) }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });
});
