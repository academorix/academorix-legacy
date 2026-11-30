import { useFamilyEnrollment, useRespondOffer } from "@academorix/api/react";
import { formatMoney, type OfferId } from "@academorix/domain";
import * as Haptics from "@/src/functions/haptics.function";
import { router, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { SearchX } from "lucide-react-native";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { useToast } from "@/src/functions/toast.function";
import { toastFailure } from "@/src/components/commerce/feedback";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { Empty } from "@/src/components/ui/empty";
import { HeroPoster } from "@/src/components/ui/hero-poster";
import { Pill } from "@/src/components/ui/pill";
import { heroPressAnimation } from "@/src/components/ui/press";
import { ProductLockup } from "@/src/components/ui/product-lockup";
import { Rise } from "@/src/components/ui/rise";
import { QueryPending, usePullRefresh } from "@/src/components/ui/screen";
import { Card } from "@/src/components/ui/section";
import { Face } from "@/src/components/ui/staff-avatar";
import { SuccessTick } from "@/src/components/ui/success-tick";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { DataNum } from "@/src/components/ui/typography";
import { formatDate } from "@/src/functions/format.function";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { offerInvoiceKey } from "@/src/components/enrollment/offer-pay-model";
import { useOfferInvoice } from "@/src/components/enrollment/use-offer-invoice";
import { useI18n } from "@/src/components/i18n/i18n";
import { useReducedMotion } from "@/src/components/motion/motion";
import { usePriceText } from "@/src/functions/price.function";
import { FormField } from "@/src/components/ui/form-field";

/**
 * Answer a place offer (a native formSheet). Accepting places the child and issues the first
 * invoice — paying it confirms the place, so the sheet goes straight to the pay sheet.
 * Declining frees the place for the next family; a short reason is optional.
 * The team's tone pool and a poster open the sheet. An answered offer reads as its own state:
 * an accepted one shows the drawn tick, the first invoice (plain integer money, never animated)
 * and the way to pay it, with the "Pay by Academorix" lockup once.
 */
export default function OfferSheet() {
  const { t } = useI18n();
  const priceText = usePriceText();
  const { id } = useLocalSearchParams<{ id: OfferId }>();
  const q = useFamilyEnrollment();
  const respond = useRespondOffer();
  const reduced = useReducedMotion();
  const { toast } = useToast();
  const online = useIsOnline();
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  const o = q.data?.offers.find((x) => x.id === id);
  const refresh = usePullRefresh(() => q.refetch());
  // The amount and the paid state are the live invoice's; the offer's own amount is a snapshot.
  const invoice = useOfferInvoice(o?.payLink ?? null);

  // A failed or offline read is its own state (retry), never "no longer available".
  if (q.data === undefined)
    return <QueryPending query={q} rows={3} title={t("mobile.queryState.title.enrollment")} />;
  if (!o)
    return (
      <Empty
        compact
        testID="offer.gone"
        icon={SearchX}
        title={t("mobile.enrollment.offer.title")}
        description={t("mobile.enrollment.offer.unavailable")}
        actionLabel={t("mobile.queryState.back")}
        actionTestID="offer.goneBack"
        onAction={() => (router.canGoBack() ? router.back() : router.replace("/"))}
      />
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
      toastFailure(toast, t("mobile.enrollment.offer.sendFailed"), e, {
        fallback: t("mobile.enrollment.offer.tryAgain"),
      });
    }
  };

  const open = o.state === "sent" && o.can.respond;
  const pay = o.payLink && invoice?.payable ? o.payLink : null;
  const name = `${o.child.firstName} ${o.child.lastName}`.trim();
  return (
    <ScrollView
      {...refresh}
      testID="offer.sheet"
      contentContainerClassName="gap-4 px-5 pb-10 pt-6"
      keyboardShouldPersistTaps="handled"
    >
      <ToneGlow testID="offer.glow" programme={o.sportKey} height={240} />
      <HeroPoster
        testID="offer.poster"
        index={0}
        programme={o.sportKey}
        eyebrow={o.teamName}
        title={t("mobile.enrollment.offer.placeFor", { child: o.child.firstName })}
      />
      {o.state === "accepted" ? (
        <Rise index={1}>
          <Card className="gap-3">
            <View className="flex-row items-center gap-3">
              <SuccessTick
                size={48}
                label={t("mobile.enrollment.offer.accepted")}
                testID="offer.acceptedTick"
              />
              <View className="min-w-0 flex-1 gap-0.5">
                <Text className="font-heading-semibold text-lg text-foreground">
                  {t("mobile.enrollment.offer.accepted")}
                </Text>
                {pay ? (
                  <Text className="font-body text-sm text-muted">
                    {t("mobile.enrollment.offer.payFirst")}
                  </Text>
                ) : null}
              </View>
            </View>
            {o.payLink && invoice ? (
              <Text
                testID="offer.invoice"
                className="font-body text-sm text-foreground"
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.75}
              >
                {t(offerInvoiceKey(invoice), {
                  number: invoice.number,
                  amount: invoice.amount ? formatMoney(invoice.amount) : "",
                })}
              </Text>
            ) : null}
          </Card>
        </Rise>
      ) : null}
      <Rise index={o.state === "accepted" ? 2 : 1}>
        <Card className="gap-3">
          <View className="flex-row items-center gap-3">
            <Face
              kind="athlete"
              size="sm"
              firstName={o.child.firstName}
              lastName={o.child.lastName}
              seed={o.athleteId ?? o.id}
              sportKey={o.sportKey}
            />
            <View className="min-w-0 flex-1">
              <Text className="font-body-semibold text-base text-foreground">{name}</Text>
              <Text className="font-body text-sm text-muted">{o.teamName}</Text>
            </View>
          </View>
          {o.countdown ? (
            <View className="flex-row items-baseline gap-1.5">
              <DataNum className="text-2xl">{o.countdown.label}</DataNum>
              <Text className="font-body text-sm text-muted">
                {t("mobile.enrollment.offer.leftToAnswer")}
              </Text>
            </View>
          ) : o.state !== "accepted" ? (
            <View className="flex-row">
              <Pill
                label={
                  o.state === "expired"
                    ? t("mobile.enrollment.offer.expired")
                    : t("mobile.enrollment.offer.answered")
                }
                tone={o.state === "expired" ? "danger" : "neutral"}
              />
            </View>
          ) : null}
          {o.countdown?.urgent ? (
            <View className="flex-row">
              <Pill label={t("mobile.enrollment.offer.lastDay")} tone="warning" />
            </View>
          ) : null}
          {o.state !== "accepted" ? (
            <Text className="font-body text-sm text-muted">
              {t("mobile.enrollment.offer.answerBy", {
                date: formatDate(new Date(o.expiresAt), {
                  dateStyle: "medium",
                  timeStyle: "short",
                }),
              })}
            </Text>
          ) : null}
          {o.plan ? (
            <Text className="font-body text-sm text-foreground">
              {t("mobile.enrollment.offer.membership", {
                plan: o.plan.name,
                price: priceText(o.plan.price),
              })}
            </Text>
          ) : null}
        </Card>
      </Rise>
      {pay ? (
        <Rise index={3} className="gap-2">
          <Button
            testID="offer.pay"
            size="lg"
            animation={heroPressAnimation(reduced)}
            accessibilityLabel={t("mobile.enrollment.offer.payA11y", { name: o.child.firstName })}
            onPress={() => router.replace(`/pay/${pay.invoiceId}`)}
          >
            <Button.Label className="font-body-semibold">
              {invoice?.amount
                ? t("mobile.invoice.pay", { amount: formatMoney(invoice.amount) })
                : t("mobile.invoice.payInvoice")}
            </Button.Label>
          </Button>
        </Rise>
      ) : null}
      {open && !declining ? (
        <Rise index={2} className="gap-2">
          <Button
            testID="offer.accept"
            size="lg"
            animation={heroPressAnimation(reduced)}
            accessibilityLabel={t("mobile.enrollment.offer.accept")}
            isDisabled={respond.isPending || !online}
            onPress={() => void answer(true)}
          >
            {respond.isPending ? <ButtonSpinner /> : null}
            <Button.Label className="font-body-semibold">
              {t("mobile.enrollment.offer.accept")}
            </Button.Label>
          </Button>
          <Button
            testID="offer.decline"
            size="lg"
            variant="secondary"
            accessibilityLabel={t("mobile.enrollment.offer.decline")}
            isDisabled={respond.isPending}
            onPress={() => setDeclining(true)}
          >
            <Button.Label>{t("mobile.enrollment.offer.decline")}</Button.Label>
          </Button>
          {!online ? (
            <Text testID="offer.offline" className="font-body text-sm text-muted">
              {t("mobile.offline.needsConnection")}
            </Text>
          ) : null}
        </Rise>
      ) : null}
      {open && declining ? (
        <Rise index={0} className="gap-3">
          <FormField
            label={t("mobile.enrollment.offer.reason")}
            multiline
            rows={3}
            testID="offer.reason"
            value={reason}
            onChangeText={setReason}
            placeholder={t("mobile.enrollment.offer.reasonPlaceholder")}
            inputProps={{ maxLength: 500 }}
          />
          <Button
            testID="offer.declineConfirm"
            size="lg"
            variant="danger"
            accessibilityLabel={t("mobile.enrollment.offer.declinePlace")}
            isDisabled={respond.isPending || !online}
            onPress={() => void answer(false)}
          >
            {respond.isPending ? <ButtonSpinner /> : null}
            <Button.Label>{t("mobile.enrollment.offer.declinePlace")}</Button.Label>
          </Button>
          {!online ? (
            <Text testID="offer.offline" className="font-body text-sm text-muted">
              {t("mobile.offline.needsConnection")}
            </Text>
          ) : null}
          <Button
            testID="offer.declineBack"
            variant="ghost"
            accessibilityLabel={t("mobile.enrollment.offer.back")}
            onPress={() => setDeclining(false)}
          >
            <Button.Label>{t("mobile.enrollment.offer.back")}</Button.Label>
          </Button>
        </Rise>
      ) : null}
      {o.payLink ? <ProductLockup product="pay" testID="offer.lockup" /> : null}
    </ScrollView>
  );
}
