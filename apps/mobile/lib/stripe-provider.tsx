import { useLoadedMemberConfig } from "@academorix/api/react";
import { StripeProvider } from "@stripe/stripe-react-native";
import type { ReactNode } from "react";

import type { CardPayments } from "./card-payments";
import { APPLE_PAY_MERCHANT_ID, resolveCardPayments } from "./stripe";

/**
 * Card payments for the active academy: its Payment Config first, the build env key otherwise.
 * `live` (a production build with a live key) takes Google Pay out of its test environment;
 * `currency` is the academy's billing currency (Apple Pay / Google Pay when saving a card).
 */
export function useCardPayments(): {
  state: CardPayments;
  key: string;
  live: boolean;
  currency: string | null;
} {
  return resolveCardPayments(useLoadedMemberConfig()?.payments);
}

/** Initialises the Stripe SDK only when card payments are ready; else a passthrough. */
export function CardPaymentsProvider({ children }: { children: ReactNode }) {
  const { state, key } = useCardPayments();
  if (state !== "ready") return <>{children}</>;
  return (
    <StripeProvider
      merchantIdentifier={APPLE_PAY_MERCHANT_ID || undefined}
      publishableKey={key}
      urlScheme="academorix"
    >
      <>{children}</>
    </StripeProvider>
  );
}
