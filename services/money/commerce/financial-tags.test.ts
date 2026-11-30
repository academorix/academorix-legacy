import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/*
 * Money audit J-L11: every endpoint that moves or changes money carries `tags: ["financial"]`, so
 * an operator inside a support session is refused (lib/support-access.ts). A static check of the
 * source: a new money endpoint added without the tag fails here.
 */

const MONEY_ENDPOINTS: Record<string, string[]> = {
  "api-admin.ts": [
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
  "api-billing.ts": [
    "/commerce/admin/invoices",
    "/commerce/admin/invoices/void",
    "/commerce/admin/invoices/:id/payments",
    "/commerce/admin/invoices/:id/credit-balance",
  ],
  "pay-links.ts": ["/commerce/invoices/:id/pay-link"],
  "payment-reversal.ts": ["/commerce/admin/invoices/:id/payments/:paymentId/reverse"],
  "pricing/price-book.ts": [
    "/commerce/admin/pricing/versions",
    "/commerce/admin/pricing/rates",
    "/commerce/admin/pricing/credit-rules",
  ],
  "pricing/policies.ts": ["/commerce/admin/pricing/policies"],
  "api-family.ts": ["/commerce/pay"],
  "desk-card.ts": ["/commerce/admin/orders/:id/card-on-file"],
  "terminal.ts": [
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
  "api-family.ts": ["/commerce/pay", "/commerce/payment-quote", "/commerce/invoices"],
  "api-billing.ts": ["/commerce/admin/invoices/:id/payments", "/commerce/family/invoices"],
  "api-admin.ts": [
    "/commerce/admin/orders/:id/desk-payment",
    "/commerce/admin/refunds",
    "/commerce/admin/refunds/as-paid",
    "/commerce/admin/refunds/decide",
    "/commerce/admin/refunds/:id/paid-out",
  ],
  "pay-links.ts": ["/commerce/invoices/:id/pay-link"],
  "desk-card.ts": [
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
