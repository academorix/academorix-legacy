import type { AwardView } from "@academorix/api";
import {
  useAthlete,
  useAthleteGradings,
  useAthletePerformance,
  useAwards,
} from "@academorix/api/react";
import { isNotAvailable } from "@academorix/api";
import { publicShareName, type Id } from "@academorix/domain";
import { isolate } from "@academorix/i18n";
import { Stack, useLocalSearchParams } from "expo-router";
import { Trophy } from "lucide-react-native";
import { Text, View } from "react-native";

import { ReadSection } from "@/src/components/development/read-section";
import { readFailure } from "@/src/components/development/state-model";
import {
  BAND_LABEL,
  BAND_TONE,
  TREND_LABEL,
  TREND_TONE,
} from "@/src/components/development/labels";
import { SharePicture } from "@/src/components/share/share-picture";
import { SkillsLink } from "@/src/components/skills/skills-link";
import { AthleteEventMaps } from "@/src/components/studio/athlete-event-maps";
import { ShareSheet } from "@/src/components/share/share-sheet";
import { Empty } from "@/src/components/ui/empty";
import { HeroPoster } from "@/src/components/ui/hero-poster";
import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { Rise } from "@/src/components/ui/rise";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Card, Section } from "@/src/components/ui/section";
import { StatTile } from "@/src/components/ui/stat-tile";
import { SpeedBars } from "@/src/components/ui/speed-bars";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { useToneColour } from "@/src/components/ui/use-tone-colour";
import { DataNum } from "@/src/components/ui/typography";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { shortDate } from "@/src/functions/format.function";
import { useT } from "@/src/components/i18n/i18n";
import { useModuleOn } from "@/src/functions/modules.function";
import { programmeOf, type Programme } from "@/src/functions/programme.function";
import { useSignedIn } from "@/src/components/session/session";
import { shareGate, shortPublicName } from "@/src/functions/share.function";

/**
 * One athlete's development (athlete, family, coach): performance-test results with norm
 * bands and trends, personal bests, and awards with the shareable certificate. Sharing a
 * minor's certificate follows the consent rule — the server refuses without it.
 * A poster in the athlete's programme tone opens it, three counts follow (they count up once),
 * and each test, grading and award is a stripe row in that programme; percentile bars fill once.
 */
export default function DevelopmentScreen() {
  const t = useT();
  const { athleteId } = useLocalSearchParams<{ athleteId: Id<"athlete"> }>();
  const perf = useAthletePerformance(athleteId);
  // Awards follow their own module (the server refuses them while off): off counts as none.
  const awardsOn = useModuleOn("awards");
  const awards = useAwards({ athleteId }, awardsOn);
  const gradings = useAthleteGradings(athleteId);
  const online = useIsOnline();
  // The awards read decides the count and the section: unknown is not "none" (a switched-off module is a fact).
  const awardsKnown = !awardsOn || awards.data !== undefined || isNotAvailable(awards.error);
  return (
    <QueryState query={perf} title={t("mobile.queryState.title.progress")}>
      {(p) => {
        const sportKey = p.sports[0] ?? null;
        const programme = sportKey ? programmeOf(sportKey) : undefined;
        const first = p.athleteName.split(" ")[0] ?? "";
        const tested = p.tests.filter((row) => row.latest).length;
        return (
          <Screen
            onRefresh={() => Promise.all([perf.refetch(), awards.refetch(), gradings.refetch()])}
          >
            <Stack.Screen options={{ title: t("mobile.development.title", { name: first }) }} />
            <ToneGlow testID="development.glow" programme={sportKey} />

            <HeroPoster
              index={0}
              testID="development.poster"
              programme={sportKey}
              eyebrow={t("mobile.development.testResults")}
              title={t("mobile.development.title", { name: first })}
            />

            {/* The three counts: tests with a result, personal bests, awards. */}
            <Rise index={1} className="flex-row gap-3">
              <StatTile
                testID="development.count.tests"
                count
                eyebrow
                labelLines={2}
                a11yJoin="comma"
                className="min-w-0 gap-1 rounded-lg px-3 py-3"
                valueClassName="text-3xl leading-8"
                label={t("mobile.development.testResults")}
                value={tested}
              />
              <StatTile
                testID="development.count.pbs"
                count
                eyebrow
                labelLines={2}
                a11yJoin="comma"
                className="min-w-0 gap-1 rounded-lg px-3 py-3"
                valueClassName="text-3xl leading-8"
                label={t("mobile.development.personalBests")}
                value={p.personalBests.length}
              />
              <StatTile
                testID="development.count.awards"
                count
                eyebrow
                labelLines={2}
                a11yJoin="comma"
                className="min-w-0 gap-1 rounded-lg px-3 py-3"
                valueClassName="text-3xl leading-8"
                label={t("mobile.development.awards")}
                value={awardsKnown ? (awards.data?.length ?? 0) : null}
                {...(awardsKnown
                  ? {}
                  : {
                      a11yLabel: `${t("mobile.development.awards")}: ${t("mobile.development.state.statsUnknown")}`,
                    })}
              />
            </Rise>

            {/* Skills challenges (behind video.skillsChallenges). */}
            <SkillsLink programme={sportKey} index={2} />

            <Rise index={3}>
              <Section title={t("mobile.development.testResults")} pictogram="report">
                {p.tests.length === 0 ? (
                  <Empty
                    illustration="empty-week"
                    title={t("mobile.development.noTestsTitle")}
                    description={t("mobile.development.noTestsBody")}
                  />
                ) : (
                  <View className="gap-3">
                    {p.tests.map((row) => (
                      <StripeRow
                        key={row.test.key}
                        testID={`development.test.${row.test.key}`}
                        programme={programme}
                        title={row.test.label}
                        trailing={
                          <Pill
                            label={t(TREND_LABEL[row.trend.direction])}
                            tone={TREND_TONE[row.trend.direction]}
                            icon={null}
                          />
                        }
                      >
                        <View className="flex-row gap-6">
                          <Stat
                            label={t("mobile.development.latest")}
                            value={row.latest?.formatted ?? "—"}
                          />
                          <Stat label={t("mobile.development.best")} value={row.bestFormatted} />
                          <Stat
                            label={t("mobile.development.ageMedian")}
                            value={row.median ?? "—"}
                          />
                        </View>
                        {row.latest?.band ? (
                          <View className="gap-2">
                            <View className="flex-row flex-wrap items-center gap-2">
                              <Pill
                                label={t(BAND_LABEL[row.latest.band])}
                                tone={BAND_TONE[row.latest.band]}
                                icon={null}
                              />
                              {row.latest.percentile !== null ? (
                                <Text className="flex-shrink font-body text-xs text-muted">
                                  {t("mobile.development.percentile", {
                                    percentile: row.latest.percentile,
                                    gender: p.gender,
                                    age: p.age,
                                  })}
                                </Text>
                              ) : null}
                            </View>
                            {row.latest.percentile !== null ? (
                              <PercentileBar
                                value={row.latest.percentile}
                                programme={sportKey}
                                label={t("mobile.development.percentile", {
                                  percentile: row.latest.percentile,
                                  gender: p.gender,
                                  age: p.age,
                                })}
                                testID={`development.bar.${row.test.key}`}
                              />
                            ) : null}
                          </View>
                        ) : null}
                        {row.history.length > 1 ? (
                          <Text
                            className="font-body text-xs text-muted"
                            accessibilityLabel={t("mobile.development.historyA11y", {
                              values: row.history.map((h) => h.value).join(", "),
                            })}
                          >
                            {row.history
                              .map(
                                (h) => `${shortDate(h.recordedAt.slice(0, 10))}${h.pb ? " ★" : ""}`,
                              )
                              .join("  ·  ")}
                          </Text>
                        ) : null}
                      </StripeRow>
                    ))}
                  </View>
                )}
              </Section>
            </Rise>

            {p.personalBests.length ? (
              <Rise index={4}>
                <Section title={t("mobile.development.personalBests")} pictogram="attendance">
                  <Card className="gap-2">
                    {p.personalBests.map((r) => (
                      <View key={r.id} className="flex-row items-center gap-2">
                        <Text
                          className="flex-1 font-body text-sm text-foreground"
                          numberOfLines={1}
                        >
                          {p.tests.find((x) => x.test.key === r.testKey)?.test.label ?? r.testKey}
                        </Text>
                        <DataNum className="text-sm">{r.formatted}</DataNum>
                        <Text className="w-20 text-end font-body text-xs text-muted">
                          {shortDate(r.recordedAt.slice(0, 10))}
                        </Text>
                      </View>
                    ))}
                  </Card>
                </Section>
              </Rise>
            ) : null}

            <AthleteEventMaps athleteId={athleteId} name={p.athleteName} />

            {gradings.data && gradings.data.length > 0 ? (
              <Rise index={5}>
                <Section title={t("mobile.development.gradings")} pictogram="class">
                  <View className="gap-2">
                    {gradings.data.map((g) => (
                      <StripeRow
                        key={g.candidateId}
                        testID={`development.grading.${g.candidateId}`}
                        programme={programme}
                        title={g.toGrade ? `${g.fromGrade} → ${g.toGrade}` : g.fromGrade}
                        subtitle={`${g.title} · ${shortDate(g.heldOn)}`}
                        trailing={
                          <Pill
                            label={
                              g.outcome === "passed"
                                ? t("mobile.gradings.outcome.passed")
                                : g.outcome === "failed"
                                  ? t("mobile.gradings.outcome.failed")
                                  : t("mobile.gradings.outcome.absent")
                            }
                            tone={g.outcome === "passed" ? "success" : "neutral"}
                          />
                        }
                      />
                    ))}
                  </View>
                </Section>
              </Rise>
            ) : readFailure(gradings, online) ? (
              <Rise index={5}>
                <ReadSection
                  query={gradings}
                  title={t("mobile.queryState.title.gradings")}
                  testID="development.gradings"
                />
              </Rise>
            ) : null}

            <Rise index={6}>
              <Section title={t("mobile.development.awards")} pictogram="report">
                {!awardsKnown ? (
                  <ReadSection
                    query={awards}
                    title={t("mobile.development.state.awardsFailed")}
                    testID="development.awards"
                    rows={1}
                  />
                ) : awards.data && awards.data.length > 0 ? (
                  <View className="gap-3">
                    {awards.data.map((a) => (
                      <AwardRow key={a.id} a={a} programme={programme} />
                    ))}
                  </View>
                ) : (
                  <Empty
                    illustration="team-pennant"
                    title={t("mobile.development.noAwardsTitle")}
                    description={t("mobile.development.noAwardsBody")}
                  />
                )}
              </Section>
            </Rise>
          </Screen>
        );
      }}
    </QueryState>
  );
}

/** The percentile as a bar that fills once, in the athlete's programme tone. The sentence beside it says the number. */
function PercentileBar({
  value,
  programme,
  label,
  testID,
}: {
  value: number;
  programme: string | null;
  label: string;
  testID: string;
}) {
  const colour = useToneColour(programme);
  return <SpeedBars value={value} color={colour} label={label} showValue={false} testID={testID} />;
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View className="gap-0.5">
      <Text className="font-body text-xs text-muted">{label}</Text>
      <DataNum className="text-base">{value}</DataNum>
    </View>
  );
}

function AwardRow({ a, programme }: { a: AwardView; programme: Programme | undefined }) {
  const t = useT();
  const { me } = useSignedIn();
  const athlete = useAthlete(a.athleteId);
  // The server's answer (consent, revoked) decides; the viewer only hides a minor's own share.
  const self = me.athleteId === a.athleteId;
  const gate = shareGate({ decision: a.share, viewerIsSubject: self });
  const short = shortPublicName({ minor: a.share.minor, viewerIsSubject: self });
  const person = athlete.data?.athlete;
  const name = person ? publicShareName(person.firstName, person.lastName, short) : null;
  const detail = [a.level, a.period].filter(Boolean).join(" · ") || null;
  const date = shortDate(a.issuedAt.slice(0, 10));
  return (
    <StripeRow
      testID={`development.award.${a.id}`}
      programme={programme}
      title={`${a.templateName}${a.level ? ` · ${a.level}` : ""}`}
      leading={<Icon as={Trophy} size={20} color="muted" />}
    >
      <Text className="font-body text-sm text-foreground">{a.certificate.body}</Text>
      <Text className="font-body text-xs text-muted">
        {a.period ? `${a.period} · ` : ""}
        {date} · {a.issuedByName}
      </Text>
      {/* The note (no consent, revoked, a minor's own) shows at once; the button needs the name. */}
      {gate.kind !== "allowed" || name ? (
        <ShareSheet
          subject={{ kind: "award", awardId: a.id }}
          gate={gate}
          label={t("mobile.share.button.award")}
          publicName={name}
          text={t("mobile.share.text.award", { name: isolate(name ?? ""), award: a.templateName })}
          title={a.templateName}
          reason={a.share.reason}
          picture={
            <SharePicture
              icon={Trophy}
              eyebrow={t("mobile.share.eyebrow.award")}
              headline={a.templateName}
              detail={detail}
              name={name}
              date={date}
            />
          }
        />
      ) : null}
    </StripeRow>
  );
}
