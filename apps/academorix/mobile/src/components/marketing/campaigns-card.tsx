import { useMarketingOverview } from "@academorix/api/react";
import { roleMayHave } from "@academorix/iam";
import { Text, View } from "react-native";

import { Eyebrow } from "@/src/components/ui/typography";
import { useI18n } from "@/src/components/i18n/i18n";
import { useSignedIn } from "@/src/components/session/session";

/**
 * Read-only "Campaigns" card for Marketing Staff (spec 048, 1.5): the latest three campaigns'
 * results. No send controls — campaigns are built and sent in the console. The role check only
 * avoids a request a coach could never use; the server's answer decides (a refusal hides it).
 */
export function CampaignsCard() {
  const { t } = useI18n();
  const { me } = useSignedIn();
  const allowed = roleMayHave(me.consoleRole ?? null, "marketing.view");
  const q = useMarketingOverview({ enabled: allowed });
  if (!allowed || !q.data || q.data.latest.length === 0) return null;
  return (
    <View className="gap-2">
      <Eyebrow className="px-1">{t("mobile.marketing.campaigns")}</Eyebrow>
      <View className="gap-3 rounded-md border border-border bg-surface p-4">
        {q.data.latest.map((c) => (
          <View
            key={c.id}
            accessible
            accessibilityLabel={t("mobile.marketing.campaignA11y", {
              name: c.name,
              state: t(`marketing.state.${c.state}`),
              delivered: c.results.delivered,
              sent: c.results.sent,
            })}
            className="gap-1"
          >
            <View className="flex-row items-center justify-between gap-2">
              <Text
                className="flex-1 font-body-semibold text-base text-foreground"
                numberOfLines={1}
              >
                {c.name}
              </Text>
              <Text className="font-body text-xs text-muted">
                {t(`marketing.state.${c.state}`)}
              </Text>
            </View>
            <Text className="font-body text-sm text-muted">
              {t("mobile.marketing.results", {
                sent: c.results.sent,
                delivered: c.results.delivered,
                unsubscribed: c.results.unsubscribed,
              })}
            </Text>
          </View>
        ))}
        <Text className="font-body text-xs text-muted">{t("mobile.marketing.consoleOnly")}</Text>
      </View>
    </View>
  );
}
