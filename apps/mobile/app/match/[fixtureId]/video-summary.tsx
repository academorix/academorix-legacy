import type { VideoMetricView } from "@academorix/api";
import { useFlag, useVideoSummary } from "@academorix/api/react";
import { videoMetricDisplay, type Id, type VideoMetricKey } from "@academorix/domain";
import { Stack, useLocalSearchParams } from "expo-router";
import { Text, View } from "react-native";

import { AiMark } from "@/components/ui/ai-mark";
import { Empty } from "@/components/ui/empty";
import { Pill } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { DataNum } from "@/components/ui/typography";
import { formatNumber, longDate } from "@/lib/format";
import { useI18n } from "@/lib/i18n";

/**
 * A match's video numbers (phase 5a, ADR 0041; artboards ParentMatch / Athlete): a guardian sees
 * their own child, an athlete of 18 or over themself — only after the coach approved, only
 * players with video analysis consent, only numbers the analysis is confident about. The server
 * decides all of that (`videoSummary`); this screen only shows what it answers. Behind
 * `video.analysis`. Players are found by shirt number and confirmed by a coach, never by face.
 */
export default function VideoSummaryScreen() {
  const { t } = useI18n();
  const { fixtureId } = useLocalSearchParams<{ fixtureId: Id<"fixture"> }>();
  const on = useFlag("video.analysis") === true;
  const q = useVideoSummary(fixtureId, on);
  if (!on)
    return (
      <Screen>
        <Stack.Screen options={{ title: t("mobile.video.title") }} />
        <Empty
          pictogram="athlete"
          title={t("mobile.video.off.title")}
          description={t("mobile.video.off.body")}
        />
      </Screen>
    );
  return (
    <QueryState query={q}>
      {(s) => (
        <Screen onRefresh={q.refetch}>
          <Stack.Screen options={{ title: t("mobile.video.title") }} />
          {s.matches.length === 0 ? (
            <Empty
              pictogram="athlete"
              title={t("mobile.video.empty.title")}
              description={t("mobile.video.empty.body")}
            />
          ) : (
            s.matches.map((m) => (
              <View key={m.matchId} className="gap-4">
                <Text className="font-body text-sm text-muted">
                  {t("mobile.video.approvedOn", { date: longDate(m.approvedAt) })}
                </Text>
                {m.athletes.map((a) => (
                  <Section key={a.athleteId} title={a.firstName} pictogram="athlete">
                    <Card className="gap-3">
                      {a.metrics.map((v) => (
                        <MetricRow key={v.metric} metric={v} />
                      ))}
                    </Card>
                  </Section>
                ))}
              </View>
            ))
          )}
          <View className="flex-row items-start gap-2 px-1">
            <AiMark size={12} />
            <Text className="flex-1 font-body text-xs text-muted">{t("mobile.video.howNote")}</Text>
          </View>
        </Screen>
      )}
    </QueryState>
  );
}

function MetricRow({ metric: v }: { metric: VideoMetricView }) {
  const { t } = useI18n();
  const d = videoMetricDisplay(v.metric, v.value);
  const value = formatNumber(d.value, { maximumFractionDigits: d.decimals });
  const unit = d.unit === "count" ? "" : t(`mobile.video.unit.${d.unit}`);
  const label = t(`mobile.video.metric.${v.metric as VideoMetricKey}`);
  return (
    <View
      accessible
      accessibilityLabel={t("mobile.video.metricA11y", {
        label,
        value: unit ? `${value} ${unit}` : value,
      })}
      className="flex-row items-center justify-between gap-3"
    >
      <Text className="flex-1 font-body text-sm text-foreground">{label}</Text>
      <DataNum className="text-lg">{unit ? `${value} ${unit}` : value}</DataNum>
      <Pill
        label={
          v.confidence >= 0.85 ? t("mobile.video.confidenceHigh") : t("mobile.video.confidenceGood")
        }
        tone={v.confidence >= 0.85 ? "success" : "neutral"}
        icon={null}
      />
    </View>
  );
}
