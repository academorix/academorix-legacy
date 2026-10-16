import { initPaymentSheet, initStripe, presentPaymentSheet } from "@stripe/stripe-react-native";

import {
  publishableKeyUsable,
  resolveCardPaymentsFor,
  walletSheetOptions,
  type CardPayments,
  type RemotePayments,
} from "./card-payments";
import { APP_ENV } from "./config";

/*
 * Card payments through Stripe's PaymentSheet, with Apple Pay and Google Pay inside the sheet
 * (rules in `card-payments.ts`).
 *
 * The publishable key is public configuration: the academy's Payment Config, else the build's
 * `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY` (a human sets it; none is invented here). A test key works
 * in every build; a live key (`pk_live_…`) only in a production build. The card number and CVC
 * stay inside Stripe's SDK.
 *
 *   ready        a usable key and the academy takes cards: pay and save cards with the sheet
 *   not_set_up   no usable key: card payments are off (a clear note)
 *
 * Apple Pay needs the build's merchant id (`EXPO_PUBLIC_APPLE_PAY_MERCHANT_ID`; app.config.ts adds
 * the same value to the native entitlement); without it only Google Pay and cards are offered.
 */
export const STRIPE_KEY = process.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? "";
export const APPLE_PAY_MERCHANT_ID = process.env.EXPO_PUBLIC_APPLE_PAY_MERCHANT_ID ?? "";

export type { CardPayments } from "./card-payments";

/** The build-time answer (no Member Config yet). Screens use `useCardPayments()`. */
export const cardPayments: CardPayments = publishableKeyUsable(STRIPE_KEY, APP_ENV)
  ? "ready"
  : "not_set_up";

/** Card payments from the academy's Payment Config when it answered; otherwise the build's key. */
export function resolveCardPayments(payments: RemotePayments | null | undefined) {
  return resolveCardPaymentsFor(payments, STRIPE_KEY, APP_ENV);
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
 * before each sheet; null / absent is the platform account. `merchantCountryCode` (the account's
 * country, from the server) and `currency` turn on Apple Pay / Google Pay.
 */
export interface SheetAccount {
  publishableKey: string;
  stripeAccountId?: string | null;
  merchantCountryCode?: string | null;
  currency?: string | null;
  /** The key is live (Google Pay leaves its test environment). */
  live?: boolean;
}

const pointSdkAt = (a: SheetAccount) =>
  initStripe({
    publishableKey: a.publishableKey,
    stripeAccountId: a.stripeAccountId ?? undefined,
    urlScheme: "academorix",
    merchantIdentifier: APPLE_PAY_MERCHANT_ID || undefined,
  });

const wallets = (a: SheetAccount) =>
  walletSheetOptions({
    merchantCountryCode: a.merchantCountryCode,
    currency: a.currency,
    appleMerchantId: APPLE_PAY_MERCHANT_ID,
    live: a.live ?? false,
  });

/** Confirm a PaymentIntent (the card part of a payment) in Stripe's sheet. */
export async function payWithSheet(paymentIntentClientSecret: string, account: SheetAccount) {
  await pointSdkAt(account);
  return present(
    await initPaymentSheet({ ...BASE, ...wallets(account), paymentIntentClientSecret }),
  );
}

/** Save a card: confirm a SetupIntent in Stripe's sheet. */
export async function saveCardWithSheet(setupIntentClientSecret: string, account: SheetAccount) {
  await pointSdkAt(account);
  return present(await initPaymentSheet({ ...BASE, ...wallets(account), setupIntentClientSecret }));
}
