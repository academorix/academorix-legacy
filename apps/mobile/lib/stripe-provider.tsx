import { useLoadedMemberConfig } from "@academorix/api/react";
import { StripeProvider } from "@stripe/stripe-react-native";
import type { ReactNode } from "react";

import { resolveCardPayments, type CardPayments } from "./stripe";

/** Card payments for the active academy: its Payment Config first, the build env key otherwise. */
export function useCardPayments(): { state: CardPayments; key: string } {
  return resolveCardPayments(useLoadedMemberConfig()?.payments);
}

/** Initialises the Stripe SDK (test key) only when card payments are ready; else a passthrough. */
export function CardPaymentsProvider({ children }: { children: ReactNode }) {
  const { state, key } = useCardPayments();
  if (state !== "ready") return <>{children}</>;
  return (
    <StripeProvider publishableKey={key} urlScheme="academorix">
      <>{children}</>
    </StripeProvider>
  );
}
