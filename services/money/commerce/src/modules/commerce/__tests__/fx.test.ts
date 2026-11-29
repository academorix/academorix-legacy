import { convertMinor, ecbCrossRate, parseEcbDaily } from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { commerce } from "~encore/clients";

import { idem } from "../../../../../../lib/testing";
import { overrideEcbFetch } from "../services/fx";
import { getOrm } from "../../../database/orm";
import { makeWorld, type World } from "../../../__tests__/test-world";

/*
 * FX decision D-2 (rows 2.48 / 2.73): an invoice and each cash / transfer payment freeze one
 * conversion into the academy's reporting currency at the ECB rate; the same currency is an
 * identity row. The ECB is a fixture here — tests never reach the network.
 */

const XML = `<Cube><Cube time='2026-10-16'>
  <Cube currency='USD' rate='1.1000'/>
</Cube></Cube>`;
const AED_USD = ecbCrossRate(parseEcbDaily(XML)!.perEur, "AED", "USD")!;

let W: World;

interface Conv {
  subject: string;
  from_currency: string;
  to_currency: string;
  amount_minor: string;
  reporting_amount_minor: string;
  source: string;
  rate_date: string;
}

const conversions = async (invoiceId: string) =>
  withTenant(await getOrm(), W.owner, (em) =>
    em.execute<Conv[]>(
      `SELECT c.subject, c.from_currency, c.to_currency, c.amount_minor::text, c.reporting_amount_minor::text,
              c.source, c.rate_date::text AS rate_date
         FROM fx_conversions c JOIN invoices i ON i.id = c.invoice_id
        WHERE i.number = ? ORDER BY c.id`,
      [invoiceId],
    ),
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

beforeAll(async () => {
  W = await makeWorld("fx");
  overrideEcbFetch(async () => XML);
  // A one-off invoice is placed where the athlete's membership is: give the athlete one.
  const plan = await commerce.upsertPlan(
    {
      idempotencyKey: idem(),
      name: "FX squad",
      cadence: "monthly",
      priceMinor: 45_000,
      currency: "AED",
      teamId: null,
      description: "FX squad",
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
      planName: "FX squad",
      priceMinor: 45_000,
      cadence: "monthly",
      startsOn: new Date().toISOString().slice(0, 10),
      sourceKey: `fx-${idem()}`,
    },
    { authData: W.owner },
  );
});
afterAll(() => overrideEcbFetch(null));

describe("FX (decision D-2)", () => {
  it("records an identity conversion while reporting in the invoicing currency", async () => {
    const inv = await oneOff(10_000);
    expect(await conversions(inv.number)).toEqual([
      expect.objectContaining({
        subject: "invoice",
        from_currency: "AED",
        to_currency: "AED",
        amount_minor: "10500",
        reporting_amount_minor: "10500",
        source: "identity",
      }),
    ]);
  });

  it("refuses a reporting currency that is not an ISO 4217 code", async () => {
    await expect(
      commerce.updateCommerceSettings(
        { idempotencyKey: idem(), patch: { reportingCurrency: "usd" } },
        { authData: W.owner },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("freezes the invoice and a cash payment at the ECB rate into the reporting currency", async () => {
    const s = await commerce.updateCommerceSettings(
      { idempotencyKey: idem(), patch: { reportingCurrency: "USD" } },
      { authData: W.owner },
    );
    expect(s.reportingCurrency).toBe("USD");
    const inv = await oneOff(20_000);
    await commerce.recordInvoicePayment(
      {
        id: inv.id,
        idempotencyKey: idem(),
        method: "cash",
        amountMinor: 21_000,
        reference: "RCPT-FX",
      },
      { authData: W.finance },
    );
    const rows = await conversions(inv.number);
    expect(rows.map((r) => r.subject)).toEqual(["invoice", "payment"]);
    for (const r of rows)
      expect(r).toMatchObject({
        from_currency: "AED",
        to_currency: "USD",
        amount_minor: "21000",
        reporting_amount_minor: String(convertMinor(21_000, "AED", "USD", AED_USD)),
        source: "ecb",
        rate_date: "2026-10-16",
      });
    await commerce.updateCommerceSettings(
      { idempotencyKey: idem(), patch: { reportingCurrency: null } },
      { authData: W.owner },
    );
  });

  it("never edits a frozen conversion", async () => {
    await expect(
      withTenant(await getOrm(), W.owner, (em) => em.execute(`UPDATE fx_conversions SET rate = 2`)),
    ).rejects.toThrow(/append-only/);
  });

  it("freezes a processed refund at the rate of the day the money moved (row 2.48)", async () => {
    const s = await commerce.updateCommerceSettings(
      { idempotencyKey: idem(), patch: { reportingCurrency: "USD" } },
      { authData: W.owner },
    );
    expect(s.reportingCurrency).toBe("USD");
    // A paid order (its invoice + desk payment freeze at the ECB rate), then a wallet refund.
    const product = await commerce.upsertProduct(
      {
        idempotencyKey: idem(),
        kind: "kit",
        name: "FX kit",
        description: "FX kit",
        priceMinor: 10_000,
        currency: "AED",
        returnWindowDays: 30,
        variants: [],
        sessions: null,
        active: true,
      },
      { authData: W.owner },
    );
    const order = await commerce.createOrderEndpoint(
      {
        idempotencyKey: idem(),
        payerUserId: W.family.userID,
        scopeId: W.dubai.id,
        lines: [{ productId: product.id, quantity: 1 }],
        submit: true,
      },
      { authData: W.owner },
    );
    await commerce.recordDeskPayment(
      { idempotencyKey: idem(), id: order.id, method: "cash", reference: "RCPT-FX-REFUND" },
      { authData: W.frontDesk },
    );
    const refund = await commerce.issueRefund(
      {
        idempotencyKey: idem(),
        orderId: order.id,
        amountMinor: 4_200,
        destination: "wallet",
        reason: "goodwill",
        note: "FX refund",
      },
      { authData: W.finance },
    );
    expect(refund.status).toBe("processed");
    const rows = await withTenant(await getOrm(), W.owner, (em) =>
      em.execute<Conv[]>(
        `SELECT c.subject, c.from_currency, c.to_currency, c.amount_minor::text,
                c.reporting_amount_minor::text, c.source, c.rate_date::text AS rate_date
           FROM fx_conversions c JOIN invoices i ON i.id = c.invoice_id
          WHERE c.subject = 'refund' AND c.subject_key = ?`,
        [`refund:${refund.id}`],
      ),
    );
    expect(rows).toEqual([
      expect.objectContaining({
        subject: "refund",
        from_currency: "AED",
        to_currency: "USD",
        amount_minor: "4200",
        reporting_amount_minor: String(convertMinor(4_200, "AED", "USD", AED_USD)),
        source: "ecb",
        rate_date: "2026-10-16",
      }),
    ]);
    await commerce.updateCommerceSettings(
      { idempotencyKey: idem(), patch: { reportingCurrency: null } },
      { authData: W.owner },
    );
  });
});
