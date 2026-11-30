import { isNotAvailable, type ConsentChannelState } from "@academorix/api";
import { useMyMarketingConsent, useSetMyMarketingConsent } from "@academorix/api/react";
import { useTrack } from "@academorix/analytics/native";
import * as Haptics from "@/src/functions/haptics.function";
import { LinkButton, ListGroup } from "heroui-native";
import { Text, View } from "react-native";

import { useToast } from "@/src/functions/toast.function";
import { toastFailure } from "@/src/components/commerce/feedback";
import { ERROR_COPY, errorKind } from "@/src/components/ui/error-kind";
import { Notice } from "@/src/components/ui/notice";
import { Eyebrow } from "@/src/components/ui/typography";
import { SwitchRow } from "@/src/components/ui/switch-row";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { formatDate } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";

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
  const online = useIsOnline();
  // A read that failed says so (with Try again where it can help) instead of the section vanishing.
  if (!q.data && q.isError) {
    const copy = ERROR_COPY[errorKind(q.error, online)];
    // A switched-off module or a refusal is a fact about this academy, not a fault: no alert.
    if (isNotAvailable(q.error) || copy.action !== "retry") return null;
    return (
      <View className="gap-3">
        <Eyebrow className="px-1">{t("mobile.marketing.title")}</Eyebrow>
        <Notice
          testID="notificationsPrefs.consent.error"
          tone="danger"
          compact
          title={t("mobile.notifications.state.consentFailedTitle")}
          action={
            copy.action === "retry" ? (
              <LinkButton
                size="sm"
                testID="notificationsPrefs.consent.retry"
                accessibilityLabel={t("mobile.queryState.retry")}
                onPress={() => void q.refetch()}
                className="h-auto min-h-11 px-0"
              >
                <LinkButton.Label className="font-body-semibold text-sm text-link">
                  {t("mobile.queryState.retry")}
                </LinkButton.Label>
              </LinkButton>
            ) : undefined
          }
        >
          {t(copy.descriptionKey)}
        </Notice>
      </View>
    );
  }
  if (!q.data) return null;
  const view = q.data;
  const text = locale === "ar" ? view.consentText.ar : view.consentText.en;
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
      toastFailure(toast, t("mobile.marketing.saveFailed"), e);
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
            <SwitchRow
              key={c.channel}
              testID={`notificationsPrefs.consent.${c.channel}`}
              title={label}
              description={
                c.changedAt
                  ? t("mobile.marketing.changed", {
                      value: t(`marketing.consent.value.${c.value}`),
                      date: date(c.changedAt),
                    })
                  : t("marketing.consent.value.none")
              }
              selected={on}
              disabled={save.isPending || !online}
              blockRow={save.isPending || !online}
              onRowPress={() => void toggle(c, !on)}
              onSelectedChange={(v) => void toggle(c, v)}
              accessibilityLabel={t("mobile.marketing.toggle", { channel: label })}
            />
          );
        })}
      </ListGroup>
      {!online ? (
        <Text
          testID="notificationsPrefs.consent.offlineNote"
          className="px-1 font-body text-xs text-muted"
          accessibilityLiveRegion="polite"
        >
          {t("mobile.offline.needsConnection")}
        </Text>
      ) : null}
      <Text className="px-1 font-body text-xs text-muted">
        {text} {t("marketing.consent.version", { version: view.consentText.version })}
      </Text>
    </View>
  );
}
