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
import { Button, Description, FieldError, Input, Label, TextArea, TextField } from "heroui-native";
import { useToast } from "@/lib/toast";
import { RETURN_REASON_KEY } from "@/components/commerce/labels";
import { NumberStepper } from "heroui-native-pro";
import { CalendarClock, Check } from "lucide-react-native";
import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from "react-native";

import { ChoiceChip, ChoiceGroup } from "@/components/commerce/choice-chip";
import { toastFailure, toastSuccess } from "@/components/commerce/feedback";
import { Callout } from "@/components/safety/callout";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Icon } from "@/components/ui/icon";
import { MediaStage } from "@/components/ui/media-stage";
import { PressableScale, heroPressAnimation } from "@/components/ui/press";
import { Rise } from "@/components/ui/rise";
import { QueryPending } from "@/components/ui/screen";
import { ToneGlow } from "@/components/ui/tone-glow";
import { Title } from "@/components/ui/typography";
import { shortDate } from "@/lib/format";
import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { useReducedMotion } from "@/lib/motion";
import { verticalScrollProps } from "@/lib/scroll";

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
  useEffect(() => {
    if (!lineId && returnable[0]) setLineId(returnable[0].id);
  }, [lineId, returnable]);

  if (!o) return <QueryPending query={q} rows={3} />;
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
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      className="flex-1"
    >
      <ScrollView
        testID="return.sheet"
        {...verticalScrollProps()}
        contentContainerClassName="gap-5 px-5 pb-10 pt-6"
        keyboardShouldPersistTaps="handled"
      >
        <ToneGlow testID="return.glow" height={220} />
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
            <Text className="font-body text-sm text-muted">{t("mobile.return.noKit")}</Text>
          ) : (
            <View
              className="gap-2"
              accessibilityRole="radiogroup"
              accessibilityLabel={t("mobile.return.itemA11yGroup")}
            >
              {kit.map((l) => {
                const selected = l.id === lineId;
                const disabled = l.returnBlocker !== null;
                return (
                  <PressableScale
                    key={l.id}
                    testID={`return.item.${l.id}`}
                    accessibilityRole="radio"
                    accessibilityState={{ selected, checked: selected, disabled }}
                    accessibilityLabel={t("mobile.return.itemA11y", {
                      description: l.description,
                      hasVariant: l.variant ? "yes" : "no",
                      variant: l.variant ?? "",
                      hasBlocker: disabled ? "yes" : "no",
                      blocker: l.returnBlocker ?? "",
                    })}
                    disabled={disabled}
                    onPress={() => {
                      void Haptics.selectionAsync();
                      setLineId(l.id);
                      setQuantity(1);
                    }}
                    className={`flex-row gap-3 rounded-md border p-3 ${
                      selected ? "border-accent bg-surface-secondary" : "border-border bg-surface"
                    }`}
                  >
                    <View className="w-14">
                      <MediaStage
                        ratio="1:1"
                        rounded
                        label={t("mobile.shop.pictureOf", { name: l.description })}
                      />
                    </View>
                    <View className="min-w-0 flex-1 gap-1">
                      <View className="flex-row items-center justify-between gap-2">
                        {selected ? <Icon as={Check} size={16} strokeWidth={2.5} /> : null}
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
                  </PressableScale>
                );
              })}
            </View>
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
            <TextField isRequired isInvalid={submitted && !variant.trim()}>
              <Label>{t("mobile.return.sizeLabel")}</Label>
              <Input
                testID="return.size.input"
                value={variant}
                onChangeText={setVariant}
                placeholder={
                  line?.variant
                    ? t("mobile.return.currently", { variant: line.variant })
                    : t("mobile.return.sizePlaceholder")
                }
                maxLength={30}
              />
              <Description>{t("mobile.return.pickSize")}</Description>
            </TextField>
          </View>
        ) : null}

        <Rise index={4} className="gap-5">
          <TextField>
            <Label>{t("mobile.return.noteOptional")}</Label>
            <TextArea
              testID="return.note"
              value={note}
              onChangeText={setNote}
              placeholder={t("mobile.return.notePlaceholder")}
              numberOfLines={3}
              maxLength={500}
            />
          </TextField>

          {line?.returnWindowEndsOn ? (
            <Callout
              tone="info"
              title={t("mobile.return.returnBy", { date: shortDate(line.returnWindowEndsOn) })}
              icon={CalendarClock}
            >
              {t("mobile.return.calloutBody", { resolution })}
            </Callout>
          ) : null}

          {submitted && problem ? (
            <TextField isInvalid>
              <FieldError>{problem}</FieldError>
            </TextField>
          ) : null}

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
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
