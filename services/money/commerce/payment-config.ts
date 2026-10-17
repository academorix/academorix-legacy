import { api } from "encore.dev/api";

import { guard } from "../../lib/errors";
import { connectRow, statusWire } from "./api-connect";
import { loadSettings } from "./settings";
import { me, read } from "./shared";
import { isProduction, paymentProvider } from "./stripe";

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
}

const CONNECT = {
  not_started: "none",
  onboarding: "pending",
  restricted: "restricted",
  active: "active",
} as const;

function cardConfigured(): boolean {
  try {
    paymentProvider();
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
      const { row, currency } = await read(a, async (em) => ({
        row: await connectRow(em),
        currency: (await loadSettings(em)).currency,
      }));
      return {
        connect: CONNECT[statusWire(row).state],
        currencies: [currency],
        methods:
          cardConfigured() && (row?.charges_enabled || !isProduction())
            ? ["card", "desk", "wallet"]
            : ["desk", "wallet"],
      };
    }),
);
