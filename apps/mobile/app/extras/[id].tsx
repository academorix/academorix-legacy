import type { FamilyExtra } from "@academorix/api";
import { useGiveExtraAuthorization, useMyExtras } from "@academorix/api/react";
import { formatMoney } from "@academorix/domain";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Button, FieldError, Input, Label, Switch, TextField } from "heroui-native";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { ChoiceChip, ChoiceGroup } from "@/components/commerce/choice-chip";
import { Pill } from "@/components/ui/pill";
import { heroPressAnimation } from "@/components/ui/press";
import { ProductLockup } from "@/components/ui/product-lockup";
import { Rise } from "@/components/ui/rise";
import { QueryPending } from "@/components/ui/screen";
import { Card } from "@/components/ui/section";
import { ToneGlow } from "@/components/ui/tone-glow";
import { DisplayNum, Eyebrow, Title } from "@/components/ui/typography";
import { shortDate } from "@/lib/format";
import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { useReducedMotion } from "@/lib/motion";
import { useToast } from "@/lib/toast";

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
        <QueryPending query={q} rows={3} />
      ) : extra ? (
        <AuthorizeForm extra={extra} />
      ) : (
        <Text testID="extras.gone" className="p-6 font-body text-muted">
          {t("mobile.extras.gone")}
        </Text>
      )}
    </>
  );
}

function AuthorizeForm({ extra }: { extra: FamilyExtra }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const reduced = useReducedMotion();
  const give = useGiveExtraAuthorization();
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
              {extra.athleteName}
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
            <TextField isInvalid={limitBad}>
              <Label className="font-body-semibold">{t("mobile.extras.limit")}</Label>
              <Input
                testID="extras.limit"
                accessibilityLabel={t("mobile.extras.limit")}
                keyboardType="number-pad"
                className="font-body"
                value={limitText}
                onChangeText={setLimitText}
              />
              {limitBad ? <FieldError>{t("mobile.extras.limitBad")}</FieldError> : null}
            </TextField>
          </View>
        ) : null}
        <View className="flex-row items-center justify-between gap-3">
          <Text className="min-w-0 flex-1 font-body text-sm text-foreground">
            {scope === "session"
              ? t("mobile.extras.consentSession", {
                  amount: price ?? t("mobile.extras.theirPrice"),
                })
              : t("mobile.extras.consentStanding")}
          </Text>
          <Switch
            testID="extras.agree"
            accessibilityLabel={t("mobile.extras.agree")}
            isSelected={agreed}
            onSelectedChange={setAgreed}
          />
        </View>
      </Rise>
      <Rise index={3} className="gap-3">
        <Button
          testID="extras.confirm"
          variant="primary"
          size="lg"
          animation={heroPressAnimation(reduced)}
          isDisabled={!agreed || limitBad || give.isPending}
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
                  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
                  toast.show({
                    variant: "danger",
                    label: t("mobile.extras.failed"),
                    description: e instanceof Error ? e.message : undefined,
                  });
                },
              },
            )
          }
        >
          <Button.Label>{t("mobile.extras.confirm")}</Button.Label>
        </Button>
        <Text className="font-body text-xs text-muted">{t("mobile.extras.nothingWithout")}</Text>
      </Rise>
      <ProductLockup product="pay" testID="extras.lockup" />
    </ScrollView>
  );
}
