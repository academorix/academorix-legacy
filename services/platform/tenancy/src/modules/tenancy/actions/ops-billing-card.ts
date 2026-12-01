import { tryFromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";

import { coded, guard } from "../../../../../service-kit/errors";
import { billingCatalogue } from "../../billing/services/billing-catalogue.service";
import {
  billingProvider,
  type ProviderCard,
} from "../../billing/services/billing-provider.service";
import { getOrm } from "../../../database/orm";
import {
  invoiceLines,
  priceCardOf,
  type OpsInvoiceLine,
  type OpsPriceCard,
} from "./ops-billing-card-rule";
import { livePlanOf, priceNow, pricingQuoteOf } from "./plans.action";
import { subscriptionRow } from "../functions/subscription-row.function";

/*
 * Internal, for the ops console's academy page (ACA-2634, board OpsAcademy): one academy's
 * Academorix subscription card (the price it pays per period, the list price when its price is
 * held, the card that pays it) and its own subscription invoices. Not exposed: the Support Service
 * checks the Operator Flag and the second factor before calling, as for `opsSubscriptions`. The
 * subscription is read inside the academy's own tenant context (RLS); the card and the invoices
 * come from Stripe on the platform account. Each part fails alone (null), so a Stripe outage never
 * hides the page. No Stripe customer or subscription id, no person, no address.
 */

export interface OpsBillingCardEntry {
  /** Whether this environment can take subscription payments (false: Stripe isn't configured). */
  configured: boolean;
  /** The running subscription's price per period; null without one or when it can't be priced. */
  price: OpsPriceCard | null;
  /** The card that pays it (brand, last four, expiry); null when none is set or Stripe is unreachable. */
  card: ProviderCard | null;
  /** The academy's own subscription invoices, newest first; null when Stripe could not be read. */
  invoices: OpsInvoiceLine[] | null;
}

const unavailable = (part: string) => (e: unknown) => {
  warn("tenancy: ops billing card part unavailable", {
    part,
    error: e instanceof Error ? e.message : "unknown",
  });
  return null;
};

export const opsBillingCard = api(
  { expose: false, method: "POST", path: "/internal/ops/tenancy/:id/billing-card" },
  async (req: { id: string }): Promise<OpsBillingCardEntry> =>
    guard(async () => {
      if (!tryFromPublicId("tenant", req.id))
        throw coded.notFound("tenancy_academy_not_found", "academy not found");
      const now = priceNow();
      const { row, quote } = await withTenant(await getOrm(), { tenantID: req.id }, async (em) => {
        const r = await subscriptionRow(em);
        // Only a running subscription has a price to show; its pin is the quote it is charged on.
        const q = livePlanOf(r)
          ? await pricingQuoteOf(em, r, now).catch(unavailable("quote"))
          : null;
        return { row: r, quote: q };
      });
      const price =
        row && quote
          ? priceCardOf({
              plan: row.plan,
              interval: row.billing_interval,
              quote,
              versions: (await billingCatalogue(now)).versions,
              at: now,
            })
          : null;
      const p = billingProvider();
      if (!p || !row) return { configured: !!p, price, card: null, invoices: [] };
      const [card, invoices] = await Promise.all([
        p.defaultCard(row.customer_ref).catch(unavailable("card")),
        p.listInvoices(row.customer_ref, 24).then(invoiceLines).catch(unavailable("invoices")),
      ]);
      return { configured: true, price, card, invoices };
    }),
);
