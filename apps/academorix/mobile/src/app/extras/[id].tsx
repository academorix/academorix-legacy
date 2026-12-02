import type { FamilyExtra } from "@academorix/api";
import { useGiveExtraAuthorization, useMyExtras } from "@academorix/api/react";
import { formatMoney } from "@academorix/domain";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { SearchX } from "lucide-react-native";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { ChoiceChip, ChoiceGroup } from "@/src/components/commerce/choice-chip";
import { toastFailure } from "@/src/components/commerce/feedback";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { Empty } from "@/src/components/ui/empty";
import { Pill } from "@/src/components/ui/pill";
import { heroPressAnimation } from "@/src/components/ui/press";
import { ProductLockup } from "@/src/components/ui/product-lockup";
import { Rise } from "@/src/components/ui/rise";
import { QueryPending } from "@/src/components/ui/screen";
import { Card } from "@/src/components/ui/section";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { DisplayNum, Eyebrow, Title } from "@/src/components/ui/typography";
import { SwitchRow } from "@/src/components/ui/switch-row";
import { shortDate } from "@/src/functions/format.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { useI18n, useTn } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";
import { useReducedMotion } from "@/src/components/motion/motion";
import { useToast } from "@/src/functions/toast.function";
import { FormField } from "@/src/components/ui/form-field";

/*
 * Spec 058 E.25 — the extra-session authorization sheet (a formSheet route, opened from the
 * `extra_session_approval` notification or the wallet). A session was attended with nothing left
 * to pay for it; nothing is charged until the paying parent agrees here (AC-02). The choices are
 * this session only, or a standing agreement for later extras with an optional monthly limit.
 * The consent text version is recorded with the agreement; the server checks it covers the
 * session and invoices it at once (or the academy prices it first when it has no rate).
 * A tone pool opens the sheet, the blocks rise in order, the price is plain integer money (never
 * animated), Agree and pay is the one accent action and the "Pay by Academorix" lockup closes it.
 */

/** The consent text below, versioned: a change of wording is a new version. */
const CONSENT_VERSION = "extras-2026-11";

export default function ExtraAuthorizationRoute() {
  const { t } = useI18n();
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useMyExtras();
  const extra = q.data?.find((x) => x.id === id) ?? null;
  return (
    <>
      <Stack.Screen
        options={{
          title: t("mobile.extras.title"),
          presentation: "formSheet",
          sheetAllowedDetents: [0.75, 1],
          sheetGrabberVisible: true,
          headerShown: false,
        }}
      />
      {!q.data ? (
        <QueryPending query={q} rows={3} title={t("mobile.queryState.title.extras")} />
      ) : extra ? (
        <AuthorizeForm extra={extra} />
      ) : (
        <Empty
          compact
          testID="extras.gone"
          icon={SearchX}
          title={t("mobile.extras.title")}
          description={t("mobile.extras.gone")}
          actionLabel={t("mobile.queryState.back")}
          actionTestID="extras.goneBack"
          onAction={() => (router.canGoBack() ? router.back() : router.replace("/"))}
        />
      )}
    </>
  );
}

function AuthorizeForm({ extra }: { extra: FamilyExtra }) {
  const { t } = useI18n();
  const tn = useTn();
  const { toast } = useToast();
  const reduced = useReducedMotion();
  const give = useGiveExtraAuthorization();
  const online = useIsOnline();
  const [scope, setScope] = useState<"session" | "standing">("session");
  const [limitText, setLimitText] = useState("");
  const [agreed, setAgreed] = useState(false);
  const price = extra.amount ? formatMoney(extra.amount) : null;
  const limit = limitText.trim() ? Number(limitText.trim()) : null;
  const limitBad = limit !== null && (!Number.isInteger(limit) || limit < 1 || limit > 31);

  if (!extra.needsAuthorization)
    return (
      <View testID="extras.done" className="gap-3 p-6">
        <ToneGlow height={200} />
        <Rise index={0} className="gap-3">
          <Title>{t("mobile.extras.title")}</Title>
          <Text className="font-body text-sm text-muted">{t("mobile.extras.alreadyDone")}</Text>
          <Button
            testID="extras.close"
            variant="secondary"
            className="min-h-11"
            accessibilityLabel={t("mobile.extras.close")}
            onPress={() => router.back()}
          >
            <Button.Label>{t("mobile.extras.close")}</Button.Label>
          </Button>
        </Rise>
      </View>
    );

  return (
    <ScrollView
      testID="extras.sheet"
      contentContainerClassName="gap-4 p-6 pb-10"
      keyboardShouldPersistTaps="handled"
    >
      <ToneGlow testID="extras.glow" height={240} />
      <Rise index={0}>
        <Title>{t("mobile.extras.title")}</Title>
      </Rise>
      <Rise index={1}>
        <Card className="gap-3">
          <View className="flex-row items-center justify-between gap-3">
            <Text className="min-w-0 flex-1 font-body-semibold text-base text-foreground">
              {memberText(extra.athleteName)}
            </Text>
            <Pill label={t("mobile.extras.waiting")} tone="warning" />
          </View>
          <Text className="font-body text-sm text-foreground">
            {t("mobile.extras.attended", { date: shortDate(extra.attendedOn) })}
          </Text>
          {price ? (
            <View className="gap-1">
              <Eyebrow>{t("mobile.extras.priceLabel")}</Eyebrow>
              <DisplayNum testID="extras.price" className="text-4xl leading-[40px]">
                {price}
              </DisplayNum>
            </View>
          ) : (
            <Text className="font-body text-sm text-foreground">
              {t("mobile.extras.priceLater")}
            </Text>
          )}
        </Card>
      </Rise>
      <Rise index={2} className="gap-4">
        <ChoiceGroup label={t("mobile.extras.scope")}>
          <ChoiceChip
            testID="extras.scopeSession"
            label={t("mobile.extras.scopeSession")}
            selected={scope === "session"}
            onPress={() => setScope("session")}
          />
          <ChoiceChip
            testID="extras.scopeStanding"
            label={t("mobile.extras.scopeStanding")}
            selected={scope === "standing"}
            onPress={() => setScope("standing")}
          />
        </ChoiceGroup>
        {scope === "standing" ? (
          <View className="gap-2">
            <Text className="font-body text-sm text-muted">{t("mobile.extras.standingHelp")}</Text>
            <FormField
              label={t("mobile.extras.limit")}
              labelClassName="font-body-semibold"
              invalid={limitBad}
              error={t("mobile.extras.limitBad")}
              testID="extras.limit"
              accessibilityLabel={t("mobile.extras.limit")}
              inputClassName="font-body"
              value={limitText}
              onChangeText={setLimitText}
              inputProps={{ keyboardType: "number-pad" }}
            />
          </View>
        ) : null}
        <SwitchRow
          variant="plain"
          titleClassName="min-w-0 font-body text-sm text-foreground"
          title={
            scope === "session"
              ? tn("mobile.extras.consentSession", {
                  amount: price ?? t("mobile.extras.theirPrice"),
                })
              : tn("mobile.extras.consentStanding")
          }
          switchTestID="extras.agree"
          accessibilityLabel={t("mobile.extras.agree")}
          selected={agreed}
          onSelectedChange={setAgreed}
        />
      </Rise>
      <Rise index={3} className="gap-3">
        <Button
          testID="extras.confirm"
          variant="primary"
          size="lg"
          animation={heroPressAnimation(reduced)}
          isDisabled={!agreed || limitBad || give.isPending || !online}
          accessibilityLabel={t("mobile.extras.confirm")}
          onPress={() =>
            give.mutate(
              {
                athleteId: extra.athleteId,
                scope,
                eventId: scope === "session" ? extra.sessionId : null,
                maxPerMonth: scope === "standing" ? limit : null,
                consentVersion: CONSENT_VERSION,
                extraId: extra.id,
              },
              {
                onSuccess: () => {
                  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                  toast.show({ variant: "success", label: t("mobile.extras.done") });
                  router.back();
                },
                onError: (e) => {
                  toastFailure(toast, t("mobile.extras.failed"), e);
                },
              },
            )
          }
        >
          {give.isPending ? <ButtonSpinner /> : null}
          <Button.Label>{t("mobile.extras.confirm")}</Button.Label>
        </Button>
        {!online ? (
          <Text testID="extras.offline" className="font-body text-sm text-muted">
            {t("mobile.offline.payNeedsConnection")}
          </Text>
        ) : null}
        <Text className="font-body text-xs text-muted">{tn("mobile.extras.nothingWithout")}</Text>
      </Rise>
      <ProductLockup product="pay" testID="extras.lockup" />
    </ScrollView>
  );
}
