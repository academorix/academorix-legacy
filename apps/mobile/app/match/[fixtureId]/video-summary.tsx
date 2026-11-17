import type { VideoMetricView } from "@academorix/api";
import { useFlag, useVideoSummary } from "@academorix/api/react";
import { videoMetricDisplay, type Id, type VideoMetricKey } from "@academorix/domain";
import { Stack, useLocalSearchParams } from "expo-router";
import { Text, View } from "react-native";

import { AiMark } from "@/components/ui/ai-mark";
import { Empty } from "@/components/ui/empty";
import { MessageScreen } from "@/components/ui/message-screen";
import { HeroPoster } from "@/components/ui/hero-poster";
import { Pill } from "@/components/ui/pill";
import { Rise } from "@/components/ui/rise";
import { QueryState, Screen } from "@/components/ui/screen";
import { Face } from "@/components/ui/staff-avatar";
import { StripeRow } from "@/components/ui/stripe-row";
import { MetricRow } from "@/components/video/metric-row";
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
      <MessageScreen
        headerTitle={t("mobile.video.title")}
        pictogram="athlete"
        testID="video.summary.off"
        title={t("mobile.video.off.title")}
        description={t("mobile.video.off.body")}
      />
    );
  return (
    <QueryState query={q} title={t("mobile.queryState.title.videoSummary")}>
      {(s) => (
        <Screen onRefresh={q.refetch}>
          <Stack.Screen options={{ title: t("mobile.video.title") }} />
          <HeroPoster
            index={0}
            testID="video.summary.poster"
            eyebrow={t("mobile.video.stats.eyebrow")}
            title={t("mobile.video.title")}
          />
          {s.matches.length === 0 ? (
            <Empty
              pictogram="athlete"
              testID="video.summary.empty"
              title={t("mobile.video.empty.title")}
              description={t("mobile.video.empty.body")}
            />
          ) : (
            s.matches.map((m, mi) => (
              <View key={m.matchId} className="gap-4">
                <Rise index={mi + 1}>
                  <Text className="px-1 font-body text-sm text-muted">
                    {t("mobile.video.approvedOn", { date: longDate(m.approvedAt) })}
                  </Text>
                </Rise>
                {m.athletes.map((a, ai) => (
                  <Rise key={a.athleteId} index={mi + ai + 2}>
                    <StripeRow
                      testID={`video.summary.athlete.${a.athleteId}`}
                      title={a.firstName}
                      leading={
                        <Face
                          kind="athlete"
                          size="base"
                          firstName={a.firstName}
                          lastName=""
                          seed={a.athleteId}
                        />
                      }
                    >
                      {a.metrics.map((v) => (
                        <MetricCard key={v.metric} athleteId={a.athleteId} metric={v} />
                      ))}
                    </StripeRow>
                  </Rise>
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

function MetricCard({ athleteId, metric: v }: { athleteId: string; metric: VideoMetricView }) {
  const { t } = useI18n();
  const d = videoMetricDisplay(v.metric, v.value);
  const value = formatNumber(d.value, { maximumFractionDigits: d.decimals });
  const unit = d.unit === "count" ? "" : t(`mobile.video.unit.${d.unit}`);
  const label = t(`mobile.video.metric.${v.metric as VideoMetricKey}`);
  return (
    <MetricRow
      testID={`video.summary.metric.${athleteId}.${v.metric}`}
      label={label}
      value={d.value}
      unit={unit}
      decimals={d.decimals}
      a11yLabel={t("mobile.video.metricA11y", {
        label,
        value: unit ? `${value} ${unit}` : value,
      })}
      trailing={
        <Pill
          label={
            v.confidence >= 0.85
              ? t("mobile.video.confidenceHigh")
              : t("mobile.video.confidenceGood")
          }
          tone={v.confidence >= 0.85 ? "success" : "neutral"}
          icon={null}
        />
      }
    />
  );
}
