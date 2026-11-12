import type { FamilyExtra } from "@academorix/api";
import { useGiveExtraAuthorization, useMyExtras } from "@academorix/api/react";
import { formatMoney } from "@academorix/domain";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Button, Switch } from "heroui-native";
import { useState } from "react";
import { ScrollView, Text, TextInput, View } from "react-native";

import { ChoiceChip, ChoiceGroup } from "@/components/commerce/choice-chip";
import { Pill } from "@/components/ui/pill";
import { QueryPending } from "@/components/ui/screen";
import { Card } from "@/components/ui/section";
import { shortDate } from "@/lib/format";
import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { useToast } from "@/lib/toast";

/*
 * Spec 058 E.25 — the extra-session authorization sheet (a formSheet route, opened from the
 * `extra_session_approval` notification or the wallet). A session was attended with nothing left
 * to pay for it; nothing is charged until the paying parent agrees here (AC-02). The choices are
 * this session only, or a standing agreement for later extras with an optional monthly limit.
 * The consent text version is recorded with the agreement; the server checks it covers the
 * session and invoices it at once (or the academy prices it first when it has no rate).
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
        <Text className="p-6 font-body text-muted">{t("mobile.extras.gone")}</Text>
      )}
    </>
  );
}

function AuthorizeForm({ extra }: { extra: FamilyExtra }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const give = useGiveExtraAuthorization();
  const [scope, setScope] = useState<"session" | "standing">("session");
  const [limitText, setLimitText] = useState("");
  const [agreed, setAgreed] = useState(false);
  const price = extra.amount ? formatMoney(extra.amount) : null;
  const limit = limitText.trim() ? Number(limitText.trim()) : null;
  const limitBad = limit !== null && (!Number.isInteger(limit) || limit < 1 || limit > 31);

  if (!extra.needsAuthorization)
    return (
      <View className="gap-3 p-6">
        <Text className="font-heading-semibold text-xl text-foreground">
          {t("mobile.extras.title")}
        </Text>
        <Text className="font-body text-sm text-muted">{t("mobile.extras.alreadyDone")}</Text>
        <Button variant="secondary" onPress={() => router.back()}>
          <Button.Label>{t("mobile.extras.close")}</Button.Label>
        </Button>
      </View>
    );

  return (
    <ScrollView contentContainerClassName="gap-4 p-6 pb-10">
      <Text className="font-heading-semibold text-xl text-foreground">
        {t("mobile.extras.title")}
      </Text>
      <Card className="gap-2">
        <View className="flex-row items-center justify-between gap-3">
          <Text className="flex-1 font-body-semibold text-base text-foreground">
            {extra.athleteName}
          </Text>
          <Pill label={t("mobile.extras.waiting")} tone="warning" />
        </View>
        <Text className="font-body text-sm text-foreground">
          {t("mobile.extras.attended", { date: shortDate(extra.attendedOn) })}
        </Text>
        <Text className="font-body text-sm text-foreground">
          {price ? t("mobile.extras.price", { amount: price }) : t("mobile.extras.priceLater")}
        </Text>
      </Card>
      <ChoiceGroup label={t("mobile.extras.scope")}>
        <ChoiceChip
          label={t("mobile.extras.scopeSession")}
          selected={scope === "session"}
          onPress={() => setScope("session")}
        />
        <ChoiceChip
          label={t("mobile.extras.scopeStanding")}
          selected={scope === "standing"}
          onPress={() => setScope("standing")}
        />
      </ChoiceGroup>
      {scope === "standing" ? (
        <View className="gap-2">
          <Text className="font-body text-sm text-muted">{t("mobile.extras.standingHelp")}</Text>
          <TextInput
            accessibilityLabel={t("mobile.extras.limit")}
            keyboardType="number-pad"
            className="rounded-xl border border-border px-3 py-2 font-body text-base text-foreground"
            placeholder={t("mobile.extras.limit")}
            value={limitText}
            onChangeText={setLimitText}
          />
          {limitBad ? (
            <Text className="font-body text-xs text-danger" accessibilityRole="alert">
              {t("mobile.extras.limitBad")}
            </Text>
          ) : null}
        </View>
      ) : null}
      <View className="flex-row items-center justify-between gap-3">
        <Text className="flex-1 font-body text-sm text-foreground">
          {scope === "session"
            ? t("mobile.extras.consentSession", { amount: price ?? t("mobile.extras.theirPrice") })
            : t("mobile.extras.consentStanding")}
        </Text>
        <Switch
          accessibilityLabel={t("mobile.extras.agree")}
          isSelected={agreed}
          onSelectedChange={setAgreed}
        />
      </View>
      <Button
        variant="primary"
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
    </ScrollView>
  );
}
