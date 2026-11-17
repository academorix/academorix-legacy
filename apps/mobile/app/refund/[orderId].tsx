import { useOrder, useRequestRefund } from "@academorix/api/react";

import {
  formatMoney,
  money,
  REFUND_REASONS,
  type OrderId,
  type RefundDestination,
  type RefundReason,
} from "@academorix/domain";
import { router, useLocalSearchParams } from "expo-router";
import { Description, Button, FieldError, Input, Label, TextArea, TextField } from "heroui-native";
import { useToast } from "@/lib/toast";
import { REFUND_REASON_KEY } from "@/components/commerce/labels";
import { Clock } from "lucide-react-native";
import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from "react-native";

import { minorToInput, parseMinor } from "@/components/commerce/amount";
import { ChoiceChip, ChoiceGroup } from "@/components/commerce/choice-chip";
import { toastFailure, toastSuccess } from "@/components/commerce/feedback";
import { Callout } from "@/components/safety/callout";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { QueryPending } from "@/components/ui/screen";
import { RefundProgress } from "@/components/commerce/refund-progress";
import { Rise } from "@/components/ui/rise";
import { ToneGlow } from "@/components/ui/tone-glow";
import { DisplayNum, Eyebrow, Title } from "@/components/ui/typography";
import { useI18n } from "@/lib/i18n";
import type { AcademorixMessageKey } from "@/lib/message";
import { verticalScrollProps } from "@/lib/scroll";

/** A family asks for card or wallet credit only; cash / transfer refunds are staff decisions. */
type FamilyRefundDestination = Extract<RefundDestination, "card" | "wallet">;

const DESTINATIONS: readonly {
  code: FamilyRefundDestination;
  labelKey: AcademorixMessageKey;
  hintKey: AcademorixMessageKey;
}[] = [
  {
    code: "wallet",
    labelKey: "mobile.labels.refundDestination.wallet",
    hintKey: "mobile.refund.hint.wallet",
  },
  {
    code: "card",
    labelKey: "mobile.labels.refundDestination.card",
    hintKey: "mobile.refund.hint.card",
  },
];

/** Mirrors the domain's `checkRefundAmount` checks, as message keys. */
function amountProblemKey(amountMinor: number, refundable: number): AcademorixMessageKey | null {
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0)
    return "mobile.refund.problem.positive";
  if (refundable <= 0) return "mobile.refund.problem.nothingLeft";
  if (amountMinor > refundable) return "mobile.refund.problem.exceeds";
  return null;
}

/**
 * Ask for a refund on an order (payer only). Every family request goes to the academy for
 * approval; the amount can't exceed what's still refundable. A native formSheet route.
 */
export default function RequestRefund() {
  const { t } = useI18n();
  const { orderId } = useLocalSearchParams<{ orderId: string }>();
  const q = useOrder((orderId ?? null) as OrderId | null);
  const request = useRequestRefund();
  const { toast } = useToast();
  const [amountText, setAmountText] = useState<string | null>(null);
  const [destination, setDestination] = useState<FamilyRefundDestination>("wallet");
  const [reason, setReason] = useState<RefundReason | null>(null);
  const [note, setNote] = useState("");
  const [submitted, setSubmitted] = useState(false);

  const o = q.data;
  useEffect(() => {
    if (o && amountText === null) setAmountText(minorToInput(o.refundable.amountMinor, o.currency));
  }, [o, amountText]);

  if (!o || amountText === null) return <QueryPending query={q} rows={3} />;

  const refundable = o.refundable.amountMinor;
  const amountMinor = parseMinor(amountText, o.currency);
  const amountProblemKeyed =
    amountMinor === null
      ? "mobile.refund.problem.invalid"
      : amountProblemKey(amountMinor, refundable);
  const amountProblem = amountProblemKeyed ? t(amountProblemKeyed) : null;
  const problem =
    amountProblem ??
    (!reason
      ? t("mobile.refund.problem.chooseReason")
      : !note.trim()
        ? t("mobile.refund.problem.tellWhy")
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
      toastSuccess(
        toast,
        t("mobile.refund.requested"),
        t("mobile.refund.requestedBody", { amount: amountStr }),
      );
      router.back();
    } catch (e) {
      toastFailure(toast, t("mobile.refund.failed"), e);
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
        <ToneGlow testID="refund.glow" height={220} />
        <Rise index={0}>
          <View className="gap-1">
            <Title>{t("mobile.refund.title")}</Title>
            <Text className="font-body text-sm text-muted">{o.number}</Text>
            <View className="gap-1 pt-3">
              <Eyebrow>{t("mobile.refund.refundable")}</Eyebrow>
              <DisplayNum testID="refund.refundable" className="text-5xl leading-[48px]">
                {formatMoney(o.refundable)}
              </DisplayNum>
            </View>
          </View>
        </Rise>

        {o.refunds.length > 0 ? (
          <Rise index={1} className="gap-3">
            <Eyebrow accessibilityRole="header">{t("mobile.refund.earlier")}</Eyebrow>
            {o.refunds.map((r) => (
              <RefundProgress key={r.id} refund={r} />
            ))}
          </Rise>
        ) : null}

        <TextField isRequired isInvalid={submitted && !!amountProblem}>
          <Label>{t("mobile.refund.amountLabel", { currency: o.currency })}</Label>
          <Input
            value={amountText}
            onChangeText={setAmountText}
            keyboardType="decimal-pad"
            accessibilityLabel={t("mobile.refund.amountA11y", {
              amount: formatMoney(o.refundable),
            })}
          />
          {submitted && amountProblem ? (
            <FieldError>{amountProblem}</FieldError>
          ) : (
            <Description>{t("mobile.refund.amountDefault")}</Description>
          )}
        </TextField>

        <View className="gap-2">
          <ChoiceGroup label={t("mobile.refund.refundTo")}>
            {DESTINATIONS.map((d) => (
              <ChoiceChip
                key={d.code}
                label={t(d.labelKey)}
                selected={destination === d.code}
                onPress={() => setDestination(d.code)}
              />
            ))}
          </ChoiceGroup>
          <Text className="font-body text-xs text-muted">
            {t(DESTINATIONS.find((d) => d.code === destination)!.hintKey)}
          </Text>
        </View>

        <ChoiceGroup label={t("mobile.ui.reason.label")}>
          {REFUND_REASONS.map((r) => (
            <ChoiceChip
              key={r.code}
              label={t(REFUND_REASON_KEY[r.code])}
              selected={reason === r.code}
              onPress={() => setReason(r.code)}
            />
          ))}
        </ChoiceGroup>

        <TextField isRequired isInvalid={submitted && !note.trim()}>
          <Label>{t("mobile.refund.whatHappened")}</Label>
          <TextArea
            value={note}
            onChangeText={setNote}
            placeholder={t("mobile.refund.notePlaceholder")}
            numberOfLines={3}
            maxLength={500}
            accessibilityLabel={t("mobile.refund.noteA11y")}
          />
        </TextField>

        <Callout tone="info" title={t("mobile.refund.approvalTitle")} icon={Clock}>
          {t("mobile.refund.approvalBody")}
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
          accessibilityLabel={
            amountStr
              ? t("mobile.refund.a11yAmount", { amount: amountStr })
              : t("mobile.refund.a11yNoAmount")
          }
        >
          {request.isPending ? <ButtonSpinner /> : null}
          <Button.Label className="font-body-semibold">
            {request.isPending
              ? t("common.sending")
              : amountStr
                ? t("mobile.refund.requestAmount", { amount: amountStr })
                : t("mobile.refund.request")}
          </Button.Label>
        </Button>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
