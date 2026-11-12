import { useAcademyAiCredits, useMyAiCredits, useSidekickSettings } from "@academorix/api/react";
import { ScrollView, Text, View } from "react-native";

import { AiMark } from "@/components/ui/ai-mark";
import { DataNum, Eyebrow, Title } from "@/components/ui/typography";
import { formatNumber, longDate } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { verticalScrollProps } from "@/lib/scroll";

/*
 * AI usage on mobile (plan ai-full-scope §8, Usage artboard): My usage for everyone, and the
 * academy's month by feature and by member for whoever the server gave the Academy tab (owners /
 * admins). Limits are changed in the console. Every figure is the server's ledger (ADR 0038):
 * whole credits, never money, never a question or a child.
 */
export default function AiUsageSheet() {
  const { t } = useI18n();
  const me = useMyAiCredits();
  const settings = useSidekickSettings(true);
  const academy = settings.data?.tabs.includes("academy") === true;
  const m = me.data;
  return (
    <ScrollView {...verticalScrollProps()} contentContainerClassName="gap-6 px-5 pb-10 pt-8">
      <View className="flex-row items-center gap-2">
        <AiMark size={22} />
        <Title>{t("mobile.ai.usage.title")}</Title>
      </View>
      {m ? (
        <View className="gap-2 rounded-md border border-border bg-surface p-4" testID="ai-usage-me">
          <Eyebrow>{t("mobile.ai.usage.mine")}</Eyebrow>
          <DataNum className="text-2xl">
            {t("mobile.ai.usage.used", { used: formatNumber(m.used) })}
          </DataNum>
          <Text className="font-body text-sm text-foreground">
            {m.remaining !== null && m.allowance !== null
              ? t("mobile.ai.credits.left", {
                  remaining: formatNumber(m.remaining),
                  allowance: formatNumber(m.allowance),
                })
              : t("mobile.ai.usage.noLimit")}
          </Text>
          <Text className="font-body text-xs text-muted">
            {t("mobile.ai.usage.resets", { date: longDate(m.resetsAt) })}
          </Text>
          {m.nearCap ? (
            <Text accessibilityLiveRegion="polite" className="font-body text-sm text-foreground">
              {t("mobile.ai.credits.nearCap")}
            </Text>
          ) : null}
          {!m.tokenPriced ? (
            <Text className="font-body text-xs text-muted">{t("mobile.ai.usage.legacy")}</Text>
          ) : null}
        </View>
      ) : (
        <Text accessibilityLiveRegion="polite" className="font-body text-sm text-muted">
          {t("mobile.ai.usage.loading")}
        </Text>
      )}
      {academy ? <Academy /> : null}
    </ScrollView>
  );
}

function Academy() {
  const { t } = useI18n();
  const q = useAcademyAiCredits();
  const a = q.data;
  if (!a) return null;
  return (
    <View className="gap-4" testID="ai-usage-academy">
      <View className="gap-1">
        <Eyebrow>{t("mobile.ai.usage.academy")}</Eyebrow>
        <Text className="font-body text-sm text-foreground">
          {t("mobile.ai.usage.academyUsed", { used: formatNumber(a.used) })}
          {a.allowance !== null
            ? ` · ${t("mobile.ai.usage.allowance", { allowance: formatNumber(a.allowance) })}`
            : ""}
        </Text>
      </View>
      {a.byCapability.length ? (
        <View className="gap-1">
          <Text className="font-body-semibold text-sm text-foreground">
            {t("mobile.ai.usage.byFeature")}
          </Text>
          {a.byCapability.map((c) => (
            <View key={c.capability} className="flex-row justify-between gap-2">
              <Text className="font-body text-sm text-muted">{c.capability}</Text>
              <DataNum className="text-sm">{formatNumber(c.credits)}</DataNum>
            </View>
          ))}
        </View>
      ) : null}
      <View className="gap-1">
        <Text className="font-body-semibold text-sm text-foreground">
          {t("mobile.ai.usage.byMember")}
        </Text>
        {a.byMember.length ? (
          a.byMember.map((m) => (
            <View key={m.userId} className="flex-row justify-between gap-2">
              <Text className="flex-1 font-body text-sm text-foreground">
                {m.name || t("mobile.ai.usage.formerMember")}
              </Text>
              <DataNum className="text-sm">
                {m.cap === null
                  ? formatNumber(m.credits)
                  : t("mobile.ai.usage.memberOf", {
                      used: formatNumber(m.credits),
                      cap: formatNumber(m.cap),
                    })}
              </DataNum>
            </View>
          ))
        ) : (
          <Text className="font-body text-sm text-muted">{t("mobile.ai.usage.noMembers")}</Text>
        )}
        <Text className="pt-1 font-body text-xs text-muted">
          {t("mobile.ai.usage.limitsInConsole")}
        </Text>
      </View>
    </View>
  );
}
