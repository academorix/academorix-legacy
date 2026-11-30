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
import { Button } from "heroui-native";
import { useToast } from "@/src/functions/toast.function";
import { REFUND_REASON_KEY } from "@/src/components/commerce/labels";
import { Clock } from "lucide-react-native";
import { useState } from "react";
import { Text, View } from "react-native";

import { parseMinor } from "@/src/components/commerce/amount";
import { ChoiceChip, ChoiceGroup } from "@/src/components/commerce/choice-chip";
import { toastFailure, toastSuccess } from "@/src/components/commerce/feedback";
import { initialRefundAmountText } from "@/src/components/commerce/refund-return-model";
import { Callout } from "@/src/components/safety/callout";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { FormScreen } from "@/src/components/ui/form-screen";
import { QueryPending } from "@/src/components/ui/screen";
import { RefundProgress } from "@/src/components/commerce/refund-progress";
import { Rise } from "@/src/components/ui/rise";
import { DisplayNum, Eyebrow, Title } from "@/src/components/ui/typography";
import { useI18n } from "@/src/components/i18n/i18n";
import type { AcademorixMessageKey } from "@/src/types/message.type";
import { FormError, FormField } from "@/src/components/ui/form-field";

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
  // Set once, while rendering, the moment the order loads and only while the field is still
  // unset (guarded "adjust state during render", not an effect).
  const startAmount = initialRefundAmountText(amountText, o);
  if (startAmount !== null) setAmountText(startAmount);

  if (!o || amountText === null)
    return <QueryPending query={q} rows={3} title={t("mobile.queryState.title.refund")} />;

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
    <FormScreen glow={{ height: 220, testID: "refund.glow" }}>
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

      <FormField
        label={t("mobile.refund.amountLabel", { currency: o.currency })}
        required
        invalid={submitted && !!amountProblem}
        error={amountProblem}
        // The amount as the phone read it, before anything is sent (F58); the whole refundable amount
        // is the default hint while the field has no readable amount.
        description={
          amountMinor !== null
            ? t("mobile.refund.amountRead", { amount: amountStr })
            : t("mobile.refund.amountDefault")
        }
        replaceDescription
        value={amountText}
        onChangeText={setAmountText}
        accessibilityLabel={t("mobile.refund.amountA11y", {
          amount: formatMoney(o.refundable),
        })}
        inputProps={{ keyboardType: "decimal-pad" }}
      />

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

      <FormField
        label={t("mobile.refund.whatHappened")}
        required
        multiline
        rows={3}
        invalid={submitted && !note.trim()}
        value={note}
        onChangeText={setNote}
        placeholder={t("mobile.refund.notePlaceholder")}
        accessibilityLabel={t("mobile.refund.noteA11y")}
        inputProps={{ maxLength: 500 }}
      />

      <Callout tone="info" title={t("mobile.refund.approvalTitle")} icon={Clock}>
        {t("mobile.refund.approvalBody")}
      </Callout>

      {submitted && problem && problem !== amountProblem ? <FormError>{problem}</FormError> : null}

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
    </FormScreen>
  );
}
