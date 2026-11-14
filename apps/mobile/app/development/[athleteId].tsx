import type { AwardView } from "@academorix/api";
import {
  useAthlete,
  useAthleteGradings,
  useAthletePerformance,
  useAwards,
} from "@academorix/api/react";
import { publicShareName, type Id } from "@academorix/domain";
import { isolate } from "@academorix/i18n";
import { Stack, useLocalSearchParams } from "expo-router";
import { Trophy } from "lucide-react-native";
import { Text, View } from "react-native";

import { BAND_LABEL, BAND_TONE, TREND_LABEL, TREND_TONE } from "@/components/development/labels";
import { SharePicture } from "@/components/share/share-picture";
import { SkillsLink } from "@/components/skills/skills-link";
import { AthleteEventMaps } from "@/components/studio/athlete-event-maps";
import { ShareSheet } from "@/components/share/share-sheet";
import { Empty } from "@/components/ui/empty";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { DataNum } from "@/components/ui/typography";
import { shortDate } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { useSignedIn } from "@/lib/session";
import { shareGate, shortPublicName } from "@/lib/share";

/**
 * One athlete's development (athlete, family, coach): performance-test results with norm
 * bands and trends, personal bests, and awards with the shareable certificate. Sharing a
 * minor's certificate follows the consent rule — the server refuses without it.
 */
export default function DevelopmentScreen() {
  const t = useT();
  const { athleteId } = useLocalSearchParams<{ athleteId: Id<"athlete"> }>();
  const perf = useAthletePerformance(athleteId);
  const awards = useAwards({ athleteId });
  const gradings = useAthleteGradings(athleteId);
  return (
    <QueryState query={perf}>
      {(p) => (
        <Screen
          onRefresh={() => Promise.all([perf.refetch(), awards.refetch(), gradings.refetch()])}
        >
          <Stack.Screen
            options={{
              title: t("mobile.development.title", { name: p.athleteName.split(" ")[0] ?? "" }),
            }}
          />

          {/* Skills challenges (behind video.skillsChallenges). */}
          <SkillsLink />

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
                  <Card key={row.test.key} className="gap-2">
                    <View className="flex-row items-center gap-2">
                      <Text className="flex-1 font-body-semibold text-base text-foreground">
                        {row.test.label}
                      </Text>
                      <Pill
                        label={t(TREND_LABEL[row.trend.direction])}
                        tone={TREND_TONE[row.trend.direction]}
                        icon={null}
                      />
                    </View>
                    <View className="flex-row gap-6">
                      <Stat
                        label={t("mobile.development.latest")}
                        value={row.latest?.formatted ?? "—"}
                      />
                      <Stat label={t("mobile.development.best")} value={row.bestFormatted} />
                      <Stat label={t("mobile.development.ageMedian")} value={row.median ?? "—"} />
                    </View>
                    {row.latest?.band ? (
                      <View className="flex-row items-center gap-2">
                        <Pill
                          label={t(BAND_LABEL[row.latest.band])}
                          tone={BAND_TONE[row.latest.band]}
                          icon={null}
                        />
                        {row.latest.percentile !== null ? (
                          <Text className="font-body text-xs text-muted">
                            {t("mobile.development.percentile", {
                              percentile: row.latest.percentile,
                              gender: p.gender,
                              age: p.age,
                            })}
                          </Text>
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
                          .map((h) => `${shortDate(h.recordedAt.slice(0, 10))}${h.pb ? " ★" : ""}`)
                          .join("  ·  ")}
                      </Text>
                    ) : null}
                  </Card>
                ))}
              </View>
            )}
          </Section>

          {p.personalBests.length ? (
            <Section title={t("mobile.development.personalBests")} pictogram="attendance">
              <Card className="gap-2">
                {p.personalBests.map((r) => (
                  <View key={r.id} className="flex-row items-center gap-2">
                    <Text className="flex-1 font-body text-sm text-foreground" numberOfLines={1}>
                      {p.tests.find((x) => x.test.key === r.testKey)?.test.label ?? r.testKey}
                    </Text>
                    <DataNum className="text-sm">{r.formatted}</DataNum>
                    <Text className="w-20 text-right font-body text-xs text-muted">
                      {shortDate(r.recordedAt.slice(0, 10))}
                    </Text>
                  </View>
                ))}
              </Card>
            </Section>
          ) : null}

          <AthleteEventMaps athleteId={athleteId} name={p.athleteName} />

          {gradings.data && gradings.data.length > 0 ? (
            <Section title={t("mobile.development.gradings")} pictogram="class">
              <View className="gap-2">
                {gradings.data.map((g) => (
                  <Card key={g.candidateId} className="flex-row items-center gap-3">
                    <View className="flex-1 gap-0.5">
                      <Text className="font-body-semibold text-sm text-foreground">
                        {g.toGrade ? `${g.fromGrade} → ${g.toGrade}` : g.fromGrade}
                      </Text>
                      <Text className="font-body text-xs text-muted">
                        {g.title} · {shortDate(g.heldOn)}
                      </Text>
                    </View>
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
                  </Card>
                ))}
              </View>
            </Section>
          ) : null}

          <Section title={t("mobile.development.awards")} pictogram="report">
            {awards.data && awards.data.length > 0 ? (
              <View className="gap-3">
                {awards.data.map((a) => (
                  <AwardRow key={a.id} a={a} />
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
        </Screen>
      )}
    </QueryState>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View className="gap-0.5">
      <Text className="font-body text-xs text-muted">{label}</Text>
      <DataNum className="text-base">{value}</DataNum>
    </View>
  );
}

function AwardRow({ a }: { a: AwardView }) {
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
    <Card className="gap-2">
      <View className="flex-row items-center gap-2">
        <Icon as={Trophy} size={18} color="muted" />
        <Text className="flex-1 font-body-semibold text-base text-foreground">
          {a.templateName}
          {a.level ? ` · ${a.level}` : ""}
        </Text>
      </View>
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
    </Card>
  );
}
