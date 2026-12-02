import { useLoadedMemberConfig } from "@academorix/api/react";
import { StripeProvider } from "@stripe/stripe-react-native";
import type { ReactNode } from "react";

import {
  APPLE_MERCHANT_ID,
  resolveCardPayments,
  type CardPayments,
  type SheetWallet,
} from "../../functions/stripe.function";

/** Card payments for the active academy: its Payment Config first, the build env key otherwise. */
export function useCardPayments(): {
  state: CardPayments;
  key: string;
  wallet: SheetWallet | null;
  academyTakesCards: boolean;
} {
  const config = useLoadedMemberConfig();
  const academy = config?.academy?.status === "ok" ? config.academy.currency : null;
  return resolveCardPayments(config?.payments, academy);
}

/** Initialises the Stripe SDK (test key) only when card payments are ready; else a passthrough. */
export function CardPaymentsProvider({ children }: { children: ReactNode }) {
  const { state, key } = useCardPayments();
  if (state !== "ready") return children;
  return (
    <StripeProvider
      publishableKey={key}
      urlScheme="academorix"
      {...(APPLE_MERCHANT_ID ? { merchantIdentifier: APPLE_MERCHANT_ID } : {})}
    >
      {/* oxlint-disable-next-line react/jsx-no-useless-fragment -- StripeProvider's children prop takes a single element; the fragment wraps any node */}
      <>{children}</>
    </StripeProvider>
  );
}
