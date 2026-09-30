import { useAddPaymentMethod, useCreateCardSetup } from "@academorix/api/react";
import { useQueryClient } from "@tanstack/react-query";
import {
  BRAND_LABELS,
  CARD_BRANDS,
  toIsoDate,
  validateCardSetup,
  type CardSetupResult,
  type PaymentMethodBrand,
} from "@academorix/domain";
import { router } from "expo-router";
import {
  Button,
  Description,
  FieldError,
  Input,
  Label,
  Switch,
  TextField,
  useToast,
} from "heroui-native";
import { ShieldCheck } from "lucide-react-native";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from "react-native";

import { ChoiceChip, ChoiceGroup } from "@/components/commerce/choice-chip";
import { StripeCardForm, stripeTestModeEnabled } from "@/components/commerce/stripe-card-form";
import { toastFailure, toastSuccess } from "@/components/commerce/feedback";
import { Callout } from "@/components/safety/callout";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Title } from "@/components/ui/typography";
import { LTR_INPUT } from "@/lib/i18n";
import { cardPayments, saveCardWithSheet } from "@/lib/stripe";

/** A demo provider reference — stands in for the `pm_…` Stripe's SetupIntent returns. */
function demoProviderRef(): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  let s = "";
  for (let i = 0; i < 16; i++) s += alphabet[Math.floor(Math.random() * alphabet.length)];
  return `pm_demo_${s}`;
}

/** "08/29" or "0829" → { month: 8, year: 2029 }; null while incomplete. */
function parseExpiry(text: string): { month: number; year: number } | null {
  const m = /^(\d{1,2})\s*\/?\s*(\d{2}|\d{4})$/.exec(text.trim());
  if (!m) return null;
  const month = Number(m[1]);
  const y = Number(m[2]);
  return { month, year: m[2]!.length === 2 ? 2000 + y : y };
}

/**
 * Add a card. With a Stripe TEST publishable key configured (`EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY`)
 * this is Stripe's native card field: number and CVC stay inside Stripe's SDK and we receive
 * only brand, last 4, expiry and the `pm_…` reference. Without the key it is the DEMO STUB,
 * which collects exactly those display fields and fabricates the reference. Never a full
 * number, never a CVC.
 */
export default function AddCard() {
  if (cardPayments === "ready") return <AddCardWithSheet />;
  if (cardPayments === "not_set_up") return <CardsNotSetUp />;
  return <DemoAddCard />;
}

/** A live backend but no Stripe test key in this build: say so, never fake a card. */
function CardsNotSetUp() {
  return (
    <ScrollView contentContainerClassName="gap-5 px-5 pb-10 pt-6">
      <Title>Add a card</Title>
      <Callout tone="info" title="Card payments aren't set up" icon={ShieldCheck}>
        This app build can&apos;t save cards yet. Your academy can still take bank-transfer or cash
        payments and record them on your invoices.
      </Callout>
    </ScrollView>
  );
}

/**
 * Save a card with Stripe's SetupIntent PaymentSheet (test mode): `createCardSetup` returns the
 * client secret, the sheet confirms it with Stripe directly, and the signed webhook then saves
 * the card on our side, so the list is refreshed a few times afterwards.
 */
function AddCardWithSheet() {
  const setup = useCreateCardSetup();
  const qc = useQueryClient();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);

  const start = async () => {
    setBusy(true);
    try {
      const intent = await setup.mutateAsync({});
      if (intent.provider === "fake") {
        toast.show({
          variant: "danger",
          label: "This backend has no Stripe key",
          description: "Card saving needs the backend's Stripe test key.",
        });
        return;
      }
      const done = await saveCardWithSheet(intent.clientSecret);
      if (!done.ok) {
        if (!done.cancelled) toastFailure(toast, "Couldn't save the card", new Error(done.message));
        return;
      }
      const refresh = () =>
        Promise.all(
          ["commerce", "family", "invoices"].map((k) => qc.invalidateQueries({ queryKey: [k] })),
        );
      void refresh();
      for (const ms of [1500, 4000]) setTimeout(() => void refresh(), ms);
      toastSuccess(toast, "Card saved", "It appears in your list in a moment.");
      router.back();
    } catch (e) {
      toastFailure(toast, "Couldn't start card setup", e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView contentContainerClassName="gap-5 px-5 pb-10 pt-6">
      <View className="gap-1">
        <Title>Add a card</Title>
        <Text className="font-body text-sm text-muted">
          Pay invoices in a tap, or turn on autopay.
        </Text>
      </View>
      <Callout tone="info" title="Stripe test mode" icon={ShieldCheck}>
        Your card number and security code go straight to Stripe and never reach the academy. Use
        4242 4242 4242 4242 with any future date and CVC.
      </Callout>
      <Button
        size="lg"
        isDisabled={busy}
        onPress={() => void start()}
        accessibilityLabel="Add a card"
      >
        {busy ? <ButtonSpinner /> : null}
        <Button.Label className="font-body-semibold">
          {busy ? "Opening…" : "Add a card"}
        </Button.Label>
      </Button>
    </ScrollView>
  );
}

function DemoAddCard() {
  const add = useAddPaymentMethod();
  const { toast } = useToast();
  const [brand, setBrand] = useState<PaymentMethodBrand>("visa");
  const [last4, setLast4] = useState("");
  const [expiry, setExpiry] = useState("");
  const [makeDefault, setMakeDefault] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const exp = parseExpiry(expiry);
  const setup: CardSetupResult = {
    brand,
    last4: last4.trim() || null,
    expMonth: exp?.month ?? null,
    expYear: exp?.year ?? null,
    providerRef: "pm_demo_preview",
  };
  const problem =
    expiry.trim() && !exp
      ? "Enter the expiry as MM/YY"
      : validateCardSetup(setup, toIsoDate(new Date()));

  const save = async () => {
    setSubmitted(true);
    if (problem) return;
    try {
      const pm = await add.mutateAsync({ ...setup, providerRef: demoProviderRef(), makeDefault });
      toastSuccess(toast, "Card saved", `${BRAND_LABELS[pm.brand]} •••• ${pm.last4 ?? ""}`.trim());
      router.back();
    } catch (e) {
      toastFailure(toast, "Couldn't save the card", e);
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      className="flex-1"
    >
      <ScrollView
        contentContainerClassName="gap-5 px-5 pb-10 pt-6"
        keyboardShouldPersistTaps="handled"
      >
        <View className="gap-1">
          <Title>Add a card</Title>
          <Text className="font-body text-sm text-muted">
            Pay invoices in a tap, or turn on autopay.
          </Text>
        </View>

        {stripeTestModeEnabled ? (
          <>
            <Callout tone="info" title="Stripe test mode" icon={ShieldCheck}>
              Your card number and security code go straight to Stripe and never reach the academy.
              We keep only the brand, last 4 digits and expiry.
            </Callout>
            <DefaultSwitch value={makeDefault} onChange={setMakeDefault} />
            <StripeCardForm
              busy={add.isPending}
              onCard={async (card) => {
                try {
                  const pm = await add.mutateAsync({ ...card, makeDefault });
                  toastSuccess(
                    toast,
                    "Card saved",
                    `${BRAND_LABELS[pm.brand]} •••• ${pm.last4 ?? ""}`.trim(),
                  );
                  router.back();
                } catch (e) {
                  toastFailure(toast, "Couldn't save the card", e);
                }
              }}
            />
          </>
        ) : (
          <>
            <Callout tone="info" title="Demo card form" icon={ShieldCheck}>
              The real app opens Stripe's secure card sheet — your full card number and security
              code go straight to Stripe and never reach the academy. This demo only asks for what
              appears on a statement.
            </Callout>

            <ChoiceGroup label="Card">
              {CARD_BRANDS.map((b) => (
                <ChoiceChip
                  key={b}
                  label={BRAND_LABELS[b]}
                  selected={brand === b}
                  onPress={() => setBrand(b)}
                />
              ))}
            </ChoiceGroup>

            <View className="flex-row gap-3">
              <TextField
                className="flex-1"
                isRequired
                isInvalid={submitted && !/^\d{4}$/.test(last4)}
              >
                <Label>Last 4 digits</Label>
                <Input
                  value={last4}
                  onChangeText={(t) => setLast4(t.replace(/\D/g, "").slice(0, 4))}
                  placeholder="4242"
                  keyboardType="number-pad"
                  style={LTR_INPUT}
                  maxLength={4}
                  accessibilityLabel="Last 4 digits of the card"
                />
              </TextField>
              <TextField className="flex-1" isRequired>
                <Label>Expiry</Label>
                <Input
                  value={expiry}
                  onChangeText={(t) => {
                    const d = t.replace(/[^\d]/g, "").slice(0, 4);
                    setExpiry(d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d);
                  }}
                  placeholder="MM/YY"
                  keyboardType="number-pad"
                  maxLength={5}
                  accessibilityLabel="Expiry month and year"
                />
              </TextField>
            </View>

            <DefaultSwitch value={makeDefault} onChange={setMakeDefault} />

            {submitted && problem ? (
              <TextField isInvalid>
                <FieldError>{problem}</FieldError>
              </TextField>
            ) : (
              <TextField>
                <Description>We keep only the brand, last 4 digits and expiry.</Description>
              </TextField>
            )}

            <Button
              size="lg"
              isDisabled={add.isPending}
              onPress={() => void save()}
              accessibilityLabel="Save card"
            >
              {add.isPending ? <ButtonSpinner /> : null}
              <Button.Label className="font-body-semibold">
                {add.isPending ? "Saving…" : "Save card"}
              </Button.Label>
            </Button>
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function DefaultSwitch({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View className="flex-row items-center justify-between gap-3">
      <View className="flex-1">
        <Text className="font-body-medium text-sm text-foreground">Make this my default</Text>
        <Text className="font-body text-xs text-muted">Pre-selected whenever you pay.</Text>
      </View>
      <Switch
        isSelected={value}
        onSelectedChange={onChange}
        accessibilityLabel="Make this card the default"
      />
    </View>
  );
}
