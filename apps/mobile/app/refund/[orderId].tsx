import { useOrder, useRequestRefund } from "@academorix/api/react";
import {
  checkRefundAmount,
  formatMoney,
  money,
  REFUND_REASONS,
  type OrderId,
  type RefundDestination,
  type RefundReason,
} from "@academorix/domain";
import { router, useLocalSearchParams } from "expo-router";
import {
  Description,
  Button,
  FieldError,
  Input,
  Label,
  TextArea,
  TextField,
  useToast,
} from "heroui-native";
import { Clock } from "lucide-react-native";
import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from "react-native";

import { minorToInput, parseMinor } from "@/components/commerce/amount";
import { ChoiceChip, ChoiceGroup } from "@/components/commerce/choice-chip";
import { toastFailure, toastSuccess } from "@/components/commerce/feedback";
import { Callout } from "@/components/safety/callout";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { ListSkeleton } from "@/components/ui/screen";
import { Title } from "@/components/ui/typography";
import { verticalScrollProps } from "@/lib/scroll";

const DESTINATIONS: readonly { code: RefundDestination; label: string; hint: string }[] = [
  {
    code: "wallet",
    label: "Wallet credit",
    hint: "Instant once approved — spend it on anything at the academy.",
  },
  {
    code: "card",
    label: "Original card",
    hint: "Back to the card you paid with; banks take 5–10 days.",
  },
];

/**
 * Ask for a refund on an order (payer only). Every family request goes to the academy for
 * approval; the amount can't exceed what's still refundable. A native formSheet route.
 */
export default function RequestRefund() {
  const { orderId } = useLocalSearchParams<{ orderId: string }>();
  const q = useOrder((orderId ?? null) as OrderId | null);
  const request = useRequestRefund();
  const { toast } = useToast();
  const [amountText, setAmountText] = useState<string | null>(null);
  const [destination, setDestination] = useState<RefundDestination>("wallet");
  const [reason, setReason] = useState<RefundReason | null>(null);
  const [note, setNote] = useState("");
  const [submitted, setSubmitted] = useState(false);

  const o = q.data;
  useEffect(() => {
    if (o && amountText === null) setAmountText(minorToInput(o.refundable.amountMinor, o.currency));
  }, [o, amountText]);

  if (!o || amountText === null) return <ListSkeleton rows={3} />;

  const refundable = o.refundable.amountMinor;
  const amountMinor = parseMinor(amountText, o.currency);
  const amountProblem =
    amountMinor === null
      ? "Enter an amount like 25.00"
      : checkRefundAmount(amountMinor, refundable);
  const problem =
    amountProblem ??
    (!reason
      ? "Choose a reason"
      : !note.trim()
        ? "Tell us why — it helps the academy decide quickly"
        : null);
  const amountStr = amountMinor !== null ? formatMoney(money(amountMinor, o.currency)) : "";

  const submit = async () => {
    setSubmitted(true);
    if (problem || amountMinor === null || !reason) return;
    try {
      await request.mutateAsync({
        orderId: o.id,
        amountMinor,
        destination,
        reason,
        note: note.trim(),
      });
      toastSuccess(toast, "Refund requested", `${amountStr} · the academy will review it`);
      router.back();
    } catch (e) {
      toastFailure(toast, "Couldn't request the refund", e);
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      className="flex-1"
    >
      <ScrollView
        {...verticalScrollProps()}
        contentContainerClassName="gap-5 px-5 pb-10 pt-6"
        keyboardShouldPersistTaps="handled"
      >
        <View className="gap-1">
          <Title>Request a refund</Title>
          <Text className="font-body text-sm text-muted">
            {o.number} · up to {formatMoney(o.refundable)} refundable
          </Text>
        </View>

        <TextField isRequired isInvalid={submitted && !!amountProblem}>
          <Label>Amount ({o.currency})</Label>
          <Input
            value={amountText}
            onChangeText={setAmountText}
            keyboardType="decimal-pad"
            accessibilityLabel={`Refund amount, up to ${formatMoney(o.refundable)}`}
          />
          {submitted && amountProblem ? (
            <FieldError>{amountProblem}</FieldError>
          ) : (
            <Description>Defaults to everything still refundable.</Description>
          )}
        </TextField>

        <View className="gap-2">
          <ChoiceGroup label="Refund to">
            {DESTINATIONS.map((d) => (
              <ChoiceChip
                key={d.code}
                label={d.label}
                selected={destination === d.code}
                onPress={() => setDestination(d.code)}
              />
            ))}
          </ChoiceGroup>
          <Text className="font-body text-xs text-muted">
            {DESTINATIONS.find((d) => d.code === destination)!.hint}
          </Text>
        </View>

        <ChoiceGroup label="Reason">
          {REFUND_REASONS.map((r) => (
            <ChoiceChip
              key={r.code}
              label={r.label}
              selected={reason === r.code}
              onPress={() => setReason(r.code)}
            />
          ))}
        </ChoiceGroup>

        <TextField isRequired isInvalid={submitted && !note.trim()}>
          <Label>What happened?</Label>
          <TextArea
            value={note}
            onChangeText={setNote}
            placeholder="A line or two for the academy"
            numberOfLines={3}
            maxLength={500}
            accessibilityLabel="Note for the academy"
          />
        </TextField>

        <Callout tone="info" title="Needs approval" icon={Clock}>
          The academy reviews every refund request. Nothing moves until it's approved — we'll notify
          you either way.
        </Callout>

        {submitted && problem && problem !== amountProblem ? (
          <TextField isInvalid>
            <FieldError>{problem}</FieldError>
          </TextField>
        ) : null}

        <Button
          size="lg"
          isDisabled={request.isPending}
          onPress={() => void submit()}
          accessibilityLabel={`Request a refund of ${amountStr || "the amount entered"}`}
        >
          {request.isPending ? <ButtonSpinner /> : null}
          <Button.Label className="font-body-semibold">
            {request.isPending ? "Sending…" : amountStr ? `Request ${amountStr}` : "Request refund"}
          </Button.Label>
        </Button>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
