import type { VideoHeatmapView, VideoIdentityView } from "@academorix/api";
import {
  useFixture,
  useFlag,
  useMatchCalibration,
  useMatchIdentities,
  useVideoMatches,
} from "@academorix/api/react";
import { videoMetricDisplay, type Id, type VideoMetricKey } from "@academorix/domain";
import { Stack, useLocalSearchParams } from "expo-router";
import { Text, View } from "react-native";

import { AiMark } from "@/src/components/ui/ai-mark";
import { IdentityReview } from "@/src/components/video/identity-review";
import { AskAboutMatch, MatchMomentSection } from "@/src/components/video/match-moment";
import { ProcessedInNotice } from "@/src/components/video/processed-in-notice";
import { SampleResultNotice } from "@/src/components/video/sample-result-notice";
import { Empty } from "@/src/components/ui/empty";
import { Pill } from "@/src/components/ui/pill";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Card, Section } from "@/src/components/ui/section";
import { DataNum, Heading } from "@/src/components/ui/typography";
import { localizedSport } from "@/src/functions/domain-labels.function";
import { formatNumber, longDate, weekdayDayMonth } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";

/**
 * The coach's player stats from a match video (AI scope wave 2, `video.analysis.playerStats`):
 * minutes on the pitch, distance, sprints, top speed, involvements and a heat map for each player
 * of our side, every number with its confidence in words. The server decides who may read it (the
 * fixture's coach) and whether stats are on (`playerStats`); this screen only shows its answer.
 * Who is who is confirmed on the web console (shirt numbers, never faces); the venue calibration
 * that turns positions into metres is marked there too.
 */

const STATS: readonly VideoMetricKey[] = [
  "minutes_on_pitch",
  "distance_m",
  "sprints",
  "top_speed_mps",
  "involvements",
];

export default function VideoResultsScreen() {
  const { t } = useI18n();
  const { fixtureId } = useLocalSearchParams<{ fixtureId: Id<"fixture"> }>();
  const videoOn = useFlag("video.analysis") === true;
  const statsOn = useFlag("video.analysis.playerStats") === true;
  // "Open a moment in Coach Studio" lives here too (its own flag, video.studioMoment).
  const momentOn = useFlag("video.studioMoment") === true;
  const on = videoOn && (statsOn || momentOn);
  const matches = useVideoMatches(fixtureId, on);
  if (!on)
    return (
      <Screen>
        <Stack.Screen options={{ title: t("mobile.video.stats.title") }} />
        <Empty
          pictogram="athlete"
          title={t("mobile.video.off.title")}
          description={t("mobile.video.off.body")}
        />
      </Screen>
    );
  return (
    <QueryState query={matches} title={t("mobile.queryState.title.videoStats")}>
      {(list) => {
        const m = list[0];
        if (!m || (m.status !== "review" && m.status !== "approved"))
          return (
            <Screen onRefresh={matches.refetch}>
              <Stack.Screen options={{ title: t("mobile.video.stats.title") }} />
              <Empty
                pictogram="athlete"
                title={t("mobile.video.stats.notReady.title")}
                description={t("mobile.video.stats.notReady.body")}
              />
            </Screen>
          );
        return (
          <Results
            durationS={m.durationS}
            fixtureId={fixtureId}
            matchId={m.id}
            reviewing={m.status === "review"}
            sportKey={m.sportKey}
            threshold={m.confidenceThreshold}
            onRefresh={matches.refetch}
          />
        );
      }}
    </QueryState>
  );
}

function Results({
  matchId,
  fixtureId,
  durationS,
  reviewing,
  sportKey,
  threshold,
  onRefresh,
}: {
  matchId: Id<"videoMatch">;
  fixtureId: Id<"fixture">;
  durationS: number | null;
  /** The match waits for the coach's review: who is who can still be confirmed. */
  reviewing: boolean;
  sportKey: string;
  threshold: number;
  onRefresh: () => unknown;
}) {
  const { t } = useI18n();
  const q = useMatchIdentities(matchId);
  const calibrationOn = useFlag("video.analysis.calibration") === true;
  const cal = useMatchCalibration(matchId, calibrationOn);
  const momentFlag = useFlag("video.studioMoment") === true;
  const statsFlag = useFlag("video.analysis.playerStats") === true;
  const momentOnly = momentFlag && !statsFlag;
  return (
    <QueryState query={q} title={t("mobile.queryState.title.videoStats")}>
      {(d) => {
        const ours = d.identities.filter((x) => x.ours && x.role !== "referee");
        return (
          <Screen
            onRefresh={async () => {
              await Promise.all([q.refetch(), onRefresh()]);
            }}
          >
            <Stack.Screen
              options={{
                title: t("mobile.video.review.title", {
                  event: localizedSport(t, sportKey).terminology.event,
                }),
              }}
            />
            <MatchHeader fixtureId={fixtureId} />
            {/* Every number and moment on this screen comes from the run the server marked. */}
            <SampleResultNotice sample={d.sample} />
            {/* Where that run was analysed: the EU or the US GPU job (the server's answer). */}
            <ProcessedInNotice processedIn={d.processedIn} />
            {reviewing ? (
              <IdentityReview
                fixtureId={fixtureId}
                matchId={matchId}
                identities={d.identities}
                threshold={threshold}
              />
            ) : null}
            <AskAboutMatch fixtureId={fixtureId} label={t("mobile.video.stats.title")} />
            {calibrationOn && cal.data ? (
              <Text className="px-1 font-body text-sm text-muted">
                {cal.data.calibration
                  ? t("mobile.video.stats.calibrated", {
                      venue: cal.data.venue,
                      date: longDate(cal.data.calibration.setAt),
                    })
                  : t("mobile.video.stats.notCalibrated", { venue: cal.data.venue })}
              </Text>
            ) : null}
            {!d.playerStats && momentOnly ? null : !d.playerStats || ours.length === 0 ? (
              <Empty
                pictogram="athlete"
                title={t("mobile.video.stats.empty.title")}
                description={t("mobile.video.stats.empty.body")}
              />
            ) : (
              ours.map((x) => <PlayerCard key={x.trackId} identity={x} />)
            )}
            <MatchMomentSection durationS={durationS} matchId={matchId} />
            <View className="flex-row items-start gap-2 px-1">
              <AiMark size={12} />
              <Text className="flex-1 font-body text-xs text-muted">
                {t("mobile.video.stats.note")}
              </Text>
            </View>
          </Screen>
        );
      }}
    </QueryState>
  );
}

/**
 * "Match video" heading (board 1): the opponent, then our team, the date and the result. Read
 * from the fixture; while it is not there (or not readable) the heading is left out, never guessed.
 */
function MatchHeader({ fixtureId }: { fixtureId: Id<"fixture"> }) {
  const { t } = useI18n();
  const q = useFixture(fixtureId);
  const f = q.data;
  if (!f) return null;
  const ours = f.home.ours ? f.home : f.away?.ours ? f.away : null;
  const theirs = ours === f.home ? f.away : f.home;
  const head = ours ? (theirs?.name ?? f.competitionName) : f.competitionName;
  const result =
    f.scoreLabel && f.outcome
      ? t(`mobile.video.review.result.${f.outcome}`, { score: f.scoreLabel })
      : null;
  const line = [ours?.name, weekdayDayMonth(new Date(f.startsAt)), result]
    .filter(Boolean)
    .join(" · ");
  return (
    <View className="gap-1 px-1" testID="videoReview.header">
      <Heading className="text-2xl">{head}</Heading>
      <Text className="font-body text-sm text-muted">{line}</Text>
    </View>
  );
}

function PlayerCard({ identity: x }: { identity: VideoIdentityView }) {
  const { t } = useI18n();
  const title = x.athleteName
    ? x.athleteName
    : x.shirtNumber !== null
      ? t("mobile.video.stats.shirt", { number: x.shirtNumber })
      : t("mobile.video.stats.noNumber");
  const byKey = new Map(x.metrics.map((m) => [m.metric, m]));
  return (
    <Section title={title} pictogram="athlete">
      <Card className="gap-3">
        {!x.confirmed ? (
          <Pill label={t("mobile.video.stats.unconfirmed")} tone="neutral" icon={null} />
        ) : null}
        {STATS.map((k) => {
          const m = byKey.get(k);
          if (!m) return null;
          const d = videoMetricDisplay(k, m.value);
          const value = formatNumber(d.value, { maximumFractionDigits: d.decimals });
          const unit = d.unit === "count" ? "" : t(`mobile.video.unit.${d.unit}`);
          const label = t(`mobile.video.metric.${k}`);
          const shown = unit ? `${value} ${unit}` : value;
          return (
            <View
              key={k}
              accessible
              accessibilityLabel={t("mobile.video.metricA11y", { label, value: shown })}
              className="flex-row items-center justify-between gap-3"
            >
              <Text className="flex-1 font-body text-sm text-foreground">{label}</Text>
              <DataNum className="text-lg">{shown}</DataNum>
              <Pill
                label={m.confident ? t("mobile.video.confidenceGood") : t("mobile.video.stats.low")}
                tone={m.confident ? "neutral" : "warning"}
                icon={null}
              />
            </View>
          );
        })}
        {x.heatmap ? <Heatmap map={x.heatmap} /> : null}
      </Card>
    </Section>
  );
}

function Heatmap({ map }: { map: VideoHeatmapView }) {
  const { t } = useI18n();
  let best = 0;
  for (let i = 1; i < map.cells.length; i++) if (map.cells[i]! > map.cells[best]!) best = i;
  const third = (i: number, n: number) => (i < n / 3 ? 0 : i < (2 * n) / 3 ? 1 : 2);
  const along = (["defensive", "middle", "attacking"] as const)[third(best % map.cols, map.cols)];
  const across = (["far", "centre", "near"] as const)[third(Math.floor(best / map.cols), map.rows)];
  const label = t("mobile.video.stats.heatmapLabel", {
    along: t(`mobile.video.stats.third.${along}`),
    across: t(`mobile.video.stats.side.${across}`),
    share: formatNumber((map.cells[best] ?? 0) / 1000, {
      style: "percent",
      maximumFractionDigits: 0,
    }),
  });
  const max = Math.max(1, ...map.cells);
  const rows = Array.from({ length: map.rows }, (_, r) =>
    map.cells.slice(r * map.cols, (r + 1) * map.cols),
  );
  return (
    <View className="gap-1">
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={label}
        className="aspect-[3/2] w-full overflow-hidden rounded-xl border border-border bg-surface-secondary"
      >
        {rows.map((cells, r) => (
          <View key={r} className="flex-1 flex-row">
            {cells.map((c, i) => (
              <View
                key={i}
                className="flex-1 bg-accent"
                style={{ opacity: c === 0 ? 0 : 0.15 + 0.85 * (c / max) }}
              />
            ))}
          </View>
        ))}
      </View>
      <Text className="font-body text-xs text-muted">{label}</Text>
    </View>
  );
}
