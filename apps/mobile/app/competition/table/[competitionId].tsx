import { useCompetition } from "@academorix/api/react";
import { sport, type Id } from "@academorix/domain";
import { Stack, useLocalSearchParams } from "expo-router";
import { Text, View } from "react-native";

import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { DataNum } from "@/components/ui/typography";
import { deciderLabel, pointsRuleLabel, roundLabel, tieBreakerLabel } from "@/lib/domain-labels";
import { useI18n } from "@/lib/i18n";

/** A competition's table (league / gala) or its knockout rounds (cup), read-only. */
export default function CompetitionTable() {
  const { t } = useI18n();
  const { competitionId } = useLocalSearchParams<{ competitionId: Id<"competition"> }>();
  const q = useCompetition(competitionId);
  return (
    <QueryState query={q}>
      {(d) => {
        const cfg = sport(d.competition.sportKey).competition;
        const gala = d.competition.format === "gala";
        return (
          <Screen onRefresh={q.refetch}>
            <Stack.Screen options={{ title: d.competition.name }} />
            <Text className="font-body text-xs text-muted">
              {pointsRuleLabel(t, d.rules.points)}
              {d.rules.tieBreakers.length
                ? ` · ${t("mobile.competition.table.ties", { rules: d.rules.tieBreakers.map((r) => tieBreakerLabel(t, r)).join(", ") })}`
                : ""}
            </Text>
            {d.standings ? (
              <Card className="gap-0 p-0">
                <View className="flex-row border-b border-border px-3 py-2">
                  <Text className="w-7 font-body text-xs text-muted">#</Text>
                  <Text className="flex-1 font-body text-xs text-muted">
                    {t("mobile.competition.table.team")}
                  </Text>
                  <Text className="w-8 text-right font-body text-xs text-muted">
                    {gala
                      ? t("mobile.competition.table.first")
                      : t("mobile.competition.table.played")}
                  </Text>
                  {!gala ? (
                    <Text className="w-10 text-right font-body text-xs text-muted">+/−</Text>
                  ) : null}
                  <Text className="w-10 text-right font-body text-xs text-muted">
                    {t("mobile.competition.table.points")}
                  </Text>
                </View>
                {d.standings.map((r) => (
                  <View
                    key={r.entryId}
                    accessibilityLabel={t("mobile.competition.table.rowA11y", {
                      position: r.position,
                      name: r.name,
                      points: r.points,
                    })}
                    className={`flex-row items-center px-3 py-2.5 ${r.ours ? "bg-surface-secondary" : ""}`}
                  >
                    <DataNum className="w-7 text-sm">{`${r.position}${r.tied ? "=" : ""}`}</DataNum>
                    <Text
                      className={`flex-1 text-sm text-foreground ${r.ours ? "font-body-semibold" : "font-body"}`}
                      numberOfLines={1}
                    >
                      {r.name}
                    </Text>
                    <DataNum className="w-8 text-right text-sm">
                      {gala ? r.firstPlaces : r.played}
                    </DataNum>
                    {!gala ? (
                      <DataNum className="w-10 text-right text-sm">
                        {r.diff > 0 ? `+${r.diff}` : String(r.diff)}
                      </DataNum>
                    ) : null}
                    <DataNum className="w-10 text-right text-sm">{r.points}</DataNum>
                  </View>
                ))}
              </Card>
            ) : (
              d.rounds.map((round) => (
                <Section key={round.round} title={roundLabel(t, round.label)} pictogram="report">
                  <Card className="gap-2">
                    {round.fixtures.map((f) => (
                      <View key={f.id} className="flex-row items-center gap-2">
                        <Text
                          className="flex-1 font-body text-sm text-foreground"
                          numberOfLines={1}
                        >
                          {t("mobile.competition.versus", {
                            home: f.home.name,
                            away: f.away?.name ?? t("mobile.competition.table.bye"),
                          })}
                        </Text>
                        <DataNum className="text-sm">{f.scoreLabel ?? "—"}</DataNum>
                      </View>
                    ))}
                  </Card>
                </Section>
              ))
            )}
            {cfg.knockoutDecider && d.competition.format === "cup" ? (
              <Text className="font-body text-xs text-muted">
                {t("mobile.competition.table.levelTies", {
                  decider: deciderLabel(t, cfg.knockoutDecider).toLowerCase(),
                })}
              </Text>
            ) : null}
          </Screen>
        );
      }}
    </QueryState>
  );
}
