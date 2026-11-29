import { convertMinor } from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { commerce } from "~encore/clients";

import { idem } from "../../../../../../lib/testing";
import { overrideEcbFetch } from "../services/fx";
import { getOrm } from "../../../database/orm";
import { makeWorld, type World } from "../../../__tests__/test-world";

/*
 * FX backfill (row 2.48, decision D-2): movements with no frozen conversion — rows from before
 * conversion existed, or a currency the ECB has no rate for (KWD) — are converted once at the rate
 * in effect on the day the money moved: the stored ECB history, else a rate the academy entered.
 * The ECB is a fixture; tests never reach the network.
 */

const XML = `<Cube><Cube time='2026-10-16'>
  <Cube currency='USD' rate='1.1000'/>
</Cube></Cube>`;

let W: World;
const today = () => new Date().toISOString().slice(0, 10);

interface Conv {
  subject: string;
  from_currency: string;
  to_currency: string;
  amount_minor: string;
  reporting_amount_minor: string;
  rate: string;
  source: string;
}

const conversions = async (number: string) =>
  withTenant(await getOrm(), W.owner, (em) =>
    em.execute<Conv[]>(
      `SELECT c.subject, c.from_currency, c.to_currency, c.amount_minor::text,
              c.reporting_amount_minor::text, c.rate::text, c.source
         FROM fx_conversions c JOIN invoices i ON i.id = c.invoice_id
        WHERE i.number = ? ORDER BY c.id`,
      [number],
    ),
  );

/** Make an invoice look like one written before conversion existed (erasure is the only delete path). */
const forgetConversions = async (number: string) =>
  withTenant(await getOrm(), W.owner, async (em) => {
    await em.execute(`SELECT set_config('app.erasing', 'on', true)`);
    await em.execute(
      `DELETE FROM fx_conversions WHERE invoice_id = (SELECT id FROM invoices WHERE number = ?)`,
      [number],
    );
  });

const reportIn = (reportingCurrency: string | null) =>
  commerce.updateCommerceSettings(
    { idempotencyKey: idem(), patch: { reportingCurrency } },
    { authData: W.owner },
  );

const oneOff = (amountMinor: number) =>
  commerce.issueOneOffInvoice(
    {
      idempotencyKey: idem(),
      athleteId: W.athleteId,
      description: "Kit",
      amountMinor,
      dueOn: new Date(Date.now() + 86_400_000).toISOString().slice(0, 10),
    },
    { authData: W.finance },
  );

const payCash = (id: string, amountMinor: number) =>
  commerce.recordInvoicePayment(
    { id, idempotencyKey: idem(), method: "cash", amountMinor, reference: "RCPT-BF" },
    { authData: W.finance },
  );

beforeAll(async () => {
  W = await makeWorld("fx-backfill");
  overrideEcbFetch(async () => XML);
  const plan = await commerce.upsertPlan(
    {
      idempotencyKey: idem(),
      name: "Backfill squad",
      cadence: "monthly",
      priceMinor: 45_000,
      currency: "AED",
      teamId: null,
      description: "Backfill squad",
      active: true,
    },
    { authData: W.owner },
  );
  await commerce.startMembership(
    {
      athleteId: W.athleteId,
      payerUserId: W.family.userID,
      scopeId: W.dubai.id,
      planId: plan.id,
      planName: "Backfill squad",
      priceMinor: 45_000,
      cadence: "monthly",
      startsOn: today(),
      sourceKey: `fx-bf-${idem()}`,
    },
    { authData: W.owner },
  );
});
afterAll(async () => {
  overrideEcbFetch(null);
  await reportIn(null);
});

describe("FX backfill (row 2.48)", () => {
  it("converts an old invoice and its payment at the ECB rate in effect that day, once", async () => {
    await reportIn("USD");
    const inv = await oneOff(20_000);
    await payCash(inv.id, 21_000);
    await forgetConversions(inv.number);
    expect(await conversions(inv.number)).toEqual([]);

    // Scoped to this academy: the daily sweep visits every academy in the shared suite database.
    const r = await commerce.runFxBackfill({ day: `bf-${idem()}`, tenantIds: [W.tenantId] });
    expect(r.converted).toBe(2);
    const rows = await conversions(inv.number);
    expect(rows.map((c) => c.subject)).toEqual(["invoice", "payment"]);
    for (const c of rows) {
      expect(c).toMatchObject({
        from_currency: "AED",
        to_currency: "USD",
        amount_minor: "21000",
        source: "ecb",
      });
      expect(c.reporting_amount_minor).toBe(
        String(convertMinor(21_000, "AED", "USD", Number(c.rate))),
      );
    }

    // A second run finds nothing new for this invoice: frozen rows are never recomputed.
    const again = await commerce.runFxBackfill({ day: `bf-${idem()}`, tenantIds: [W.tenantId] });
    expect(again.converted).toBe(0);
    expect(await conversions(inv.number)).toEqual(rows);
  });

  it("leaves a currency with no rate unconverted until the academy enters one (KWD)", async () => {
    await reportIn("KWD");
    const inv = await oneOff(10_000);
    expect(await conversions(inv.number)).toEqual([]);
    const before = await commerce.fxRates({ authData: W.finance });
    expect(before.reportingCurrency).toBe("KWD");
    expect(before.unconverted).toEqual(
      expect.arrayContaining([expect.objectContaining({ currency: "AED" })]),
    );

    const set = await commerce.setFxRate(
      { idempotencyKey: idem(), from: "aed", rate: 0.0837, rateDate: today() },
      { authData: W.finance },
    );
    expect(set.converted).toBe(1);
    expect(set.rates[0]).toMatchObject({ from: "AED", to: "KWD", rate: 0.0837, rateDate: today() });
    expect(await conversions(inv.number)).toEqual([
      expect.objectContaining({
        subject: "invoice",
        from_currency: "AED",
        to_currency: "KWD",
        amount_minor: "10500",
        reporting_amount_minor: String(convertMinor(10_500, "AED", "KWD", 0.0837)),
        source: "manual",
      }),
    ]);

    // From now on a new movement in that pair freezes at the entered rate straight away.
    const next = await oneOff(5_000);
    expect(await conversions(next.number)).toEqual([
      expect.objectContaining({ subject: "invoice", source: "manual", to_currency: "KWD" }),
    ]);
  });

  it("never edits an entered rate", async () => {
    await expect(
      withTenant(await getOrm(), W.owner, (em) =>
        em.execute(`UPDATE fx_manual_rates SET rate = 2`),
      ),
    ).rejects.toThrow(/append-only/);
  });

  it("validates an entered rate", async () => {
    await reportIn("KWD");
    const bad = [
      { from: "dirham", rate: 1, rateDate: today() },
      { from: "AED", rate: 0, rateDate: today() },
      // NaN cannot cross the wire (JSON), so a negative rate stands in for "not a positive number".
      { from: "AED", rate: -1, rateDate: today() },
      { from: "AED", rate: 1, rateDate: "2999-01-01" },
      { from: "KWD", rate: 1, rateDate: today() },
    ];
    for (const b of bad)
      await expect(
        commerce.setFxRate({ idempotencyKey: idem(), ...b }, { authData: W.finance }),
      ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("is finance staff only", async () => {
    await expect(commerce.fxRates({ authData: W.family })).rejects.toMatchObject({
      code: "permission_denied",
    });
    await expect(
      commerce.setFxRate(
        { idempotencyKey: idem(), from: "AED", rate: 0.08, rateDate: today() },
        { authData: W.family },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
  });
});
