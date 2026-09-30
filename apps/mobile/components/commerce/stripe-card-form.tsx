import type { CardSetupResult, PaymentMethodBrand } from "@academorix/domain";
import {
  CardField,
  StripeProvider,
  useStripe,
  type CardFieldInput,
} from "@stripe/stripe-react-native";
import { Button, useThemeColor } from "heroui-native";
import { useState } from "react";
import { Text, View } from "react-native";

import { ButtonSpinner } from "@/components/ui/button-spinner";
import { STRIPE_KEY, stripeKeyIsTest } from "@/lib/stripe";

/*
 * Stripe card entry, TEST MODE ONLY. The publishable key comes from the env NAME
 * `EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY` (a human sets the value); a live key (`pk_live_…`) is
 * refused so this build can never take a real card. Stripe's native CardField keeps the
 * number and CVC inside Stripe's SDK — our code only ever sees brand, last 4, expiry and the
 * `pm_…` id `createPaymentMethod` returns.
 *
 * PaymentSheet needs a SetupIntent client secret from our payments service (2C-1/2C-4) — when
 * that endpoint exists, swap CardField for `initPaymentSheet({ setupIntentClientSecret })`.
 */
const KEY = STRIPE_KEY;

/** True only when a Stripe TEST publishable key is configured. */
export const stripeTestModeEnabled = stripeKeyIsTest;

const BRANDS: Partial<Record<string, PaymentMethodBrand>> = {
  Visa: "visa",
  MasterCard: "mastercard",
  AmericanExpress: "amex",
  visa: "visa",
  mastercard: "mastercard",
  amex: "amex",
};

function Form({ onCard, busy }: { onCard: (c: CardSetupResult) => Promise<void>; busy: boolean }) {
  const { createPaymentMethod } = useStripe();
  const [surface, foreground, muted, border] = useThemeColor([
    "surface",
    "foreground",
    "muted",
    "border",
  ]);
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState(false);

  const save = async () => {
    setError(null);
    setWorking(true);
    try {
      const { paymentMethod, error: e } = await createPaymentMethod({ paymentMethodType: "Card" });
      if (e || !paymentMethod) {
        setError(e?.localizedMessage ?? e?.message ?? "Stripe couldn't check this card.");
        return;
      }
      const card = paymentMethod.Card;
      const brand = BRANDS[card.brand ?? ""];
      if (!brand) {
        setError("We accept Visa, Mastercard and American Express.");
        return;
      }
      await onCard({
        brand,
        last4: card.last4 ?? null,
        expMonth: card.expMonth ?? null,
        expYear: card.expYear ?? null,
        providerRef: paymentMethod.id,
      });
    } finally {
      setWorking(false);
    }
  };

  return (
    <View className="gap-3">
      <CardField
        postalCodeEnabled={false}
        onCardChange={(d: CardFieldInput.Details) => setComplete(d.complete)}
        cardStyle={{
          backgroundColor: surface,
          textColor: foreground,
          placeholderColor: muted,
          borderColor: border,
          borderWidth: 1,
          borderRadius: 4,
        }}
        style={{ height: 52 }}
        accessibilityLabel="Card details, handled by Stripe"
      />
      {error ? <Text className="font-body text-sm text-danger">{error}</Text> : null}
      <Button
        size="lg"
        isDisabled={!complete || working || busy}
        onPress={() => void save()}
        accessibilityLabel="Save card"
      >
        {working || busy ? <ButtonSpinner /> : null}
        <Button.Label className="font-body-semibold">
          {working || busy ? "Saving…" : "Save card"}
        </Button.Label>
      </Button>
      <Text className="font-body text-xs text-muted">
        Test mode · use 4242 4242 4242 4242 with any future date and CVC.
      </Text>
    </View>
  );
}

export function StripeCardForm(props: {
  onCard: (c: CardSetupResult) => Promise<void>;
  busy: boolean;
}) {
  return (
    <StripeProvider publishableKey={KEY}>
      <Form {...props} />
    </StripeProvider>
  );
}
