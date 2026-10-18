import { useCompetition } from "@academorix/api/react";
import { sport, type Id } from "@academorix/domain";
import { Stack, useLocalSearchParams } from "expo-router";
import { Table } from "heroui-native-pro";
import { Text, View } from "react-native";

import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { DataNum } from "@/components/ui/typography";
import { deciderLabel, pointsRuleLabel, roundLabel, tieBreakerLabel } from "@/lib/domain-labels";
import { useI18n } from "@/lib/i18n";

/** Numbers sit at the end edge (right in LTR, left in RTL). */
const END_EDGE = "text-end";
const NUMERIC_COLUMN = { label: END_EDGE };

/**
 * A competition's table (league / gala) on HeroUI Pro `Table`, or its knockout rounds (cup),
 * read-only. Our row stays highlighted; Table follows layout direction, so RTL mirrors columns.
 */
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
              <Table variant="secondary" animation="disable-all">
                <Table.ScrollContainer>
                  <Table.Content>
                    <Table.Header>
                      <Table.Column width={36}>#</Table.Column>
                      <Table.Column minWidth={120}>
                        {t("mobile.competition.table.team")}
                      </Table.Column>
                      <Table.Column width={44} classNames={NUMERIC_COLUMN}>
                        {gala
                          ? t("mobile.competition.table.first")
                          : t("mobile.competition.table.played")}
                      </Table.Column>
                      {!gala ? (
                        <Table.Column width={52} classNames={NUMERIC_COLUMN}>
                          +/−
                        </Table.Column>
                      ) : null}
                      <Table.Column width={52} classNames={NUMERIC_COLUMN}>
                        {t("mobile.competition.table.points")}
                      </Table.Column>
                    </Table.Header>
                    <Table.Body items={d.standings}>
                      {(r) => (
                        <Table.Row
                          id={r.entryId}
                          accessible
                          accessibilityLabel={t("mobile.competition.table.rowA11y", {
                            position: r.position,
                            name: r.name,
                            points: r.points,
                          })}
                          className={r.ours ? "bg-surface-secondary" : undefined}
                        >
                          <Table.Cell>
                            <DataNum className="text-sm">{`${r.position}${r.tied ? "=" : ""}`}</DataNum>
                          </Table.Cell>
                          <Table.Cell>
                            <Text
                              className={`text-sm text-foreground ${r.ours ? "font-body-semibold" : "font-body"}`}
                              numberOfLines={1}
                            >
                              {r.name}
                            </Text>
                          </Table.Cell>
                          <Table.Cell>
                            <DataNum className="text-right text-sm">
                              {gala ? r.firstPlaces : r.played}
                            </DataNum>
                          </Table.Cell>
                          {!gala ? (
                            <Table.Cell>
                              <DataNum className="text-right text-sm">
                                {r.diff > 0 ? `+${r.diff}` : String(r.diff)}
                              </DataNum>
                            </Table.Cell>
                          ) : null}
                          <Table.Cell>
                            <DataNum className="text-right text-sm">{r.points}</DataNum>
                          </Table.Cell>
                        </Table.Row>
                      )}
                    </Table.Body>
                  </Table.Content>
                </Table.ScrollContainer>
              </Table>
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
