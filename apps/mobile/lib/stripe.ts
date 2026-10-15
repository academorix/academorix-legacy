import { initPaymentSheet, initStripe, presentPaymentSheet } from "@stripe/stripe-react-native";

/*
 * Card payments through Stripe's PaymentSheet, TEST MODE ONLY.
 *
 * The publishable key is the public env value `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY` (a human
 * sets it; none is invented here). A live key (`pk_live_…`) is refused so this build can never
 * take a real card. The card number and CVC stay inside Stripe's SDK.
 *
 *   ready        a `pk_test_…` key: pay and save cards with the sheet.
 *   not_set_up   no usable key: card payments are off (a clear note).
 */
export const STRIPE_KEY = process.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? "";

export const stripeKeyIsTest = STRIPE_KEY.startsWith("pk_test_");

export type CardPayments = "ready" | "not_set_up";

/** The build-time answer (no Member Config yet). Screens use `useCardPayments()`. */
export const cardPayments: CardPayments = stripeKeyIsTest ? "ready" : "not_set_up";

/**
 * Card payments from the academy's Payment Config (spec 042 Member Config) when it answered: its
 * publishable key (public configuration, never a secret) and whether `card` is an enabled
 * method; otherwise the build's env key. Still test mode only: a live key is never "ready".
 */
export function resolveCardPayments(
  payments: { status: string; publishableKey: string | null; methods: string[] } | null | undefined,
): { state: CardPayments; key: string } {
  const remote = payments?.status === "ok" ? payments : null;
  const key = remote?.publishableKey || STRIPE_KEY;
  const cardOn = remote ? remote.methods.includes("card") : true;
  return { state: key.startsWith("pk_test_") && cardOn ? "ready" : "not_set_up", key };
}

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

/**
 * Academorix Pay uses direct charges: the intent lives ON the academy's connected account, so the
 * SDK is pointed at that account (`stripeAccountId`, from the server's answer — never chosen here)
 * before each sheet; null / absent is the platform account.
 */
export interface SheetAccount {
  publishableKey: string;
  stripeAccountId?: string | null;
}

const pointSdkAt = (a: SheetAccount) =>
  initStripe({
    publishableKey: a.publishableKey,
    stripeAccountId: a.stripeAccountId ?? undefined,
    urlScheme: "academorix",
  });

/** Confirm a PaymentIntent (the card part of a payment) in Stripe's sheet. */
export async function payWithSheet(paymentIntentClientSecret: string, account: SheetAccount) {
  await pointSdkAt(account);
  return present(await initPaymentSheet({ ...BASE, paymentIntentClientSecret }));
}

/** Save a card: confirm a SetupIntent in Stripe's sheet. */
export async function saveCardWithSheet(setupIntentClientSecret: string, account: SheetAccount) {
  await pointSdkAt(account);
  return present(await initPaymentSheet({ ...BASE, setupIntentClientSecret }));
}
