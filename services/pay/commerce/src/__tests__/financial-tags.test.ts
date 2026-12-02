import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/*
 * Money audit J-L11: every endpoint that moves or changes money carries `tags: ["financial"]`, so
 * an operator inside a support session is refused (platform/service-kit/support-access.ts). A static check of the
 * source: a new money endpoint added without the tag fails here.
 */

const MONEY_ENDPOINTS: Record<string, string[]> = {
  "../modules/commerce/actions/api-admin.action.ts": [
    "/commerce/admin/products",
    "/commerce/admin/orders",
    "/commerce/admin/orders/transition",
    "/commerce/admin/refunds",
    "/commerce/admin/refunds/as-paid",
    "/commerce/admin/refunds/decide",
    "/commerce/admin/refunds/:id/paid-out",
    "/commerce/admin/disputes/accept",
    "/commerce/admin/disputes/:id/submit",
    "/commerce/admin/wallets/adjust",
    "/commerce/admin/plans",
    "/commerce/admin/discounts",
    "/commerce/admin/payment-plans",
  ],
  "../modules/billing/actions/api-billing.action.ts": [
    "/commerce/admin/invoices",
    "/commerce/admin/invoices/void",
    "/commerce/admin/invoices/:id/payments",
    "/commerce/admin/invoices/:id/credit-balance",
  ],
  "../modules/commerce/actions/pay-links.action.ts": ["/commerce/invoices/:id/pay-link"],
  "../modules/payment/actions/payment-reversal.action.ts": [
    "/commerce/admin/invoices/:id/payments/:paymentId/reverse",
  ],
  "../modules/pricing/actions/price-book.action.ts": [
    "/commerce/admin/pricing/versions",
    "/commerce/admin/pricing/rates",
    "/commerce/admin/pricing/credit-rules",
  ],
  "../modules/pricing/actions/policies.action.ts": ["/commerce/admin/pricing/policies"],
  "../modules/commerce/actions/api-family.action.ts": ["/commerce/pay"],
  "../modules/commerce/actions/desk-card.action.ts": ["/commerce/admin/orders/:id/card-on-file"],
  "../modules/commerce/actions/terminal.ts": [
    "/commerce/admin/terminal/location",
    "/commerce/terminal/connection-token",
    "/commerce/admin/orders/:id/terminal-payment",
  ],
};

describe("money endpoints are tagged financial", () => {
  for (const [file, paths] of Object.entries(MONEY_ENDPOINTS)) {
    const src = readFileSync(join(__dirname, file), "utf8");
    for (const path of paths)
      it(`${file}: POST/PUT ${path}`, () => {
        const at = [
          ...src.matchAll(
            new RegExp(`path: "${path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`, "g"),
          ),
        ];
        expect(at.length).toBeGreaterThan(0);
        const tagged = at.some((m) => {
          // From the endpoint's own `api(` to a little past its path: its method and its tags.
          const around = src.slice(src.lastIndexOf("api(", m.index!), m.index! + 220);
          return /tags: \[[^\]]*"financial"/.test(around) && !/method: "GET"/.test(around);
        });
        expect(tagged).toBe(true);
      });
  }
});

/** Money audit J-L7: money coming in (and the reads it needs) stays open while an academy is read-only or suspended. */
const KEEPS_RECEIVING: Record<string, string[]> = {
  "../modules/commerce/actions/api-family.action.ts": [
    "/commerce/pay",
    "/commerce/payment-quote",
    "/commerce/invoices",
  ],
  "../modules/billing/actions/api-billing.action.ts": [
    "/commerce/admin/invoices/:id/payments",
    "/commerce/family/invoices",
  ],
  "../modules/commerce/actions/api-admin.action.ts": [
    "/commerce/admin/orders/:id/desk-payment",
    "/commerce/admin/refunds",
    "/commerce/admin/refunds/as-paid",
    "/commerce/admin/refunds/decide",
    "/commerce/admin/refunds/:id/paid-out",
  ],
  "../modules/commerce/actions/pay-links.action.ts": ["/commerce/invoices/:id/pay-link"],
  "../modules/commerce/actions/desk-card.action.ts": [
    "/commerce/admin/orders/:id/saved-cards",
    "/commerce/admin/orders/:id/card-on-file",
  ],
};

describe("receiving money is never paused (read-only / suspended)", () => {
  for (const [file, paths] of Object.entries(KEEPS_RECEIVING)) {
    const src = readFileSync(join(__dirname, file), "utf8");
    for (const path of paths)
      it(`${file}: ${path} is tagged read-only-exempt`, () => {
        const at = [
          ...src.matchAll(
            new RegExp(`path: "${path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`, "g"),
          ),
        ];
        expect(at.length).toBeGreaterThan(0);
        expect(
          at.every((m) =>
            src.slice(Math.max(0, m.index! - 160), m.index! + 220).includes("read-only-exempt"),
          ),
        ).toBe(true);
      });
  }
});
