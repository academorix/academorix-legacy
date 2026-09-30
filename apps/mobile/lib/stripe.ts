import { initPaymentSheet, presentPaymentSheet } from "@stripe/stripe-react-native";

import { liveBackend } from "./api";

/*
 * Card payments through Stripe's PaymentSheet, TEST MODE ONLY.
 *
 * The publishable key is the public env value `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY` (a human
 * sets it; none is invented here). A live key (`pk_live_…`) is refused so this build can never
 * take a real card. The card number and CVC stay inside Stripe's SDK.
 *
 *   ready        a live backend and a `pk_test_…` key: pay and save cards with the sheet.
 *   not_set_up   a live backend but no usable key: card payments are off (a clear note).
 *   demo         fixture mode: the existing demo behaviour.
 */
export const STRIPE_KEY = process.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? "";

export const stripeKeyIsTest = STRIPE_KEY.startsWith("pk_test_");

export type CardPayments = "ready" | "not_set_up" | "demo";

export const cardPayments: CardPayments = !liveBackend
  ? "demo"
  : stripeKeyIsTest
    ? "ready"
    : "not_set_up";

export type SheetResult = { ok: true } | { ok: false; cancelled: boolean; message: string };

const BASE = {
  merchantDisplayName: "Academorix",
  returnURL: "academorix://stripe-redirect",
} as const;

async function present(
  prepared: Awaited<ReturnType<typeof initPaymentSheet>>,
): Promise<SheetResult> {
  if (prepared.error)
    return {
      ok: false,
      cancelled: false,
      message: prepared.error.localizedMessage ?? prepared.error.message,
    };
  const shown = await presentPaymentSheet();
  if (shown.error)
    return {
      ok: false,
      cancelled: shown.error.code === "Canceled",
      message: shown.error.localizedMessage ?? shown.error.message,
    };
  return { ok: true };
}

/** Confirm a PaymentIntent (the card part of a payment) in Stripe's sheet. */
export const payWithSheet = async (paymentIntentClientSecret: string) =>
  present(await initPaymentSheet({ ...BASE, paymentIntentClientSecret }));

/** Save a card: confirm a SetupIntent in Stripe's sheet. */
export const saveCardWithSheet = async (setupIntentClientSecret: string) =>
  present(await initPaymentSheet({ ...BASE, setupIntentClientSecret }));
