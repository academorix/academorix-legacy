import { StripeProvider } from "@stripe/stripe-react-native";
import type { ReactNode } from "react";

import { cardPayments, STRIPE_KEY } from "./stripe";

/** Initialises the Stripe SDK (test key) only when card payments are ready; else a passthrough. */
export function CardPaymentsProvider({ children }: { children: ReactNode }) {
  if (cardPayments !== "ready") return <>{children}</>;
  return (
    <StripeProvider publishableKey={STRIPE_KEY} urlScheme="academorix">
      <>{children}</>
    </StripeProvider>
  );
}
