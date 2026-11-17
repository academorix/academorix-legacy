import { useCompetition } from "@academorix/api/react";
import { sport, type Id } from "@academorix/domain";
import { Stack, useLocalSearchParams } from "expo-router";
import { Table } from "heroui-native-pro";
import { Text, View } from "react-native";

import { programmeTone } from "@/components/brand/programme-tone";
import { CountUp } from "@/components/ui/count-up";
import { HeroPoster } from "@/components/ui/hero-poster";
import { Rise } from "@/components/ui/rise";
import { QueryState, Screen } from "@/components/ui/screen";
import { Section } from "@/components/ui/section";
import { StripeRow } from "@/components/ui/stripe-row";
import { DataNum, Eyebrow } from "@/components/ui/typography";
import { deciderLabel, pointsRuleLabel, roundLabel, tieBreakerLabel } from "@/lib/domain-labels";
import { useI18n } from "@/lib/i18n";
import { programmeOf } from "@/lib/programme";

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
        const tone = programmeTone(d.competition.sportKey);
        const programme = programmeOf(d.competition.sportKey);
        const ours = d.standings?.find((r) => r.ours);
        return (
          <Screen onRefresh={q.refetch}>
            <Stack.Screen options={{ title: d.competition.name }} />
            <HeroPoster
              index={0}
              testID="competition.table.poster"
              programme={d.competition.sportKey}
              eyebrow={d.competition.name}
              title={
                d.standings
                  ? t("mobile.competition.table.poster.table")
                  : t("mobile.competition.table.poster.rounds")
              }
            />
            {ours ? (
              <Rise index={1} className="flex-row gap-3">
                <Stat
                  testID="competition.table.place"
                  label={t("mobile.competition.table.ourPlace")}
                  value={ours.position}
                />
                <Stat
                  testID="competition.table.points"
                  label={t("mobile.competition.table.points")}
                  value={ours.points}
                />
              </Rise>
            ) : null}
            <Rise index={2}>
              <Text className="px-1 font-body text-xs text-muted">
                {pointsRuleLabel(t, d.rules.points)}
                {d.rules.tieBreakers.length
                  ? ` · ${t("mobile.competition.table.ties", { rules: d.rules.tieBreakers.map((r) => tieBreakerLabel(t, r)).join(", ") })}`
                  : ""}
              </Text>
            </Rise>
            {d.standings ? (
              <Rise index={3}>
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
                            testID={`competition.table.row.${r.entryId}`}
                            className={
                              r.ours ? `border-s-4 bg-surface-secondary ${tone.ring}` : undefined
                            }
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
              </Rise>
            ) : (
              d.rounds.map((round, i) => (
                <Rise key={round.round} index={i + 3}>
                  <Section title={roundLabel(t, round.label)} pictogram="report">
                    {round.fixtures.map((f) => (
                      <StripeRow
                        key={f.id}
                        testID={`competition.table.fixture.${f.id}`}
                        programme={programme}
                        title={t("mobile.competition.versus", {
                          home: f.home.name,
                          away: f.away?.name ?? t("mobile.competition.table.bye"),
                        })}
                        trailing={<DataNum className="text-base">{f.scoreLabel ?? "—"}</DataNum>}
                      />
                    ))}
                  </Section>
                </Rise>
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

/** One of our figures on the table: a label over a number that counts up once. */
function Stat({ label, value, testID }: { label: string; value: number; testID: string }) {
  return (
    <View
      testID={testID}
      accessible
      accessibilityLabel={`${label}: ${value}`}
      className="flex-1 gap-1 rounded-md border border-border bg-surface p-4"
    >
      <Eyebrow>{label}</Eyebrow>
      <CountUp value={value} className="text-4xl" />
    </View>
  );
}
