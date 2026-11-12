import type { FixtureView } from "@academorix/api";
import { useCompetitions, useFixtures, useLadders } from "@academorix/api/react";
import { router, Stack } from "expo-router";
import { PressableFeedback } from "heroui-native";
import { ChevronRight } from "lucide-react-native";
import { Text, View } from "react-native";

import { Empty } from "@/components/ui/empty";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { DataNum } from "@/components/ui/typography";
import { dayLabel, time } from "@/lib/format";
import { COMPETITION_FORMAT_KEY } from "@/lib/domain-labels";
import { useI18n } from "@/lib/i18n";

/**
 * Fixtures & results for the teams the viewer follows (athlete, family, coach). Coaches see a
 * "Result due" pill on started fixtures they can score; the fixture screen takes the entry.
 */
export default function CompetitionHome() {
  const { t } = useI18n();
  const upcoming = useFixtures({ when: "upcoming" });
  const results = useFixtures({ when: "results" });
  const comps = useCompetitions();
  const ladders = useLadders({ status: "active" });
  return (
    <QueryState query={upcoming}>
      {(next) => (
        <Screen
          onRefresh={() =>
            Promise.all([upcoming.refetch(), results.refetch(), comps.refetch(), ladders.refetch()])
          }
        >
          <Stack.Screen options={{ title: t("mobile.competition.title") }} />
          <Section title={t("mobile.competition.comingUp")} pictogram="schedule">
            {next.length === 0 ? (
              <Empty
                illustration="empty-week"
                title={t("mobile.competition.emptyTitle")}
                description={t("mobile.competition.emptyBody")}
              />
            ) : (
              <View className="overflow-hidden rounded-md border border-border bg-surface">
                {next.slice(0, 12).map((f, i) => (
                  <FixtureRow key={f.id} f={f} first={i === 0} />
                ))}
              </View>
            )}
          </Section>
          {results.data && results.data.length > 0 ? (
            <Section title={t("mobile.competition.results")} pictogram="report">
              <View className="overflow-hidden rounded-md border border-border bg-surface">
                {results.data.slice(0, 12).map((f, i) => (
                  <FixtureRow key={f.id} f={f} first={i === 0} />
                ))}
              </View>
            </Section>
          ) : null}
          {ladders.data && ladders.data.length > 0 ? (
            <Section title={t("mobile.ladders.title")} pictogram="report">
              <PressableFeedback
                accessibilityRole="button"
                accessibilityLabel={t("mobile.ladders.linkA11y", { count: ladders.data.length })}
                onPress={() => router.push("/competition/ladders")}
              >
                <Card className="flex-row items-center gap-3">
                  <View className="flex-1 gap-0.5">
                    <Text className="font-body-semibold text-base text-foreground">
                      {t("mobile.ladders.link", { count: ladders.data.length })}
                    </Text>
                    <Text className="font-body text-xs text-muted" numberOfLines={1}>
                      {ladders.data.map((l) => l.name).join(" · ")}
                    </Text>
                  </View>
                  <Icon as={ChevronRight} mirror size={16} color="muted" />
                </Card>
              </PressableFeedback>
            </Section>
          ) : null}
          {comps.data && comps.data.length > 0 ? (
            <Section title={t("mobile.competition.competitions")} pictogram="programme-team">
              <View className="gap-3">
                {comps.data.map((c) => (
                  <PressableFeedback
                    key={c.id}
                    accessibilityRole="button"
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
                    onPress={() =>
                      router.push({
                        pathname: "/competition/table/[competitionId]",
                        params: { competitionId: c.id },
                      })
                    }
                  >
                    <Card className="flex-row items-center gap-3">
                      <View className="flex-1 gap-0.5">
                        <Text className="font-body-semibold text-base text-foreground">
                          {c.name}
                        </Text>
                        <Text className="font-body text-xs text-muted">
                          {t("mobile.competition.compSub", {
                            format: t(COMPETITION_FORMAT_KEY[c.format]),
                            played: c.played,
                            fixtures: c.fixtures,
                          })}
                        </Text>
                      </View>
                      {c.ourPosition ? (
                        <DataNum className="text-lg">#{c.ourPosition}</DataNum>
                      ) : null}
                      <Icon as={ChevronRight} mirror size={16} color="muted" />
                    </Card>
                  </PressableFeedback>
                ))}
              </View>
            </Section>
          ) : null}
        </Screen>
      )}
    </QueryState>
  );
}

function FixtureRow({ f, first }: { f: FixtureView; first: boolean }) {
  const { t } = useI18n();
  const title = f.away
    ? t("mobile.competition.versus", { home: f.home.name, away: f.away.name })
    : `${f.competitionName} · ${f.roundLabel}`;
  const due = f.status === "scheduled" && f.canEnterResult && Date.parse(f.startsAt) < Date.now();
  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={
        f.scoreLabel
          ? t("mobile.competition.fixtureA11yScore", {
              title,
              when: `${dayLabel(f.startsAt)} ${time(f.startsAt)}`,
              score: f.scoreLabel,
            })
          : t("mobile.competition.fixtureA11y", {
              title,
              when: `${dayLabel(f.startsAt)} ${time(f.startsAt)}`,
            })
      }
      onPress={() =>
        router.push({ pathname: "/competition/[fixtureId]", params: { fixtureId: f.id } })
      }
      className={`flex-row items-center gap-3 px-4 py-3 ${first ? "" : "border-t border-border"}`}
    >
      <View className="flex-1 gap-0.5">
        <Text numberOfLines={1} className="font-body-semibold text-base text-foreground">
          {title}
        </Text>
        <Text className="font-body text-xs text-muted" numberOfLines={1}>
          {dayLabel(f.startsAt)} · {time(f.startsAt)} · {f.away ? f.competitionName : f.venue}
        </Text>
        {due ? <Pill label={t("mobile.competition.resultDue")} tone="warning" /> : null}
        {f.status === "postponed" ? (
          <Pill label={t("mobile.competition.postponed")} tone="warning" />
        ) : null}
        {f.status === "cancelled" ? (
          <Pill label={t("mobile.competition.cancelled")} tone="neutral" />
        ) : null}
      </View>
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
    </PressableFeedback>
  );
}
