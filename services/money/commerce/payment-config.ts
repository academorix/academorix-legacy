import { api } from "encore.dev/api";

import { guard } from "../../lib/errors";
import { connectRow, statusWire } from "./api-connect";
import { resolveIssuer } from "./issuer";
import { tenantRoot, userActor } from "./op";
import { loadSettings } from "./settings";
import { me, read } from "./shared";
import { isProduction, paymentProviderFor } from "./stripe";
import { salesPolicyAtTenant } from "./tax-policy";

/*
 * Internal (spec 042 remote-config): how families of the caller's academy can pay, for the
 * Member Config. Tenant from AuthData only. Ids and states only — never a key, a client secret,
 * an account ref or a bank detail (the publishable key is added by `config` from its own
 * non-secret environment configuration).
 *
 *   connect     not_started → none, onboarding → pending, restricted, active
 *   currencies  the academy's billing currency
 *   methods     desk (cash / transfer at the desk) and wallet always; card when a payment
 *               provider is configured in this environment and — in production — the academy's
 *               connected account takes charges (direct charges: the academy is the seller)
 */

export interface PaymentConfigWire {
  connect: "none" | "pending" | "active" | "restricted";
  currencies: string[];
  methods: ("card" | "desk" | "wallet")[];
  /** How catalogue prices are shown (settings `tax.display.prices` / `tax.priceEntry`, the
   * academy's invoicing entity's VAT rate); null when it can't be read (show prices as stored). */
  prices: PriceDisplayWire | null;
}

export interface PriceDisplayWire {
  display: "inclusive" | "exclusive";
  entry: "net" | "gross";
  rateBps: number;
}

const CONNECT = {
  not_started: "none",
  onboarding: "pending",
  restricted: "restricted",
  active: "active",
} as const;

/** The academy's provider (Stripe test mode for a sandbox) is configured in this environment. */
async function cardConfigured(tenantId: string): Promise<boolean> {
  try {
    await paymentProviderFor(tenantId);
    return true;
  } catch {
    return false;
  }
}

export const paymentConfig = api(
  { expose: false, auth: true, method: "POST", path: "/internal/commerce/payment-config" },
  async (): Promise<PaymentConfigWire> =>
    guard(async () => {
      const a = me();
      const actor = userActor(a);
      const { row, currency, root } = await read(a, async (em) => ({
        row: await connectRow(em),
        currency: (await loadSettings(em)).currency,
        root: await tenantRoot({ em, actor }),
      }));
      // The academy-level entity and policy; a branch with its own entity is priced at checkout.
      const prices = await Promise.all([
        resolveIssuer(actor, { path: root }, currency),
        salesPolicyAtTenant(actor),
      ]).then(
        ([issuer, policy]): PriceDisplayWire => ({
          display: policy.display,
          entry: policy.entry,
          rateBps: issuer.regime.rateBps,
        }),
        () => null,
      );
      return {
        prices,
        connect: CONNECT[statusWire(row).state],
        currencies: [currency],
        methods:
          (await cardConfigured(a.tenantID)) && (row?.charges_enabled || !isProduction())
            ? ["card", "desk", "wallet"]
            : ["desk", "wallet"],
      };
    }),
);
