import { useConsent } from "@academorix/analytics/native";
import * as Haptics from "@/lib/haptics";
import { router } from "expo-router";
import { Button, Switch } from "heroui-native";
import { ChartNoAxesColumn, ShieldCheck, Smartphone, type LucideIcon } from "lucide-react-native";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { Rise } from "@/components/ui/rise";
import { ToneGlow } from "@/components/ui/tone-glow";
import { Title } from "@/components/ui/typography";
import { analyticsProviderConfigured } from "@/lib/analytics";
import { useI18n } from "@/lib/i18n";
import { verticalScrollProps } from "@/lib/scroll";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";

const POINTS: {
  icon: LucideIcon;
  titleKey: AcademorixMessageKey;
  bodyKey: AcademorixMessageKey;
}[] = [
  {
    icon: ChartNoAxesColumn,
    titleKey: "mobile.consent.screensTitle",
    bodyKey: "mobile.consent.screensBody",
  },
  {
    icon: ShieldCheck,
    titleKey: "mobile.consent.childrenTitle",
    bodyKey: "mobile.consent.childrenBody",
  },
  {
    icon: Smartphone,
    titleKey: "mobile.consent.choiceTitle",
    bodyKey: "mobile.consent.choiceBody",
  },
];

/**
 * Native consent sheet for product analytics (PostHog). Nothing optional is sent until the
 * person chooses; "No thanks" is as prominent as "Allow". Session replay stays off on mobile.
 *
 * The look (mobile revamp B3, `MobileArrivalInvite` frames 5 to 7): the accent tone pool, each point
 * as a row on a tile, blocks arriving in order once. The choice itself is unchanged: nothing is
 * pre-chosen (the switch starts from what is already stored, off when nothing is), "Allow" and
 * "No thanks" are the same size, and each one goes through `useConsent` (`save` / `rejectAll`), which
 * stores the choice with its time and records `consent_updated`. The stored choice is local and
 * instant, so there is no separate "saving" state to draw.
 */
export default function ConsentSheet() {
  const { t } = useI18n();
  const { state, rejectAll, save } = useConsent();
  const [analytics, setAnalytics] = useState(state.status === "set" && state.choices.analytics);

  const done = (fn: () => void) => {
    fn();
    void Haptics.selectionAsync();
    router.back();
  };

  return (
    <View className="flex-1 bg-background">
      <ToneGlow testID="consent.glow" height={240} />
      <ScrollView
        {...verticalScrollProps()}
        contentContainerClassName="gap-6 px-5 pb-10 pt-8"
        testID="consent.screen"
      >
        <Rise index={0} className="gap-2">
          <Title>{t("mobile.consent.heading")}</Title>
          <Text className="font-body text-sm text-muted">{t("mobile.consent.intro")}</Text>
        </Rise>

        <Rise index={1}>
          <View className="gap-4 rounded-lg border border-border bg-surface p-4">
            {POINTS.map((p) => (
              <View
                key={p.titleKey}
                className="flex-row items-start gap-3"
                accessible
                accessibilityLabel={`${t(p.titleKey)}. ${t(p.bodyKey)}`}
              >
                <View className="size-10 items-center justify-center rounded-md bg-accent-soft">
                  <Icon as={p.icon} size={20} color="foreground" />
                </View>
                <View className="min-w-0 flex-1 gap-0.5">
                  <Text className="font-body-semibold text-base text-foreground">
                    {t(p.titleKey)}
                  </Text>
                  <Text className="font-body text-sm text-muted">{t(p.bodyKey)}</Text>
                </View>
              </View>
            ))}
          </View>
        </Rise>

        {state.status === "set" ? (
          <Rise index={2}>
            <View className="flex-row items-center justify-between gap-3 rounded-lg border border-border bg-surface p-4">
              <View className="flex-1">
                <Text className="font-body-medium text-sm text-foreground">
                  {t("mobile.consent.usageData")}
                </Text>
                <Text className="font-body text-xs text-muted">
                  {analyticsProviderConfigured
                    ? t("mobile.consent.sentToPosthog")
                    : t("mobile.consent.notConfigured")}
                </Text>
              </View>
              <Switch
                testID="consent.usageData"
                isSelected={analytics}
                onSelectedChange={setAnalytics}
                accessibilityLabel={t("mobile.consent.usageData")}
              />
            </View>
          </Rise>
        ) : null}

        <Rise index={3} className="gap-2">
          {state.status === "set" ? (
            <Button
              size="lg"
              testID="consent.save"
              onPress={() => done(() => save(analytics, false))}
              accessibilityLabel={t("mobile.consent.saveChoice")}
            >
              <Button.Label className="font-body-semibold">{t("mobile.consent.save")}</Button.Label>
            </Button>
          ) : (
            <>
              <Button
                size="lg"
                testID="consent.allow"
                onPress={() => done(() => save(true, false))}
                accessibilityLabel={t("mobile.consent.allowA11y")}
              >
                <Button.Label className="font-body-semibold">
                  {t("mobile.consent.allow")}
                </Button.Label>
              </Button>
              <Button
                size="lg"
                variant="secondary"
                testID="consent.decline"
                onPress={() => done(rejectAll)}
                accessibilityLabel={t("mobile.consent.decline")}
              >
                <Button.Label className="font-body-semibold">
                  {t("mobile.consent.decline")}
                </Button.Label>
              </Button>
            </>
          )}
        </Rise>
      </ScrollView>
    </View>
  );
}
