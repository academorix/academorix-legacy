import type { FixtureView } from "@academorix/api";
import { useCompetitions, useFixtures } from "@academorix/api/react";
import { COMPETITION_FORMAT_LABEL } from "@academorix/domain";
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

/**
 * Fixtures & results for the teams the viewer follows (athlete, family, coach). Coaches see a
 * "Result due" pill on started fixtures they can score; the fixture screen takes the entry.
 */
export default function CompetitionHome() {
  const upcoming = useFixtures({ when: "upcoming" });
  const results = useFixtures({ when: "results" });
  const comps = useCompetitions();
  return (
    <QueryState query={upcoming}>
      {(next) => (
        <Screen
          onRefresh={() => Promise.all([upcoming.refetch(), results.refetch(), comps.refetch()])}
        >
          <Stack.Screen options={{ title: "Fixtures & results" }} />
          <Section title="Coming up" pictogram="schedule">
            {next.length === 0 ? (
              <Empty
                illustration="empty-week"
                title="No fixtures to come"
                description="New fixtures appear here and on the schedule."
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
            <Section title="Results" pictogram="report">
              <View className="overflow-hidden rounded-md border border-border bg-surface">
                {results.data.slice(0, 12).map((f, i) => (
                  <FixtureRow key={f.id} f={f} first={i === 0} />
                ))}
              </View>
            </Section>
          ) : null}
          {comps.data && comps.data.length > 0 ? (
            <Section title="Competitions" pictogram="programme-team">
              <View className="gap-3">
                {comps.data.map((c) => (
                  <PressableFeedback
                    key={c.id}
                    accessibilityRole="button"
                    accessibilityLabel={`${c.name}, ${COMPETITION_FORMAT_LABEL[c.format]}${c.ourPosition ? `, position ${c.ourPosition}` : ""}`}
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
                          {COMPETITION_FORMAT_LABEL[c.format]} · {c.played}/{c.fixtures} played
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
  const title = f.away
    ? `${f.home.name} v ${f.away.name}`
    : `${f.competitionName} · ${f.roundLabel}`;
  const due = f.status === "scheduled" && f.canEnterResult && Date.parse(f.startsAt) < Date.now();
  return (
    <PressableFeedback
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${dayLabel(f.startsAt)} ${time(f.startsAt)}${f.scoreLabel ? `, ${f.scoreLabel}` : ""}`}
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
        {due ? <Pill label="Result due" tone="warning" /> : null}
        {f.status === "postponed" ? <Pill label="Postponed" tone="warning" /> : null}
      </View>
      {f.scoreLabel ? <DataNum className="text-base">{f.scoreLabel}</DataNum> : null}
      {f.outcome ? (
        <Pill
          label={f.outcome === "win" ? "W" : f.outcome === "loss" ? "L" : "D"}
          tone={f.outcome === "win" ? "success" : f.outcome === "loss" ? "danger" : "neutral"}
          icon={null}
        />
      ) : null}
      <Icon as={ChevronRight} mirror size={16} color="muted" />
    </PressableFeedback>
  );
}
