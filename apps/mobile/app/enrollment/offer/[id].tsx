import { isApiError } from "@academorix/api";
import { useFamilyEnrollment, useRespondOffer } from "@academorix/api/react";
import type { OfferId } from "@academorix/domain";
import * as Haptics from "@/lib/haptics";
import { router, useLocalSearchParams } from "expo-router";
import { Button, Label, TextArea, TextField } from "heroui-native";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { useToast } from "@/lib/toast";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Pill } from "@/components/ui/pill";
import { QueryPending } from "@/components/ui/screen";
import { Card } from "@/components/ui/section";
import { DataNum, Title } from "@/components/ui/typography";
import { formatDate } from "@/lib/format";
import { countdownLabel } from "@/components/enrollment/offer-card";
import { useI18n } from "@/lib/i18n";
import { usePriceText } from "@/lib/price";
import { verticalScrollProps } from "@/lib/scroll";

/**
 * Answer a place offer (a native formSheet). Accepting places the child and issues the first
 * invoice — paying it confirms the place, so the sheet goes straight to the pay sheet.
 * Declining frees the place for the next family; a short reason is optional.
 */
export default function OfferSheet() {
  const { t } = useI18n();
  const priceText = usePriceText();
  const { id } = useLocalSearchParams<{ id: OfferId }>();
  const q = useFamilyEnrollment();
  const respond = useRespondOffer();
  const { toast } = useToast();
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  const o = q.data?.offers.find((x) => x.id === id);

  if (q.isPending) return <QueryPending query={q} rows={3} />;
  if (!o)
    return (
      <View className="gap-2 px-5 pt-6">
        <Title>{t("mobile.enrollment.offer.title")}</Title>
        <Text className="font-body text-sm text-muted">
          {t("mobile.enrollment.offer.unavailable")}
        </Text>
      </View>
    );

  const answer = async (accept: boolean) => {
    try {
      const r = await respond.mutateAsync({
        offerId: o.id as OfferId,
        accept,
        reason: accept ? undefined : reason.trim() || undefined,
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      if (accept && r.payLink) {
        toast.show({
          variant: "success",
          label: t("mobile.enrollment.offer.placeOn", {
            child: o.child.firstName,
            team: o.teamName,
          }),
          description: t("mobile.enrollment.offer.payFirst"),
        });
        router.replace(`/pay/${r.payLink.invoiceId}`);
      } else {
        toast.show({
          variant: "default",
          label: accept
            ? t("mobile.enrollment.offer.accepted")
            : t("mobile.enrollment.offer.declined"),
        });
        router.back();
      }
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      toast.show({
        variant: "danger",
        label: t("mobile.enrollment.offer.sendFailed"),
        description: isApiError(e) ? e.message : t("mobile.enrollment.offer.tryAgain"),
      });
    }
  };

  const open = o.state === "sent" && o.can.respond;
  return (
    <ScrollView
      {...verticalScrollProps()}
      contentContainerClassName="gap-4 px-5 pb-10 pt-6"
      keyboardShouldPersistTaps="handled"
    >
      <View className="gap-1">
        <Title>{t("mobile.enrollment.offer.placeFor", { child: o.child.firstName })}</Title>
        <Text className="font-body text-sm text-muted">{o.teamName}</Text>
      </View>
      <Card className="gap-2">
        {o.countdown ? (
          <View className="flex-row items-baseline gap-1.5">
            <DataNum className="text-2xl">{countdownLabel(t, o.countdown)}</DataNum>
            <Text className="font-body text-sm text-muted">
              {t("mobile.enrollment.offer.leftToAnswer")}
            </Text>
          </View>
        ) : (
          <Pill
            label={
              o.state === "expired"
                ? t("mobile.enrollment.offer.expired")
                : t("mobile.enrollment.offer.answered")
            }
            tone={o.state === "expired" ? "danger" : "neutral"}
          />
        )}
        {o.countdown?.urgent ? (
          <Pill label={t("mobile.enrollment.offer.lastDay")} tone="warning" />
        ) : null}
        <Text className="font-body text-sm text-muted">
          {t("mobile.enrollment.offer.answerBy", {
            date: formatDate(new Date(o.expiresAt), {
              dateStyle: "medium",
              timeStyle: "short",
            }),
          })}
        </Text>
        {o.plan ? (
          <Text className="font-body text-sm text-foreground">
            {t("mobile.enrollment.offer.membership", {
              plan: o.plan.name,
              price: priceText(o.plan.price),
            })}
          </Text>
        ) : null}
      </Card>
      {open && !declining ? (
        <View className="gap-2">
          <Button size="lg" isDisabled={respond.isPending} onPress={() => void answer(true)}>
            {respond.isPending ? <ButtonSpinner /> : null}
            <Button.Label className="font-body-semibold">
              {t("mobile.enrollment.offer.accept")}
            </Button.Label>
          </Button>
          <Button
            size="lg"
            variant="tertiary"
            isDisabled={respond.isPending}
            onPress={() => setDeclining(true)}
          >
            <Button.Label>{t("mobile.enrollment.offer.decline")}</Button.Label>
          </Button>
        </View>
      ) : null}
      {open && declining ? (
        <View className="gap-3">
          <TextField>
            <Label>{t("mobile.enrollment.offer.reason")}</Label>
            <TextArea
              value={reason}
              onChangeText={setReason}
              placeholder={t("mobile.enrollment.offer.reasonPlaceholder")}
              numberOfLines={3}
              maxLength={500}
            />
          </TextField>
          <Button
            size="lg"
            variant="danger"
            isDisabled={respond.isPending}
            onPress={() => void answer(false)}
          >
            {respond.isPending ? <ButtonSpinner /> : null}
            <Button.Label>{t("mobile.enrollment.offer.declinePlace")}</Button.Label>
          </Button>
          <Button variant="ghost" onPress={() => setDeclining(false)}>
            <Button.Label>{t("mobile.enrollment.offer.back")}</Button.Label>
          </Button>
        </View>
      ) : null}
    </ScrollView>
  );
}
