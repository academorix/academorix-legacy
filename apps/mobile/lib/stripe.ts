import {
  handleNextAction,
  initPaymentSheet,
  initStripe,
  presentPaymentSheet,
} from "@stripe/stripe-react-native";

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

/**
 * The Apple Merchant ID, a build-time public value (`EXPO_PUBLIC_APPLE_MERCHANT_ID`, set by the
 * owner once the Apple account has one). Empty = Apple Pay is off and the build stays card only.
 * app.config.ts reads the same variable for the iOS entitlement.
 */
export const APPLE_MERCHANT_ID = process.env.EXPO_PUBLIC_APPLE_MERCHANT_ID ?? "";

export type CardPayments = "ready" | "not_set_up";

/** Wallet inputs for the sheet: where the academy sells and in which currency. */
export interface SheetWallet {
  merchantCountryCode: string;
  currencyCode: string;
}

/** Merchant country by billing currency (the academy's region); the product is UAE first. */
const COUNTRY_BY_CURRENCY: Record<string, string> = {
  AED: "AE",
  SAR: "SA",
  QAR: "QA",
  KWD: "KW",
  BHD: "BH",
  OMR: "OM",
  EGP: "EG",
  JOD: "JO",
  GBP: "GB",
  USD: "US",
  EUR: "DE",
};

/** The build-time answer (no Member Config yet). Screens use `useCardPayments()`. */
export const cardPayments: CardPayments = stripeKeyIsTest ? "ready" : "not_set_up";

/**
 * Card payments from the academy's Payment Config (spec 042 Member Config) when it answered: its
 * publishable key (public configuration, never a secret) and whether `card` is an enabled
 * method; otherwise the build's env key. Still test mode only: a live key is never "ready".
 */
export function resolveCardPayments(
  payments:
    | { status: string; publishableKey: string | null; methods: string[]; currencies?: string[] }
    | null
    | undefined,
  academyCurrency?: string | null,
): {
  state: CardPayments;
  key: string;
  wallet: SheetWallet | null;
  /**
   * The academy takes cards (its Payment Config lists `card`), whatever this build can do: when
   * the in-app form is not ready, the app opens the payer's pay link in the browser instead.
   */
  academyTakesCards: boolean;
} {
  const remote = payments?.status === "ok" ? payments : null;
  const key = remote?.publishableKey || STRIPE_KEY;
  const cardOn = remote ? remote.methods.includes("card") : true;
  const state: CardPayments = key.startsWith("pk_test_") && cardOn ? "ready" : "not_set_up";
  // A wallet shows only when the academy has `applePay` switched on (payments.methods). Without
  // the server's answer the build offers card only.
  const walletOn = state === "ready" && !!remote && remote.methods.includes("applePay");
  const currencyCode = (remote?.currencies?.[0] || academyCurrency || "AED").toUpperCase();
  const wallet: SheetWallet | null = walletOn
    ? { currencyCode, merchantCountryCode: COUNTRY_BY_CURRENCY[currencyCode] ?? "AE" }
    : null;
  return { state, key, wallet, academyTakesCards: !!remote && remote.methods.includes("card") };
}

/**
 * `opened: false` — the card form never opened (set-up failed), so the provider refused nothing.
 * `code` / `type` / `declineCode` / `stripeErrorCode` are the SDK's error codes (never shown), so a
 * screen can word the failure from them (ACA-1891) instead of calling every failure a refusal.
 */
export type SheetResult =
  | { ok: true }
  | {
      ok: false;
      cancelled: boolean;
      message: string;
      opened?: boolean;
      code?: string;
      type?: string;
      declineCode?: string;
      stripeErrorCode?: string;
    };

/** The SDK error's codes, for `SheetResult`. */
const codesOf = (e: {
  code: string;
  type?: string;
  declineCode?: string;
  stripeErrorCode?: string;
}) => ({
  code: e.code,
  type: e.type,
  declineCode: e.declineCode,
  stripeErrorCode: e.stripeErrorCode,
});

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
      opened: false,
      message: prepared.error.localizedMessage ?? prepared.error.message,
      ...codesOf(prepared.error),
    };
  const shown = await presentPaymentSheet();
  if (shown.error)
    return {
      ok: false,
      cancelled: shown.error.code === "Canceled",
      message: shown.error.localizedMessage ?? shown.error.message,
      ...codesOf(shown.error),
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
  /** From `useCardPayments()`: present only when the academy enabled wallets. */
  wallet?: SheetWallet | null;
}

/**
 * Wallet params for the sheet. Google Pay follows the academy switch (test environment: this
 * build only takes test keys); Apple Pay also needs the Merchant ID, else it is left out.
 */
function walletParams(a: SheetAccount) {
  if (!a.wallet) return {};
  const { merchantCountryCode, currencyCode } = a.wallet;
  return {
    googlePay: { merchantCountryCode, testEnv: true, currencyCode },
    ...(APPLE_MERCHANT_ID ? { applePay: { merchantCountryCode } } : {}),
  };
}

const pointSdkAt = (a: SheetAccount) =>
  initStripe({
    publishableKey: a.publishableKey,
    stripeAccountId: a.stripeAccountId ?? undefined,
    urlScheme: "academorix",
    ...(APPLE_MERCHANT_ID ? { merchantIdentifier: APPLE_MERCHANT_ID } : {}),
  });

/** Confirm a PaymentIntent (the card part of a payment) in Stripe's sheet. */
export async function payWithSheet(paymentIntentClientSecret: string, account: SheetAccount) {
  await pointSdkAt(account);
  return present(
    await initPaymentSheet({ ...BASE, ...walletParams(account), paymentIntentClientSecret }),
  );
}

/**
 * A saved card that needs the bank's check (3-D Secure, `requires_action`): Stripe's own screen
 * finishes it. The webhook settles the invoice; `ok` only means the check was passed.
 */
export async function finishCardAction(
  paymentIntentClientSecret: string,
  account: SheetAccount,
): Promise<SheetResult> {
  await pointSdkAt(account);
  const r = await handleNextAction(paymentIntentClientSecret, BASE.returnURL);
  if (r.error)
    return {
      ok: false,
      cancelled: r.error.code === "Canceled",
      message: r.error.localizedMessage ?? r.error.message,
    };
  return { ok: true };
}

/** Save a card: confirm a SetupIntent in Stripe's sheet. */
export async function saveCardWithSheet(setupIntentClientSecret: string, account: SheetAccount) {
  await pointSdkAt(account);
  return present(
    await initPaymentSheet({ ...BASE, ...walletParams(account), setupIntentClientSecret }),
  );
}
