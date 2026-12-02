import { anySampleResult, processedAbroadOf, type HighlightReelView } from "@academorix/api";
import { useFixture, useFixtureHighlights, useFlag, useVideoSummary } from "@academorix/api/react";
import type { Id, VideoMetricKey } from "@academorix/domain";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { PressableFeedback } from "heroui-native";
import { ChevronRight, Play } from "lucide-react-native";
import { Text, View } from "react-native";

import { AiMark } from "@/src/components/ui/ai-mark";
import { Empty } from "@/src/components/ui/empty";
import { Icon } from "@/src/components/ui/icon";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Card, Section } from "@/src/components/ui/section";
import { DataNum, Heading } from "@/src/components/ui/typography";
import { ProcessedInNotice } from "@/src/components/video/processed-in-notice";
import { SampleResultNotice } from "@/src/components/video/sample-result-notice";
import { orderMetrics, shownMetric, summaryCards } from "@/src/components/video/video-review";
import { formatNumber, weekdayDayMonth } from "@/src/functions/format.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";

/**
 * A match's video numbers (phase 5a, ADR 0041; design board VideoPhone, boards 3 and 6): a
 * guardian sees their own child, an athlete of 18 or over themself — only after the coach
 * approved, only players with video analysis consent, only numbers the analysis is confident
 * about. The server decides all of that (`videoSummary`); this screen only shows what it answers.
 * Behind `video.analysis`. Players are found by shirt number and confirmed by a coach, never by
 * face. A child's highlights row appears only when the server has an approved reel for them.
 */
export default function VideoSummaryScreen() {
  const { t } = useI18n();
  const { fixtureId } = useLocalSearchParams<{ fixtureId: Id<"fixture"> }>();
  const on = useFlag("video.analysis") === true;
  const highlightsFlag = useFlag("video.highlights") === true;
  const reelsOn = on && highlightsFlag;
  const q = useVideoSummary(fixtureId, on);
  const fixture = useFixture(on ? fixtureId : null);
  const reels = useFixtureHighlights(fixtureId, reelsOn);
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
  const f = fixture.data;
  const ours = f ? (f.home.ours ? f.home : f.away?.ours ? f.away : null) : null;
  const theirs = f && ours ? (ours === f.home ? f.away : f.home) : null;
  const title =
    f && ours && theirs
      ? t("mobile.competition.versus", { home: ours.name, away: theirs.name })
      : (f?.competitionName ?? null);
  const date = f ? weekdayDayMonth(new Date(f.startsAt)) : null;
  return (
    <QueryState query={q} title={t("mobile.queryState.title.videoSummary")}>
      {(s) => {
        const cards = summaryCards(s.matches);
        return (
          <Screen
            onRefresh={async () => {
              await Promise.all([q.refetch(), fixture.refetch(), reelsOn ? reels.refetch() : null]);
            }}
          >
            <Stack.Screen options={{ title: t("mobile.video.title") }} />
            {cards.length === 0 ? (
              <Empty
                pictogram="athlete"
                title={t("mobile.video.empty.title")}
                description={t("mobile.video.empty.body")}
              />
            ) : (
              cards.map(({ match: m, athlete: a }) => {
                const reel = (reels.data ?? []).find(
                  (r) => r.athleteId === a.athleteId && r.matchId === m.matchId,
                );
                return (
                  <Section
                    key={`${m.matchId}:${a.athleteId}`}
                    title={a.firstName}
                    pictogram="athlete"
                  >
                    <Card className="gap-4">
                      {/* Per card: the server marks the match's numbers and the child's reel. */}
                      <SampleResultNotice sample={anySampleResult([m, reel])} />
                      {/* Where the match's numbers and the child's reel were processed (the
                          server's answers, folded like the sample marker). */}
                      <ProcessedInNotice processedIn={processedAbroadOf([m, reel])} />
                      {title || date ? (
                        <View className="gap-0.5">
                          {title ? <Heading className="text-lg">{title}</Heading> : null}
                          {date ? (
                            <Text className="font-body text-sm text-muted">{date}</Text>
                          ) : null}
                        </View>
                      ) : null}
                      <View className="flex-row flex-wrap gap-3">
                        {orderMetrics(a.metrics).map((v) => (
                          <MetricTile key={v.metric} metric={v.metric} value={v.value} />
                        ))}
                      </View>
                      <Text className="font-body text-xs text-muted">
                        {t("mobile.video.summary.footnote", {
                          date: weekdayDayMonth(new Date(m.approvedAt)),
                          name: a.firstName,
                        })}
                      </Text>
                      <HighlightsRow fixtureId={fixtureId} reel={reel} />
                    </Card>
                  </Section>
                );
              })
            )}
            <View className="flex-row items-start gap-2 px-1">
              <AiMark size={12} />
              <Text className="flex-1 font-body text-xs text-muted">
                {t("mobile.video.howNote")}
              </Text>
            </View>
          </Screen>
        );
      }}
    </QueryState>
  );
}

function MetricTile({ metric, value }: { metric: string; value: number }) {
  const { t } = useI18n();
  const d = shownMetric(metric, value);
  const num = formatNumber(d.value, { maximumFractionDigits: d.decimals });
  const unit = d.unit === "count" ? "" : t(`mobile.video.unit.${d.unit}`);
  const label = t(`mobile.video.metric.${metric as VideoMetricKey}`);
  const shown = unit ? `${num} ${unit}` : num;
  return (
    <View
      accessible
      accessibilityLabel={t("mobile.video.metricA11y", { label, value: shown })}
      className="min-w-[44%] flex-1 gap-0.5 rounded-md bg-surface-secondary px-3 py-2.5"
    >
      <Text className="font-body text-xs text-muted">{label}</Text>
      <View className="flex-row items-baseline gap-1">
        <DataNum className="text-2xl">{num}</DataNum>
        {unit ? <Text className="font-body text-sm text-muted">{unit}</Text> : null}
      </View>
    </View>
  );
}

/** "<child>'s highlights, 4 clips · 46 s": only when the server answered an approved reel. */
function HighlightsRow({
  fixtureId,
  reel,
}: {
  fixtureId: Id<"fixture">;
  reel: HighlightReelView | undefined;
}) {
  const { t } = useI18n();
  if (!reel) return null;
  const name = t("mobile.video.highlights.reelOf", { name: reel.firstName });
  const line = t("mobile.video.summary.clipsLine", {
    clips: reel.clipCount,
    seconds: formatNumber(reel.durationMs / 1000, { maximumFractionDigits: 0 }),
  });
  return (
    <PressableFeedback
      testID={`videoSummary.highlights.${reel.id}`}
      accessibilityRole="button"
      accessibilityLabel={`${name}, ${line}`}
      onPress={() => {
        void Haptics.selectionAsync();
        router.push({ pathname: "/match/[fixtureId]/highlights", params: { fixtureId } });
      }}
      className="min-h-14 flex-row items-center gap-3 overflow-hidden rounded-md bg-surface-secondary px-3 py-2"
    >
      <PressableFeedback.Highlight />
      <View className="size-9 items-center justify-center rounded-md bg-surface-tertiary">
        <Icon as={Play} size={16} color="foreground" />
      </View>
      <View className="flex-1 gap-0.5">
        <Text className="font-body-semibold text-sm text-foreground">{name}</Text>
        <Text className="font-body text-xs text-muted">{line}</Text>
      </View>
      <Icon as={ChevronRight} mirror size={18} color="muted" />
    </PressableFeedback>
  );
}
