import { useOrder, useRequestReturn } from "@academorix/api/react";
import {
  formatMoney,
  RETURN_REASONS,
  type OrderId,
  type OrderLineId,
  type ReturnReason,
  type ReturnResolution,
} from "@academorix/domain";
import { router, useLocalSearchParams } from "expo-router";
import { Button, Radio } from "heroui-native";
import { useToast } from "@/src/functions/toast.function";
import { RETURN_REASON_KEY } from "@/src/components/commerce/labels";
import { NumberStepper, RadioButtonGroup } from "heroui-native-pro";
import { CalendarClock } from "lucide-react-native";
import { useState } from "react";
import { Text, View } from "react-native";

import { ChoiceChip, ChoiceGroup } from "@/src/components/commerce/choice-chip";
import { toastFailure, toastSuccess } from "@/src/components/commerce/feedback";
import { defaultReturnLineId } from "@/src/components/commerce/refund-return-model";
import { Callout } from "@/src/components/safety/callout";
import { Empty } from "@/src/components/ui/empty";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { FormScreen } from "@/src/components/ui/form-screen";
import { MediaStage } from "@/src/components/ui/media-stage";
import { heroPressAnimation } from "@/src/components/ui/press";
import { Rise } from "@/src/components/ui/rise";
import { QueryPending } from "@/src/components/ui/screen";
import { Title } from "@/src/components/ui/typography";
import { shortDate } from "@/src/functions/format.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useReducedMotion } from "@/src/components/motion/motion";
import { FormError, FormField } from "@/src/components/ui/form-field";

const SIZES = ["XS", "S", "M", "L", "XL"] as const;

/**
 * Return or exchange kit (payer only) — only lines the server says are returnable
 * (`returnBlocker === null`, inside the window). Exchanges name the size wanted instead.
 * A native formSheet route.
 */
export default function RequestReturn() {
  const { t } = useI18n();
  const { orderId } = useLocalSearchParams<{ orderId: string }>();
  const q = useOrder((orderId ?? null) as OrderId | null);
  const request = useRequestReturn();
  const { toast } = useToast();
  const reduced = useReducedMotion();
  const [lineId, setLineId] = useState<OrderLineId | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [reason, setReason] = useState<ReturnReason | null>(null);
  const [resolution, setResolution] = useState<ReturnResolution>("refund");
  const [variant, setVariant] = useState("");
  const [note, setNote] = useState("");
  const [submitted, setSubmitted] = useState(false);

  const o = q.data;
  const kit = (o?.lines ?? []).filter((l) => l.kind === "kit");
  const returnable = kit.filter((l) => l.returnBlocker === null);
  // The first returnable line, chosen while rendering and only while none is chosen (guarded).
  const firstLine = defaultReturnLineId(lineId, returnable);
  if (firstLine) setLineId(firstLine);

  if (!o) return <QueryPending query={q} rows={3} title={t("mobile.queryState.title.return")} />;
  const line = returnable.find((l) => l.id === lineId) ?? null;

  const problem = !line
    ? t("mobile.return.problem.chooseItem")
    : !reason
      ? t("mobile.refund.problem.chooseReason")
      : resolution === "exchange" && !variant.trim()
        ? t("mobile.return.problem.chooseSize")
        : null;

  const submit = async () => {
    setSubmitted(true);
    if (problem || !line || !reason) return;
    try {
      await request.mutateAsync({
        orderId: o.id,
        lineId: line.id,
        quantity,
        reason,
        resolution,
        exchangeVariant: resolution === "exchange" ? variant.trim() : null,
        note: note.trim(),
      });
      toastSuccess(
        toast,
        resolution === "exchange"
          ? t("mobile.return.exchangeRequested")
          : t("mobile.return.returnRequested"),
        t("mobile.return.requestedBody"),
      );
      router.back();
    } catch (e) {
      toastFailure(toast, t("mobile.return.failed"), e);
    }
  };

  return (
    <FormScreen testID="return.sheet" glow={{ height: 220, testID: "return.glow" }}>
      <Rise index={0}>
        <View className="gap-1">
          <Title>{t("mobile.return.title")}</Title>
          <Text className="font-body text-sm text-muted">
            {t("mobile.return.subtitle", { number: o.number })}
          </Text>
        </View>
      </Rise>

      <Rise index={1} className="gap-2">
        <Text className="font-body-semibold text-sm text-foreground">
          {t("mobile.return.item")}
        </Text>
        {kit.length === 0 ? (
          <Empty compact pictogram="invoice" title={t("mobile.return.noKit")} />
        ) : (
          <RadioButtonGroup
            className="gap-2"
            accessibilityLabel={t("mobile.return.itemA11yGroup")}
            value={lineId ?? undefined}
            onValueChange={(v: string) => {
              const next = kit.find((k) => k.id === v);
              if (!next) return;
              void Haptics.selectionAsync();
              setLineId(next.id);
              setQuantity(1);
            }}
          >
            {kit.map((l) => {
              const disabled = l.returnBlocker !== null;
              return (
                <RadioButtonGroup.Item
                  key={l.id}
                  testID={`return.item.${l.id}`}
                  value={l.id}
                  isDisabled={disabled}
                  accessibilityLabel={t("mobile.return.itemA11y", {
                    description: l.description,
                    hasVariant: l.variant ? "yes" : "no",
                    variant: l.variant ?? "",
                    hasBlocker: disabled ? "yes" : "no",
                    blocker: l.returnBlocker ?? "",
                  })}
                  className="p-3"
                >
                  <RadioButtonGroup.ItemContent className="flex-1 flex-row gap-3">
                    <View className="w-14">
                      <MediaStage
                        ratio="1:1"
                        rounded
                        label={t("mobile.shop.pictureOf", { name: l.description })}
                      />
                    </View>
                    <View className="min-w-0 flex-1 gap-1">
                      <View className="flex-row items-center justify-between gap-2">
                        <Text className="flex-1 font-body-semibold text-sm text-foreground">
                          {l.description}
                        </Text>
                        <Text
                          className="font-body-medium text-sm text-foreground"
                          style={{ fontVariant: ["tabular-nums"] }}
                        >
                          {formatMoney(l.total)}
                        </Text>
                      </View>
                      <Text className="font-body text-xs text-muted">
                        {[
                          l.athleteName,
                          l.variant,
                          l.quantity > 1 ? t("mobile.return.bought", { count: l.quantity }) : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </Text>
                      <Text className="font-body text-xs text-muted">
                        {l.returnBlocker ??
                          (l.returnWindowEndsOn
                            ? t("mobile.return.returnBy", {
                                date: shortDate(l.returnWindowEndsOn),
                              })
                            : "")}
                      </Text>
                    </View>
                  </RadioButtonGroup.ItemContent>
                  <Radio />
                </RadioButtonGroup.Item>
              );
            })}
          </RadioButtonGroup>
        )}
      </Rise>

      {line && line.quantity > 1 ? (
        <Rise index={2}>
          <View className="flex-row items-center justify-between gap-3">
            <Text className="font-body-semibold text-sm text-foreground">
              {t("mobile.return.quantity")}
            </Text>
            <NumberStepper
              testID="return.quantity"
              value={quantity}
              onValueChange={setQuantity}
              minValue={1}
              maxValue={line.quantity}
            >
              <NumberStepper.DecrementButton
                testID="return.quantity.less"
                accessibilityLabel={t("mobile.return.oneFewer")}
              />
              <NumberStepper.Value
                className="font-body-semibold"
                accessibilityLabel={t("mobile.return.quantityA11y", { count: quantity })}
              />
              <NumberStepper.IncrementButton
                testID="return.quantity.more"
                accessibilityLabel={t("mobile.return.oneMore")}
              />
            </NumberStepper>
          </View>
        </Rise>
      ) : null}

      <Rise index={3} className="gap-5">
        <ChoiceGroup label={t("mobile.ui.reason.label")}>
          {RETURN_REASONS.map((r) => (
            <ChoiceChip
              key={r.code}
              testID={`return.reason.${r.code}`}
              label={t(RETURN_REASON_KEY[r.code])}
              selected={reason === r.code}
              onPress={() => setReason(r.code)}
            />
          ))}
        </ChoiceGroup>

        <ChoiceGroup label={t("mobile.return.whatWouldYouLike")}>
          <ChoiceChip
            testID="return.resolution.refund"
            label={t("mobile.labels.returnResolution.refund")}
            selected={resolution === "refund"}
            onPress={() => setResolution("refund")}
          />
          <ChoiceChip
            testID="return.resolution.exchange"
            label={t("mobile.return.exchangeForSize")}
            selected={resolution === "exchange"}
            onPress={() => setResolution("exchange")}
          />
        </ChoiceGroup>
      </Rise>

      {resolution === "exchange" ? (
        <View className="gap-2">
          <View
            className="flex-row flex-wrap gap-2"
            accessibilityRole="radiogroup"
            accessibilityLabel={t("mobile.return.size")}
          >
            {SIZES.map((s) => (
              <ChoiceChip
                key={s}
                testID={`return.size.${s}`}
                label={s}
                selected={variant === s}
                onPress={() => setVariant(s)}
              />
            ))}
          </View>
          <FormField
            label={t("mobile.return.sizeLabel")}
            required
            invalid={submitted && !variant.trim()}
            description={t("mobile.return.pickSize")}
            testID="return.size.input"
            value={variant}
            onChangeText={setVariant}
            placeholder={
              line?.variant
                ? t("mobile.return.currently", { variant: line.variant })
                : t("mobile.return.sizePlaceholder")
            }
            inputProps={{ maxLength: 30 }}
          />
        </View>
      ) : null}

      <Rise index={4} className="gap-5">
        <FormField
          label={t("mobile.return.noteOptional")}
          multiline
          rows={3}
          testID="return.note"
          value={note}
          onChangeText={setNote}
          placeholder={t("mobile.return.notePlaceholder")}
          inputProps={{ maxLength: 500 }}
        />

        {line?.returnWindowEndsOn ? (
          <Callout
            tone="info"
            title={t("mobile.return.returnBy", { date: shortDate(line.returnWindowEndsOn) })}
            icon={CalendarClock}
          >
            {t("mobile.return.calloutBody", { resolution })}
          </Callout>
        ) : null}

        {submitted && problem ? <FormError>{problem}</FormError> : null}

        <Button
          testID="return.submit"
          size="lg"
          animation={heroPressAnimation(reduced)}
          isDisabled={request.isPending || returnable.length === 0}
          onPress={() => void submit()}
          accessibilityLabel={
            resolution === "exchange"
              ? t("mobile.return.requestExchange")
              : t("mobile.return.requestReturn")
          }
        >
          {request.isPending ? <ButtonSpinner /> : null}
          <Button.Label className="font-body-semibold">
            {request.isPending
              ? t("common.sending")
              : resolution === "exchange"
                ? t("mobile.return.requestExchange")
                : t("mobile.return.requestReturn")}
          </Button.Label>
        </Button>
      </Rise>
    </FormScreen>
  );
}
