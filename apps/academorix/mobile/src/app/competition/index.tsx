import type { FixtureView } from "@academorix/api";
import { useCompetitions, useFixtures, useLadders } from "@academorix/api/react";
import { router, Stack } from "expo-router";
import { ChevronRight } from "lucide-react-native";
import { View } from "react-native";

import { useNow } from "@/src/components/coach/use-now";
import { ReadNotice } from "@/src/components/development/read-notice";
import { readFailure } from "@/src/components/development/state-model";
import { Empty } from "@/src/components/ui/empty";
import { CountUp } from "@/src/components/ui/count-up";
import { HeroPoster } from "@/src/components/ui/hero-poster";
import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Rise } from "@/src/components/ui/rise";
import { Section } from "@/src/components/ui/section";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { DataNum, Eyebrow } from "@/src/components/ui/typography";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { dayLabel, time } from "@/src/functions/format.function";
import { COMPETITION_FORMAT_KEY } from "@/src/functions/domain-labels.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";
import { programmeOf } from "@/src/functions/programme.function";

/**
 * Fixtures & results for the teams the viewer follows (athlete, family, coach). A poster in the
 * next fixture's sport tone opens the screen with that fixture and the one accent action, "Open
 * fixture"; with none to come, the tone pool and an empty state. Rows take the programme stripe.
 * Coaches see a "Result due" pill on started fixtures they can score; the fixture screen takes
 * the entry. Blocks arrive in order.
 */
export default function CompetitionHome() {
  const { t } = useI18n();
  const upcoming = useFixtures({ when: "upcoming" });
  const results = useFixtures({ when: "results" });
  const comps = useCompetitions();
  const ladders = useLadders({ status: "active" });
  const online = useIsOnline();
  const now = useNow(60_000);
  return (
    <QueryState query={upcoming} title={t("mobile.queryState.title.fixtures")}>
      {(next) => {
        const first = next[0];
        return (
          <Screen
            onRefresh={() =>
              Promise.all([
                upcoming.refetch(),
                results.refetch(),
                comps.refetch(),
                ladders.refetch(),
              ])
            }
          >
            <Stack.Screen options={{ title: t("mobile.competition.title") }} />
            {first ? (
              <HeroPoster
                testID="competition.poster"
                index={0}
                programme={first.sportKey}
                eyebrow={`${dayLabel(first.startsAt)} · ${time(first.startsAt)}`}
                title={memberText(fixtureTitle(first, t))}
                action={{
                  label: t("mobile.competition.poster.open"),
                  accessibilityLabel: t("mobile.competition.poster.a11y", {
                    title: fixtureTitle(first, t),
                  }),
                  testID: "competition.poster.open",
                  onPress: () =>
                    router.push({
                      pathname: "/competition/[fixtureId]",
                      params: { fixtureId: first.id },
                    }),
                }}
              />
            ) : (
              <ToneGlow testID="competition.glow" />
            )}
            <Rise index={1}>
              <Section title={t("mobile.competition.comingUp")} pictogram="schedule">
                {next.length === 0 ? (
                  <Empty
                    illustration="empty-week"
                    title={t("mobile.competition.emptyTitle")}
                    description={t("mobile.competition.emptyBody")}
                  />
                ) : (
                  <View className="gap-3">
                    {next.slice(0, 12).map((f) => (
                      <FixtureRow key={f.id} f={f} now={now} />
                    ))}
                  </View>
                )}
              </Section>
            </Rise>
            {results.data && results.data.length > 0 ? (
              <Rise index={2}>
                <Section title={t("mobile.competition.results")} pictogram="report">
                  <View className="gap-3">
                    {results.data.slice(0, 12).map((f) => (
                      <FixtureRow key={f.id} f={f} now={now} />
                    ))}
                  </View>
                </Section>
              </Rise>
            ) : readFailure(results, online) ? (
              <Rise index={2}>
                <ReadNotice
                  testID="competition.results.error"
                  title={t("mobile.development.state.resultsFailed")}
                  error={results.error}
                  onRetry={() => void results.refetch()}
                />
              </Rise>
            ) : null}
            {ladders.data && ladders.data.length > 0 ? (
              <Rise index={3}>
                <Section title={t("mobile.ladders.title")} pictogram="report">
                  <StripeRow
                    testID="competition.ladders"
                    title={t("mobile.ladders.link", { count: ladders.data.length })}
                    subtitle={memberText(ladders.data.map((l) => l.name).join(" · "))}
                    accessibilityLabel={t("mobile.ladders.linkA11y", {
                      count: ladders.data.length,
                    })}
                    trailing={<Icon as={ChevronRight} mirror size={16} color="muted" />}
                    onPress={() => router.push("/competition/ladders")}
                  />
                </Section>
              </Rise>
            ) : readFailure(ladders, online) ? (
              <Rise index={3}>
                <ReadNotice
                  testID="competition.ladders.error"
                  title={t("mobile.queryState.title.ladders")}
                  error={ladders.error}
                  onRetry={() => void ladders.refetch()}
                />
              </Rise>
            ) : null}
            {comps.data && comps.data.length > 0 ? (
              <Rise index={4}>
                <Section title={t("mobile.competition.competitions")} pictogram="programme-team">
                  <View className="gap-3">
                    {comps.data.map((c) => (
                      <StripeRow
                        key={c.id}
                        testID={`competition.${c.id}`}
                        programme={programmeOf(c.sportKey)}
                        title={memberText(c.name)}
                        subtitle={t("mobile.competition.compSub", {
                          format: t(COMPETITION_FORMAT_KEY[c.format]),
                          played: c.played,
                          fixtures: c.fixtures,
                        })}
                        accessibilityLabel={
                          c.ourPosition
                            ? t("mobile.competition.compA11yPosition", {
                                name: c.name,
                                format: t(COMPETITION_FORMAT_KEY[c.format]),
                                position: c.ourPosition,
                              })
                            : t("mobile.competition.compA11y", {
                                name: c.name,
                                format: t(COMPETITION_FORMAT_KEY[c.format]),
                              })
                        }
                        trailing={
                          <View className="flex-row items-center gap-2">
                            {c.ourPosition ? (
                              <View className="flex-row items-baseline">
                                <Eyebrow>#</Eyebrow>
                                <CountUp value={c.ourPosition} className="text-2xl" />
                              </View>
                            ) : null}
                            <Icon as={ChevronRight} mirror size={16} color="muted" />
                          </View>
                        }
                        onPress={() =>
                          router.push({
                            pathname: "/competition/table/[competitionId]",
                            params: { competitionId: c.id },
                          })
                        }
                      />
                    ))}
                  </View>
                </Section>
              </Rise>
            ) : readFailure(comps, online) ? (
              <Rise index={4}>
                <ReadNotice
                  testID="competition.competitions.error"
                  title={t("mobile.development.state.competitionsFailed")}
                  error={comps.error}
                  onRetry={() => void comps.refetch()}
                />
              </Rise>
            ) : null}
          </Screen>
        );
      }}
    </QueryState>
  );
}

type Translate = ReturnType<typeof useI18n>["t"];

function fixtureTitle(f: FixtureView, t: Translate): string {
  return f.away
    ? t("mobile.competition.versus", { home: f.home.name, away: f.away.name })
    : `${f.competitionName} · ${f.roundLabel}`;
}

function FixtureRow({ f, now }: { f: FixtureView; now: Date }) {
  const { t } = useI18n();
  const title = fixtureTitle(f, t);
  const when = `${dayLabel(f.startsAt)} ${time(f.startsAt)}`;
  const due =
    f.status === "scheduled" && f.canEnterResult && Date.parse(f.startsAt) < now.getTime();
  const flagged = due || f.status === "postponed" || f.status === "cancelled";
  return (
    <StripeRow
      testID={`fixture.${f.id}`}
      programme={programmeOf(f.sportKey)}
      title={memberText(title)}
      subtitle={memberText(
        `${dayLabel(f.startsAt)} · ${time(f.startsAt)} · ${f.away ? f.competitionName : f.venue}`,
      )}
      accessibilityLabel={
        f.scoreLabel
          ? t("mobile.competition.fixtureA11yScore", { title, when, score: f.scoreLabel })
          : t("mobile.competition.fixtureA11y", { title, when })
      }
      trailing={
        <View className="flex-row items-center gap-2">
          {f.scoreLabel ? <DataNum className="text-base">{f.scoreLabel}</DataNum> : null}
          {f.outcome ? (
            <Pill
              label={
                f.outcome === "win"
                  ? t("mobile.competition.outcomeWin")
                  : f.outcome === "loss"
                    ? t("mobile.competition.outcomeLoss")
                    : t("mobile.competition.outcomeDraw")
              }
              tone={f.outcome === "win" ? "success" : f.outcome === "loss" ? "danger" : "neutral"}
              icon={null}
            />
          ) : null}
          <Icon as={ChevronRight} mirror size={16} color="muted" />
        </View>
      }
      footer={
        flagged ? (
          <View className="flex-row flex-wrap gap-2">
            {due ? <Pill label={t("mobile.competition.resultDue")} tone="warning" /> : null}
            {f.status === "postponed" ? (
              <Pill label={t("mobile.competition.postponed")} tone="warning" />
            ) : null}
            {f.status === "cancelled" ? (
              <Pill label={t("mobile.competition.cancelled")} tone="neutral" />
            ) : null}
          </View>
        ) : undefined
      }
      onPress={() =>
        router.push({ pathname: "/competition/[fixtureId]", params: { fixtureId: f.id } })
      }
    />
  );
}
