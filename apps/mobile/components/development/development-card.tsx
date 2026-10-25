import { useAthletePerformance, useAwards, useFixtures } from "@academorix/api/react";
import type { Id, NormBand } from "@academorix/domain";
import { router } from "expo-router";
import { PressableFeedback, Skeleton } from "heroui-native";
import { ChevronRight, Medal, Trophy } from "lucide-react-native";
import { Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { Card } from "@/components/ui/section";
import { DataNum } from "@/components/ui/typography";
import { dayLabel, time } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import type { AcademorixMessageKey } from "@/lib/message";

import { BAND_TONE } from "./labels";
import { useRouteOn } from "@/lib/modules";

/** Performance tests & awards: not offered (nor fetched) where its module is off in this environment. */
export function DevelopmentCard(props: { athleteId: Id<"athlete"> }) {
  return useRouteOn("/development") ? <DevelopmentCardBody {...props} /> : null;
}

const BAND_KEY: Record<NormBand, AcademorixMessageKey> = {
  excellent: "mobile.development.card.band.excellent",
  above: "mobile.development.card.band.above",
  average: "mobile.development.card.band.average",
  below: "mobile.development.card.band.below",
  well_below: "mobile.development.card.band.wellBelow",
};

/**
 * Progress-tab teaser for one athlete: latest test results with their norm band, the newest
 * award, and the next fixture / last result. Taps open the full Development screen or the
 * fixtures list. Renders nothing until there is something to show.
 */
function DevelopmentCardBody({ athleteId }: { athleteId: Id<"athlete"> }) {
  const { t } = useI18n();
  const perf = useAthletePerformance(athleteId);
  const awards = useAwards({ athleteId });
  if (perf.isPending) return <Skeleton className="h-28 w-full rounded-md" />;
  if (!perf.data) return null;
  const tested = perf.data.tests.filter((row) => row.latest).slice(0, 3);
  const pbs = perf.data.personalBests.length;
  const latestAward = awards.data?.[0] ?? null;
  if (tested.length === 0 && !latestAward) return null;
  const first = perf.data.athleteName.split(" ")[0];
  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={t("mobile.development.card.a11y", { name: first ?? "", pbs })}
      onPress={() => router.push({ pathname: "/development/[athleteId]", params: { athleteId } })}
    >
      <Card className="gap-3">
        <View className="flex-row items-center gap-2">
          <Icon as={Medal} size={18} color="muted" />
          <Text className="flex-1 font-body-semibold text-base text-foreground">
            {t("mobile.development.card.title")}
          </Text>
          {pbs ? (
            <Pill
              label={t("mobile.development.card.pbs", { count: pbs })}
              tone="success"
              icon={null}
            />
          ) : null}
          <Icon as={ChevronRight} mirror size={16} color="muted" />
        </View>
        {tested.map((row) => (
          <View key={row.test.key} className="flex-row items-center gap-2">
            <Text className="flex-1 font-body text-sm text-muted" numberOfLines={1}>
              {row.test.label}
            </Text>
            <DataNum className="text-sm">{row.latest!.formatted}</DataNum>
            {row.latest!.band ? (
              <Pill
                label={t(BAND_KEY[row.latest!.band])}
                tone={BAND_TONE[row.latest!.band]}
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
  const { t } = useI18n();
  const upcoming = useFixtures({ when: "upcoming" });
  const results = useFixtures({ when: "results" });
  if (upcoming.isPending || results.isPending)
    return <Skeleton className="h-24 w-full rounded-md" />;
  const mine = (list: typeof upcoming.data) =>
    (list ?? []).filter((f) => f.team && (teamIds.length === 0 || teamIds.includes(f.team.id)));
  // "upcoming" also carries started fixtures still waiting for a result: Next is the first ahead.
  const next = mine(upcoming.data).find((f) => Date.parse(f.startsAt) >= Date.now());
  const last = mine(results.data)[0];
  if (!next && !last) return null;
  const label = (f: NonNullable<typeof next>) =>
    f.away
      ? t("mobile.development.fixtures.versus", { home: f.home.name, away: f.away.name })
      : `${f.competitionName} · ${f.roundLabel}`;
  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={t("mobile.development.fixtures.a11y")}
      onPress={() => router.push("/competition")}
    >
      <Card className="gap-3">
        <View className="flex-row items-center gap-2">
          <Icon as={Trophy} size={18} color="muted" />
          <Text className="flex-1 font-body-semibold text-base text-foreground">
            {t("mobile.development.fixtures.title")}
          </Text>
          <Icon as={ChevronRight} mirror size={16} color="muted" />
        </View>
        {next ? (
          <View className="gap-0.5">
            <Text className="font-body text-xs text-muted">
              {t("mobile.development.fixtures.nextAt", {
                day: dayLabel(next.startsAt),
                time: time(next.startsAt),
              })}
            </Text>
            <Text className="font-body-semibold text-sm text-foreground" numberOfLines={1}>
              {label(next)}
            </Text>
          </View>
        ) : null}
        {last ? (
          <View className="flex-row items-center gap-2">
            <View className="flex-1 gap-0.5">
              <Text className="font-body text-xs text-muted">
                {t("mobile.development.fixtures.lastResult")}
              </Text>
              <Text className="font-body-semibold text-sm text-foreground" numberOfLines={1}>
                {label(last)}
              </Text>
            </View>
            {last.scoreLabel ? <DataNum className="text-base">{last.scoreLabel}</DataNum> : null}
            {last.outcome ? (
              <Pill
                label={t("mobile.development.fixtures.outcome", { outcome: last.outcome })}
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
