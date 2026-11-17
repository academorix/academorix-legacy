import type { VideoHeatmapView, VideoIdentities, VideoIdentityView } from "@academorix/api";
import {
  useFlag,
  useMatchCalibration,
  useMatchIdentities,
  useVideoMatches,
} from "@academorix/api/react";
import { videoMetricDisplay, type Id, type VideoMetricKey } from "@academorix/domain";
import { Stack, useLocalSearchParams } from "expo-router";
import { Text, View } from "react-native";

import { nameParts } from "@/components/competition/player-tile";
import { AiMark } from "@/components/ui/ai-mark";
import { Empty } from "@/components/ui/empty";
import { MessageScreen } from "@/components/ui/message-screen";
import { HeroPoster } from "@/components/ui/hero-poster";
import { Pill } from "@/components/ui/pill";
import { Rise } from "@/components/ui/rise";
import { QueryState, Screen } from "@/components/ui/screen";
import { Face } from "@/components/ui/staff-avatar";
import { StripeRow } from "@/components/ui/stripe-row";
import { ConfirmNumber } from "@/components/video/confirm-number";
import { AskAboutMatch, MatchMomentSection } from "@/components/video/match-moment";
import { MetricRow } from "@/components/video/metric-row";
import { formatNumber, longDate } from "@/lib/format";
import { useI18n } from "@/lib/i18n";

/**
 * The coach's player stats from a match video (AI scope wave 2, `video.analysis.playerStats`):
 * minutes on the pitch, distance, sprints, top speed, involvements and a heat map for each player
 * of our side, every number with its confidence in words. The server decides who may read it (the
 * fixture's coach) and whether stats are on (`playerStats`); this screen only shows its answer.
 * Who is who is found by shirt number, never by face: a player the analysis could not name shows
 * "confirm a number" (`ConfirmNumber`), where the coach picks from the roster players who have
 * video consent (the others cannot be picked). The venue calibration that turns positions into
 * metres is marked on the web console.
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
      <MessageScreen
        headerTitle={t("mobile.video.stats.title")}
        pictogram="athlete"
        testID="video.results.off"
        title={t("mobile.video.off.title")}
        description={t("mobile.video.off.body")}
      />
    );
  return (
    <QueryState query={matches} title={t("mobile.queryState.title.videoStats")}>
      {(list) => {
        const m = list[0];
        if (!m || (m.status !== "review" && m.status !== "approved"))
          return (
            <MessageScreen
              headerTitle={t("mobile.video.stats.title")}
              onRefresh={matches.refetch}
              pictogram="athlete"
              testID="video.results.notReady"
              title={t("mobile.video.stats.notReady.title")}
              description={t("mobile.video.stats.notReady.body")}
            />
          );
        return (
          <Results
            durationS={m.durationS}
            fixtureId={fixtureId}
            matchId={m.id}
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
  onRefresh,
}: {
  matchId: Id<"videoMatch">;
  fixtureId: Id<"fixture">;
  durationS: number | null;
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
            <Stack.Screen options={{ title: t("mobile.video.stats.title") }} />
            <HeroPoster
              index={0}
              testID="video.results.poster"
              eyebrow={t("mobile.video.stats.eyebrow")}
              title={t("mobile.video.stats.title")}
            />
            <Rise index={1} className="gap-3">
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
            </Rise>
            {!d.playerStats && momentOnly ? null : !d.playerStats || ours.length === 0 ? (
              <Empty
                pictogram="athlete"
                testID="video.results.empty"
                title={t("mobile.video.stats.empty.title")}
                description={t("mobile.video.stats.empty.body")}
              />
            ) : (
              ours.map((x, i) => (
                <Rise key={x.trackId} index={i + 2}>
                  <PlayerCard data={d} identity={x} />
                </Rise>
              ))
            )}
            <Rise index={ours.length + 2}>
              <MatchMomentSection durationS={durationS} matchId={matchId} />
            </Rise>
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

function PlayerCard({
  data,
  identity: x,
}: {
  data: Pick<VideoIdentities, "matchId" | "roster" | "notConsented">;
  identity: VideoIdentityView;
}) {
  const { t } = useI18n();
  const title = x.athleteName
    ? x.athleteName
    : x.shirtNumber !== null
      ? t("mobile.video.stats.shirt", { number: x.shirtNumber })
      : t("mobile.video.stats.noNumber");
  const byKey = new Map(x.metrics.map((m) => [m.metric, m]));
  const { firstName, lastName } = nameParts(x.athleteName ?? "");
  return (
    <StripeRow
      testID={`video.results.player.${x.trackId}`}
      title={title}
      subtitle={x.athleteName && x.shirtNumber !== null ? `#${x.shirtNumber}` : undefined}
      leading={
        // The shirt number is the identity: a named, confirmed player wears their drawn character,
        // an unnamed track the number on the kit tile. Never a face.
        x.athleteName ? (
          <Face
            kind="athlete"
            size="base"
            firstName={firstName}
            lastName={lastName}
            seed={x.athleteId}
          />
        ) : (
          <Face
            kind="athlete"
            size="base"
            firstName=""
            lastName=""
            face="initials"
            initials={x.shirtNumber !== null ? String(x.shirtNumber) : "?"}
            seed={x.trackId}
          />
        )
      }
      trailing={
        !x.confirmed ? (
          <Pill label={t("mobile.video.stats.unconfirmed")} tone="neutral" icon={null} />
        ) : null
      }
    >
      {STATS.map((k) => {
        const m = byKey.get(k);
        if (!m) return null;
        const d = videoMetricDisplay(k, m.value);
        const unit = d.unit === "count" ? "" : t(`mobile.video.unit.${d.unit}`);
        const label = t(`mobile.video.metric.${k}`);
        const value = formatNumber(d.value, { maximumFractionDigits: d.decimals });
        return (
          <MetricRow
            key={k}
            testID={`video.results.metric.${x.trackId}.${k}`}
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
                label={m.confident ? t("mobile.video.confidenceGood") : t("mobile.video.stats.low")}
                tone={m.confident ? "neutral" : "warning"}
                icon={null}
              />
            }
          />
        );
      })}
      {x.heatmap ? <Heatmap map={x.heatmap} /> : null}
      {!x.confirmed ? <ConfirmNumber data={data} identity={x} /> : null}
    </StripeRow>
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
