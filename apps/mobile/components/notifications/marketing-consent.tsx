import { isApiError, type ConsentChannelState } from "@academorix/api";
import { useMyMarketingConsent, useSetMyMarketingConsent } from "@academorix/api/react";
import { useTrack } from "@academorix/analytics/native";
import * as Haptics from "@/lib/haptics";
import { ListGroup, Switch } from "heroui-native";
import { Text, View } from "react-native";

import { useToast } from "@/lib/toast";
import { Eyebrow } from "@/components/ui/typography";
import { formatDate } from "@/lib/format";
import { useI18n } from "@/lib/i18n";

/**
 * Marketing consent (spec 048, 6.6): the signed-in guardian / adult athlete's own opt-in per
 * channel for this academy, with the date of each change and the consent text they agree to.
 * Every toggle appends a consent record on the server (source `mobile_self`); the server is the
 * authority — a failed save reverts and says why. Not cached between mounts (`gcTime: 0`).
 */
export function MarketingConsentSection() {
  const { t, locale } = useI18n();
  const q = useMyMarketingConsent();
  const save = useSetMyMarketingConsent();
  const track = useTrack();
  const { toast } = useToast();
  if (!q.data) return null;
  const view = q.data;
  const text =
    locale === "ar"
      ? view.consentText.ar
      : locale === "ru"
        ? view.consentText.ru || view.consentText.en
        : view.consentText.en;
  const date = (iso: string) =>
    formatDate(new Date(iso), { day: "numeric", month: "short", year: "numeric" });

  const toggle = async (c: ConsentChannelState, on: boolean) => {
    void Haptics.selectionAsync();
    try {
      await save.mutateAsync({
        channel: c.channel,
        value: on ? "opt_in" : "opt_out",
        textVersion: view.consentText.version,
      });
      track("marketing_consent_changed", { channel: c.channel, value: on ? "opt_in" : "opt_out" });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      toast.show({
        variant: "danger",
        label: isApiError(e) ? e.message : t("mobile.marketing.saveFailed"),
      });
    }
  };

  return (
    <View className="gap-3">
      <Eyebrow className="px-1">{t("mobile.marketing.title")}</Eyebrow>
      <Text className="px-1 font-body text-sm text-muted">
        {t("mobile.marketing.intro", { academy: view.academyName })}
      </Text>
      <ListGroup className="rounded-md">
        {view.channels.map((c) => {
          const on = c.value === "opt_in";
          const label = t(`marketing.channel.${c.channel}`);
          return (
            <ListGroup.Item
              key={c.channel}
              accessibilityRole="switch"
              accessibilityLabel={t("mobile.marketing.toggle", { channel: label })}
              accessibilityState={{ checked: on, disabled: save.isPending }}
              disabled={save.isPending}
              onPress={() => void toggle(c, !on)}
            >
              <ListGroup.ItemContent>
                <ListGroup.ItemTitle className="font-body-semibold">{label}</ListGroup.ItemTitle>
                <ListGroup.ItemDescription className="font-body">
                  {c.changedAt
                    ? t("mobile.marketing.changed", {
                        value: t(`marketing.consent.value.${c.value}`),
                        date: date(c.changedAt),
                      })
                    : t("marketing.consent.value.none")}
                </ListGroup.ItemDescription>
              </ListGroup.ItemContent>
              <ListGroup.ItemSuffix>
                <Switch
                  isSelected={on}
                  isDisabled={save.isPending}
                  onSelectedChange={(v) => void toggle(c, v)}
                  accessibilityLabel={t("mobile.marketing.toggle", { channel: label })}
                />
              </ListGroup.ItemSuffix>
            </ListGroup.Item>
          );
        })}
      </ListGroup>
      <Text className="px-1 font-body text-xs text-muted">
        {text} {t("marketing.consent.version", { version: view.consentText.version })}
      </Text>
    </View>
  );
}
