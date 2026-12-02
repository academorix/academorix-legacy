import { GRANDFATHERED_UNTIL, PRICE_BOOK_VERSIONS } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import type { ProviderInvoice } from "../../billing/services/billing-provider.service";
import {
  cardOf,
  invoiceLines,
  OPS_INVOICE_LIMIT,
  priceCardOf,
} from "../actions/ops-billing-card-rule";

/*
 * ACA-2634: the ops academy page's subscription card and invoices, as pure rules (no database, no
 * Stripe). Prices come from the code's price books: Business is AED 799 on versions 1 to 3 and
 * AED 1,099 from version 4 (2026-11-15).
 */

const at = new Date("2026-11-30T09:00:00.000Z");
const versions = PRICE_BOOK_VERSIONS;

describe("priceCardOf", () => {
  it("prices a month on the pinned version and says the list price when it is held below it", () => {
    const card = priceCardOf({
      plan: "business",
      interval: "month",
      quote: { book: "high", version: 3, currency: "AED" },
      versions,
      at,
    });
    expect(card).toEqual({
      amountMinor: 79_900,
      currency: "AED",
      interval: "month",
      heldListMinor: 109_900,
      heldUntil: GRANDFATHERED_UNTIL,
    });
  });

  it("is not held on the version in force", () => {
    const card = priceCardOf({
      plan: "business",
      interval: "month",
      quote: { book: "high", version: 4, currency: "AED" },
      versions,
      at,
    });
    expect(card?.amountMinor).toBe(109_900);
    expect(card?.heldListMinor).toBeNull();
    expect(card?.heldUntil).toBeNull();
  });

  it("is not held when an older version has the same price (Starter did not change)", () => {
    const card = priceCardOf({
      plan: "starter",
      interval: "month",
      quote: { book: "high", version: 2, currency: "AED" },
      versions,
      at,
    });
    expect(card?.amountMinor).toBe(24_900);
    expect(card?.heldListMinor).toBeNull();
  });

  it("prices a year as one period", () => {
    const card = priceCardOf({
      plan: "pro",
      interval: "year",
      quote: { book: "high", version: 4, currency: "AED" },
      versions,
      at,
    });
    expect(card?.interval).toBe("year");
    // Ten months for twelve, the per-month price rounded down to a whole dirham.
    expect(card?.amountMinor).toBe(Math.floor((44_900 * 10) / 12 / 100) * 100 * 12);
  });

  it("answers null without a known plan, an interval or a price", () => {
    const quote = { book: "high" as const, version: 4, currency: "AED" };
    expect(priceCardOf({ plan: null, interval: "month", quote, versions, at })).toBeNull();
    expect(priceCardOf({ plan: "gold", interval: "month", quote, versions, at })).toBeNull();
    expect(priceCardOf({ plan: "pro", interval: null, quote, versions, at })).toBeNull();
    expect(
      priceCardOf({
        plan: "pro",
        interval: "month",
        quote: { book: "high", version: 4, currency: "XYZ" },
        versions,
        at,
      }),
    ).toBeNull();
  });
});

const invoice = (o: Partial<ProviderInvoice> & { id: string; createdAt: string }) => ({
  number: `INV-${o.id}`,
  status: "paid",
  amountDueMinor: 79_900,
  amountPaidMinor: 79_900,
  currency: "AED",
  hostedUrl: `https://invoice.stripe.com/i/${o.id}`,
  pdfUrl: null,
  ...o,
});

describe("invoiceLines", () => {
  it("lists newest first, leaves drafts out and keeps amounts in minor units", () => {
    const lines = invoiceLines([
      invoice({ id: "a", createdAt: "2026-09-02T00:00:00.000Z" }),
      invoice({ id: "b", createdAt: "2026-11-01T00:00:00.000Z" }),
      invoice({ id: "c", createdAt: "2026-12-01T00:00:00.000Z", status: "draft" }),
      invoice({
        id: "d",
        createdAt: "2026-10-01T00:00:00.000Z",
        status: "open",
        amountPaidMinor: 0,
      }),
    ]);
    expect(lines.map((l) => l.id)).toEqual(["b", "d", "a"]);
    expect(lines[1]).toMatchObject({
      number: "INV-d",
      status: "open",
      amountDue: { amountMinor: 79_900, currency: "AED" },
      amountPaid: { amountMinor: 0, currency: "AED" },
    });
  });

  it("keeps only https invoice pages", () => {
    const [line] = invoiceLines([
      invoice({ id: "x", createdAt: "2026-11-01T00:00:00.000Z", hostedUrl: "http://evil.test/x" }),
    ]);
    expect(line?.hostedUrl).toBeNull();
  });

  it("shows at most the limit", () => {
    const many = Array.from({ length: OPS_INVOICE_LIMIT + 5 }, (_, i) =>
      invoice({ id: `n${i}`, createdAt: new Date(Date.UTC(2026, 0, 1 + i)).toISOString() }),
    );
    const lines = invoiceLines(many);
    expect(lines).toHaveLength(OPS_INVOICE_LIMIT);
    expect(lines[0]?.id).toBe(`n${OPS_INVOICE_LIMIT + 4}`);
  });
});

describe("cardOf", () => {
  it("keeps the brand word, the last four and the expiry", () => {
    expect(cardOf({ brand: "Visa", last4: "4242", expMonth: 8, expYear: 2028 })).toEqual({
      brand: "visa",
      last4: "4242",
      expMonth: 8,
      expYear: 2028,
    });
  });

  it("answers null for anything out of shape", () => {
    expect(cardOf({ brand: "visa", last4: "424", expMonth: 8, expYear: 2028 })).toBeNull();
    expect(cardOf({ brand: "visa", last4: "4242", expMonth: 13, expYear: 2028 })).toBeNull();
    expect(cardOf({ brand: "visa", last4: "4242", expMonth: 8, expYear: 28 })).toBeNull();
    expect(cardOf({ brand: "<b>", last4: "4242", expMonth: 8, expYear: 2028 })).toBeNull();
    expect(cardOf({})).toBeNull();
  });
});
