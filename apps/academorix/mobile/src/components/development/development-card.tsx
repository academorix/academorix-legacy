import { useAthletePerformance, useAwards, useFixtures } from "@academorix/api/react";
import type { Id, NormBand } from "@academorix/domain";
import { router } from "expo-router";
import { Skeleton } from "heroui-native";
import { ChevronRight, CloudOff, Trophy } from "lucide-react-native";
import { Text, View } from "react-native";

import { Pictogram } from "@/src/components/brand/pictogram";
import { Empty } from "@/src/components/ui/empty";
import { ERROR_COPY, errorKind } from "@/src/components/ui/error-kind";
import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { PressableScale } from "@/src/components/ui/press";
import { Rise } from "@/src/components/ui/rise";
import { Card } from "@/src/components/ui/section";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { DataNum } from "@/src/components/ui/typography";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { programmeOf } from "@/src/functions/programme.function";
import { dayLabel, time } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";
import type { AcademorixMessageKey } from "@/src/types/message.type";

import { BAND_TONE } from "./labels";
import { useRouteOn } from "@/src/functions/modules.function";

/** Performance tests & awards: not offered (nor fetched) where its module is off in this environment. */
export function DevelopmentCard(props: {
  athleteId: Id<"athlete">;
  /** A sport key or programme name: the card's stripe. None = the accent. */
  programme?: string | null;
  /** Position in the screen's arrival order; given, the card rises in once it has something to show. */
  index?: number;
}) {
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
function DevelopmentCardBody({
  athleteId,
  programme,
  index,
}: {
  athleteId: Id<"athlete">;
  programme?: string | null;
  index?: number;
}) {
  const { t } = useI18n();
  const perf = useAthletePerformance(athleteId);
  const awards = useAwards({ athleteId });
  const online = useIsOnline();
  // Paused offline or failed with nothing cached: a state with a way to retry, not a vanished card.
  if (perf.data === undefined && (perf.isError || !online || perf.fetchStatus === "paused"))
    return (
      <LoadFailed
        testID={`progress.development.${athleteId}.error`}
        title={t("mobile.family.state.developmentFailed")}
        error={perf.error}
        online={online}
        onRetry={() => void perf.refetch()}
      />
    );
  if (perf.isPending) return <Skeleton className="h-28 w-full rounded-md" />;
  if (!perf.data) return null;
  const tested = perf.data.tests.filter((row) => row.latest).slice(0, 3);
  const pbs = perf.data.personalBests.length;
  const latestAward = awards.data?.[0] ?? null;
  if (tested.length === 0 && !latestAward) return null;
  const first = perf.data.athleteName.split(" ")[0];
  const card = (
    <PressableScale
      testID={`progress.development.${athleteId}`}
      accessibilityRole="button"
      accessibilityLabel={t("mobile.development.card.a11y", { name: first ?? "", pbs })}
      onPress={() => router.push({ pathname: "/development/[athleteId]", params: { athleteId } })}
    >
      <StripeRow
        testID={`progress.development.${athleteId}.card`}
        programme={programme ? programmeOf(programme) : undefined}
        title={t("mobile.development.card.title")}
        leading={<Pictogram name="report" size={24} color="muted" />}
        trailing={
          <View className="flex-row items-center gap-2">
            {pbs ? (
              <Pill
                label={t("mobile.development.card.pbs", { count: pbs })}
                tone="success"
                icon={null}
              />
            ) : null}
            <Icon as={ChevronRight} mirror size={16} color="muted" />
          </View>
        }
      >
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
      </StripeRow>
    </PressableScale>
  );
  return index === undefined ? card : <Rise index={index}>{card}</Rise>;
}

/** A card's failed (or paused offline) load: what did not load, why, and Try again when it can help. */
function LoadFailed({
  testID,
  title,
  error,
  online,
  onRetry,
}: {
  testID: string;
  title: string;
  error: unknown;
  online: boolean;
  onRetry: () => void;
}) {
  const { t } = useI18n();
  const copy = ERROR_COPY[errorKind(error, online)];
  return (
    <Card>
      <Empty
        compact
        testID={testID}
        icon={CloudOff}
        title={title}
        description={t(copy.descriptionKey)}
        {...(copy.action === "retry"
          ? {
              actionLabel: t("mobile.queryState.retry"),
              actionTestID: `${testID}.retry`,
              onAction: onRetry,
            }
          : {})}
      />
    </Card>
  );
}

/** Competition: not offered (nor fetched) where its module is off in this environment. */
export function FixturesCard(props: { teamIds: readonly Id<"team">[]; index?: number }) {
  return useRouteOn("/competition") ? <FixturesCardBody {...props} /> : null;
}

/** The next fixture and the latest result for the teams the viewer follows. */
function FixturesCardBody({ teamIds, index }: { teamIds: readonly Id<"team">[]; index?: number }) {
  const { t } = useI18n();
  const upcoming = useFixtures({ when: "upcoming" });
  const results = useFixtures({ when: "results" });
  const online = useIsOnline();
  const failedQuery = [upcoming, results].find(
    (q) => q.data === undefined && (q.isError || !online || q.fetchStatus === "paused"),
  );
  if (failedQuery)
    return (
      <LoadFailed
        testID="progress.fixtures.error"
        title={t("mobile.family.state.fixturesFailed")}
        error={failedQuery.error}
        online={online}
        onRetry={() => void failedQuery.refetch()}
      />
    );
  if (upcoming.isPending || results.isPending)
    return <Skeleton className="h-24 w-full rounded-md" />;
  const mine = (list: typeof upcoming.data) =>
    (list ?? []).filter((f) => f.team && (teamIds.length === 0 || teamIds.includes(f.team.id)));
  const next = mine(upcoming.data)[0];
  const last = mine(results.data)[0];
  if (!next && !last) return null;
  const label = (f: NonNullable<typeof next>) =>
    f.away
      ? t("mobile.development.fixtures.versus", { home: f.home.name, away: f.away.name })
      : `${f.competitionName} · ${f.roundLabel}`;
  const card = (
    <PressableScale
      testID="progress.fixtures"
      accessibilityRole="button"
      accessibilityLabel={t("mobile.development.fixtures.a11y")}
      onPress={() => router.push("/competition")}
    >
      <StripeRow
        testID="progress.fixtures.card"
        title={t("mobile.development.fixtures.title")}
        leading={<Pictogram name="report" size={24} color="muted" />}
        trailing={<Icon as={ChevronRight} mirror size={16} color="muted" />}
      >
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
      </StripeRow>
    </PressableScale>
  );
  return index === undefined ? card : <Rise index={index}>{card}</Rise>;
}
