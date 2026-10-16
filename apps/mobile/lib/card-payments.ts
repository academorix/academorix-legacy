/*
 * Card payments — the pure rules (no React Native import, unit-tested in node). `lib/stripe.ts`
 * wires them to Stripe's PaymentSheet.
 *
 * Keys. The publishable key is public configuration (the academy's Payment Config, else the
 * build's `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY`; a human sets both, none is invented here). A
 * TEST key (`pk_test_…`) works in every build; a LIVE key (`pk_live_…`) only in a production
 * build (`EXPO_PUBLIC_APP_ENV=production`), the mirror of the server, which refuses a live secret
 * key outside production. So a development or staging build can never take a real card.
 *
 * Wallets. Apple Pay and Google Pay are offered inside the same sheet when the charge is a direct
 * charge on the academy's connected account (the server answers its `merchantCountryCode`; none on
 * the platform account) and, for Apple Pay, when the build carries an Apple Pay merchant id
 * (`EXPO_PUBLIC_APPLE_PAY_MERCHANT_ID`, the same value the native config plugin gets). Google Pay
 * runs in its test environment unless the key is live.
 */

export type AppEnv = "development" | "staging" | "production";
export type CardPayments = "ready" | "not_set_up";

/** Whether `key` may take payments in a build of `env`. */
export function publishableKeyUsable(key: string, env: AppEnv): boolean {
  if (key.startsWith("pk_test_")) return true;
  return env === "production" && key.startsWith("pk_live_");
}

export const isLiveKey = (key: string) => key.startsWith("pk_live_");

export interface RemotePayments {
  status: string;
  publishableKey: string | null;
  methods: string[];
  currencies?: string[];
}

/**
 * Card payments from the academy's Payment Config (spec 042 Member Config) when it answered: its
 * publishable key and whether `card` is an enabled method; otherwise the build's env key.
 */
export function resolveCardPaymentsFor(
  payments: RemotePayments | null | undefined,
  buildKey: string,
  env: AppEnv,
): { state: CardPayments; key: string; live: boolean; currency: string | null } {
  const remote = payments?.status === "ok" ? payments : null;
  const key = remote?.publishableKey || buildKey;
  const cardOn = remote ? remote.methods.includes("card") : true;
  return {
    state: publishableKeyUsable(key, env) && cardOn ? "ready" : "not_set_up",
    key,
    live: isLiveKey(key),
    currency: remote?.currencies?.[0] ?? null,
  };
}

export interface WalletSheetOptions {
  applePay?: { merchantCountryCode: string };
  googlePay?: { merchantCountryCode: string; currencyCode: string; testEnv: boolean };
}

const COUNTRY = /^[A-Z]{2}$/;
const CURRENCY = /^[A-Z]{3}$/;

/**
 * The sheet's `applePay` / `googlePay` options, or none: wallets need the country of the account
 * the charge is made on (a direct charge on the academy's account) and the charge's currency.
 */
export function walletSheetOptions(p: {
  merchantCountryCode: string | null | undefined;
  currency: string | null | undefined;
  appleMerchantId: string;
  live: boolean;
}): WalletSheetOptions {
  const country = p.merchantCountryCode?.toUpperCase() ?? "";
  const currency = p.currency?.toUpperCase() ?? "";
  if (!COUNTRY.test(country) || !CURRENCY.test(currency)) return {};
  return {
    ...(p.appleMerchantId ? { applePay: { merchantCountryCode: country } } : {}),
    googlePay: { merchantCountryCode: country, currencyCode: currency, testEnv: !p.live },
  };
}
