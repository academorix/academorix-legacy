import type { AwardView } from "@academorix/api";
import { isApiError } from "@academorix/api";
import { useAthletePerformance, useAwards, useShareAward } from "@academorix/api/react";
import { NORM_BAND_LABEL, type Id } from "@academorix/domain";
import { Stack, useLocalSearchParams } from "expo-router";
import { Button, useToast } from "heroui-native";
import { Lock, Share2, Trophy } from "lucide-react-native";
import { Share, Text, View } from "react-native";

import { BAND_TONE, TREND_LABEL, TREND_TONE } from "@/components/development/labels";
import { Empty } from "@/components/ui/empty";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { DataNum } from "@/components/ui/typography";
import { shortDate } from "@/lib/format";

/**
 * One athlete's development (athlete, family, coach): performance-test results with norm
 * bands and trends, personal bests, and awards with the shareable certificate. Sharing a
 * minor's certificate follows the consent rule — the server refuses without it.
 */
export default function DevelopmentScreen() {
  const { athleteId } = useLocalSearchParams<{ athleteId: Id<"athlete"> }>();
  const perf = useAthletePerformance(athleteId);
  const awards = useAwards({ athleteId });
  return (
    <QueryState query={perf}>
      {(p) => (
        <Screen onRefresh={() => Promise.all([perf.refetch(), awards.refetch()])}>
          <Stack.Screen options={{ title: `${p.athleteName.split(" ")[0]}'s development` }} />

          <Section title="Test results" pictogram="report">
            {p.tests.length === 0 ? (
              <Empty
                illustration="empty-week"
                title="No tests yet"
                description="Results appear here after the next testing session."
              />
            ) : (
              <View className="gap-3">
                {p.tests.map((t) => (
                  <Card key={t.test.key} className="gap-2">
                    <View className="flex-row items-center gap-2">
                      <Text className="flex-1 font-body-semibold text-base text-foreground">
                        {t.test.label}
                      </Text>
                      <Pill
                        label={TREND_LABEL[t.trend.direction]}
                        tone={TREND_TONE[t.trend.direction]}
                        icon={null}
                      />
                    </View>
                    <View className="flex-row gap-6">
                      <Stat label="Latest" value={t.latest?.formatted ?? "—"} />
                      <Stat label="Best" value={t.bestFormatted} />
                      <Stat label="Age median" value={t.median ?? "—"} />
                    </View>
                    {t.latest?.band ? (
                      <View className="flex-row items-center gap-2">
                        <Pill
                          label={NORM_BAND_LABEL[t.latest.band]}
                          tone={BAND_TONE[t.latest.band]}
                          icon={null}
                        />
                        {t.latest.percentile !== null ? (
                          <Text className="font-body text-xs text-muted">
                            Better than {t.latest.percentile}% of{" "}
                            {p.gender === "female" ? "girls" : "boys"} aged {p.age}
                          </Text>
                        ) : null}
                      </View>
                    ) : null}
                    {t.history.length > 1 ? (
                      <Text
                        className="font-body text-xs text-muted"
                        accessibilityLabel={`History: ${t.history.map((h) => h.value).join(", ")}`}
                      >
                        {t.history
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
            <Section title="Personal bests" pictogram="attendance">
              <Card className="gap-2">
                {p.personalBests.map((r) => (
                  <View key={r.id} className="flex-row items-center gap-2">
                    <Text className="flex-1 font-body text-sm text-foreground" numberOfLines={1}>
                      {p.tests.find((t) => t.test.key === r.testKey)?.test.label ?? r.testKey}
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

          <Section title="Awards" pictogram="report">
            {awards.data && awards.data.length > 0 ? (
              <View className="gap-3">
                {awards.data.map((a) => (
                  <AwardRow key={a.id} a={a} />
                ))}
              </View>
            ) : (
              <Empty
                illustration="team-pennant"
                title="No awards yet"
                description="Awards and certificates will show up here."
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
  const share = useShareAward();
  const { toast } = useToast();
  const onShare = () =>
    share.mutate(a.id, {
      onSuccess: (s) => void Share.share({ message: s.text, title: s.certificate.title }),
      onError: (e) =>
        toast.show({
          variant: "danger",
          label: "Can't share",
          description: isApiError(e) ? e.message : "Try again.",
        }),
    });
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
        {shortDate(a.issuedAt.slice(0, 10))} · {a.issuedByName}
      </Text>
      {a.share.allowed ? (
        <Button
          size="sm"
          variant="secondary"
          onPress={onShare}
          isDisabled={share.isPending}
          className="self-start"
        >
          <Icon as={Share2} size={14} color="foreground" />
          <Button.Label>
            {a.share.minor ? "Share (first name only)" : "Share certificate"}
          </Button.Label>
        </Button>
      ) : (
        <View className="flex-row items-center gap-1.5">
          <Icon as={Lock} size={12} color="muted" />
          <Text className="flex-1 font-body text-xs text-muted">{a.share.reason}</Text>
        </View>
      )}
    </Card>
  );
}
