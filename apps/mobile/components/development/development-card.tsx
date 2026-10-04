import { useAthletePerformance, useAwards, useFixtures } from "@academorix/api/react";
import { NORM_BAND_LABEL, type Id } from "@academorix/domain";
import { router } from "expo-router";
import { PressableFeedback, Skeleton } from "heroui-native";
import { ChevronRight, Medal, Trophy } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { Card } from "@/components/ui/section";
import { DataNum } from "@/components/ui/typography";
import { dayLabel, time } from "@/lib/format";

import { BAND_TONE } from "./labels";
import { useRouteOn } from "@/lib/modules";

/** Performance tests & awards: not offered (nor fetched) where its module is off in this environment. */
export function DevelopmentCard(props: { athleteId: Id<"athlete"> }) {
  return useRouteOn("/development") ? <DevelopmentCardBody {...props} /> : null;
}

/**
 * Progress-tab teaser for one athlete: latest test results with their norm band, the newest
 * award, and the next fixture / last result. Taps open the full Development screen or the
 * fixtures list. Renders nothing until there is something to show.
 */
function DevelopmentCardBody({ athleteId }: { athleteId: Id<"athlete"> }) {
  const perf = useAthletePerformance(athleteId);
  const awards = useAwards({ athleteId });
  if (perf.isPending) return <Skeleton className="h-28 w-full rounded-md" />;
  if (!perf.data) return null;
  const tested = perf.data.tests.filter((t) => t.latest).slice(0, 3);
  const pbs = perf.data.personalBests.length;
  const latestAward = awards.data?.[0] ?? null;
  if (tested.length === 0 && !latestAward) return null;
  const first = perf.data.athleteName.split(" ")[0];
  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={`${first}'s tests and awards${pbs ? `, ${pbs} personal bests` : ""}`}
      onPress={() => router.push({ pathname: "/development/[athleteId]", params: { athleteId } })}
    >
      <Card className="gap-3">
        <View className="flex-row items-center gap-2">
          <Icon as={Medal} size={18} color="muted" />
          <Text className="flex-1 font-body-semibold text-base text-foreground">
            Tests & awards
          </Text>
          {pbs ? (
            <Pill label={`${pbs} PB${pbs === 1 ? "" : "s"}`} tone="success" icon={null} />
          ) : null}
          <Icon as={ChevronRight} mirror size={16} color="muted" />
        </View>
        {tested.map((t) => (
          <View key={t.test.key} className="flex-row items-center gap-2">
            <Text className="flex-1 font-body text-sm text-muted" numberOfLines={1}>
              {t.test.label}
            </Text>
            <DataNum className="text-sm">{t.latest!.formatted}</DataNum>
            {t.latest!.band ? (
              <Pill
                label={NORM_BAND_LABEL[t.latest!.band]}
                tone={BAND_TONE[t.latest!.band]}
                icon={null}
              />
            ) : null}
          </View>
        ))}
        {latestAward ? (
          <View className="flex-row items-center gap-2 border-t border-border pt-3">
            <Icon as={Trophy} size={14} color="muted" />
            <Text className="flex-1 font-body text-sm text-foreground" numberOfLines={1}>
              {latestAward.templateName}
              {latestAward.level ? ` · ${latestAward.level}` : ""}
              {latestAward.period ? ` · ${latestAward.period}` : ""}
            </Text>
          </View>
        ) : null}
      </Card>
    </PressableFeedback>
  );
}

/** Competition: not offered (nor fetched) where its module is off in this environment. */
export function FixturesCard(props: { teamIds: readonly Id<"team">[] }) {
  return useRouteOn("/competition") ? <FixturesCardBody {...props} /> : null;
}

/** The next fixture and the latest result for the teams the viewer follows. */
function FixturesCardBody({ teamIds }: { teamIds: readonly Id<"team">[] }) {
  const upcoming = useFixtures({ when: "upcoming" });
  const results = useFixtures({ when: "results" });
  if (upcoming.isPending || results.isPending)
    return <Skeleton className="h-24 w-full rounded-md" />;
  const mine = (list: typeof upcoming.data) =>
    (list ?? []).filter((f) => f.team && (teamIds.length === 0 || teamIds.includes(f.team.id)));
  const next = mine(upcoming.data)[0];
  const last = mine(results.data)[0];
  if (!next && !last) return null;
  const label = (f: NonNullable<typeof next>) =>
    f.away ? `${f.home.name} v ${f.away.name}` : `${f.competitionName} · ${f.roundLabel}`;
  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel="Fixtures and results"
      onPress={() => router.push("/competition")}
    >
      <Card className="gap-3">
        <View className="flex-row items-center gap-2">
          <Icon as={Trophy} size={18} color="muted" />
          <Text className="flex-1 font-body-semibold text-base text-foreground">
            Fixtures & results
          </Text>
          <Icon as={ChevronRight} mirror size={16} color="muted" />
        </View>
        {next ? (
          <View className="gap-0.5">
            <Text className="font-body text-xs text-muted">
              Next · {dayLabel(next.startsAt)} {time(next.startsAt)}
            </Text>
            <Text className="font-body-semibold text-sm text-foreground" numberOfLines={1}>
              {label(next)}
            </Text>
          </View>
        ) : null}
        {last ? (
          <View className="flex-row items-center gap-2">
            <View className="flex-1 gap-0.5">
              <Text className="font-body text-xs text-muted">Last result</Text>
              <Text className="font-body-semibold text-sm text-foreground" numberOfLines={1}>
                {label(last)}
              </Text>
            </View>
            {last.scoreLabel ? <DataNum className="text-base">{last.scoreLabel}</DataNum> : null}
            {last.outcome ? (
              <Pill
                label={last.outcome === "win" ? "Won" : last.outcome === "loss" ? "Lost" : "Drew"}
                tone={
                  last.outcome === "win"
                    ? "success"
                    : last.outcome === "loss"
                      ? "danger"
                      : "neutral"
                }
                icon={null}
              />
            ) : null}
          </View>
        ) : null}
      </Card>
    </PressableFeedback>
  );
}
