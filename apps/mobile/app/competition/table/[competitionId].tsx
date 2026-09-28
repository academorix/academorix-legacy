import { useCompetition } from "@academorix/api/react";
import { sport, type Id } from "@academorix/domain";
import { Stack, useLocalSearchParams } from "expo-router";
import { Text, View } from "react-native";

import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { DataNum } from "@/components/ui/typography";

/** A competition's table (league / gala) or its knockout rounds (cup), read-only. */
export default function CompetitionTable() {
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
              {d.rules.points}
              {d.rules.tieBreakers.length ? ` · ties: ${d.rules.tieBreakers.join(", ")}` : ""}
            </Text>
            {d.standings ? (
              <Card className="gap-0 p-0">
                <View className="flex-row border-b border-border px-3 py-2">
                  <Text className="w-7 font-body text-xs text-muted">#</Text>
                  <Text className="flex-1 font-body text-xs text-muted">Team</Text>
                  <Text className="w-8 text-right font-body text-xs text-muted">
                    {gala ? "1st" : "P"}
                  </Text>
                  {!gala ? (
                    <Text className="w-10 text-right font-body text-xs text-muted">+/−</Text>
                  ) : null}
                  <Text className="w-10 text-right font-body text-xs text-muted">Pts</Text>
                </View>
                {d.standings.map((r) => (
                  <View
                    key={r.entryId}
                    accessibilityLabel={`${r.position}, ${r.name}, ${r.points} points`}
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
                <Section key={round.round} title={round.label} pictogram="report">
                  <Card className="gap-2">
                    {round.fixtures.map((f) => (
                      <View key={f.id} className="flex-row items-center gap-2">
                        <Text
                          className="flex-1 font-body text-sm text-foreground"
                          numberOfLines={1}
                        >
                          {f.home.name} v {f.away?.name ?? "bye"}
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
                Level ties: {cfg.knockoutDecider.toLowerCase()}.
              </Text>
            ) : null}
          </Screen>
        );
      }}
    </QueryState>
  );
}
