import type { FixtureDetail } from "@academorix/api";
import { isApiError } from "@academorix/api";
import { useEnterFixtureResult, useFixture } from "@academorix/api/react";
import { parseSwimTime, type GalaSwim, type Id } from "@academorix/domain";
import * as Haptics from "expo-haptics";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Button, useToast } from "heroui-native";
import { Minus, Plus } from "lucide-react-native";
import { useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";

import { MatchShare } from "@/components/competition/match-share";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { DataNum, Heading } from "@/components/ui/typography";
import { longDate, time } from "@/lib/format";

/**
 * One fixture: teams, time, venue, score and scorers (or gala placings). The team's coach
 * enters the result here once the fixture has started — score steppers + scorer counts, or
 * swim times per event; gala PBs go to the coach's card review.
 */
export default function FixtureScreen() {
  const { fixtureId } = useLocalSearchParams<{ fixtureId: Id<"fixture"> }>();
  const q = useFixture(fixtureId);
  return (
    <QueryState query={q}>
      {(f) => (
        <Screen onRefresh={q.refetch}>
          <Stack.Screen options={{ title: f.roundLabel }} />
          <View className="gap-1">
            <Text className="font-body text-xs text-muted">{f.competitionName}</Text>
            <Heading className="text-2xl">
              {f.away ? `${f.home.name} v ${f.away.name}` : f.competitionName}
            </Heading>
            <Text className="font-body text-sm text-muted">
              {longDate(f.startsAt)} · {time(f.startsAt)} · {f.venue}
            </Text>
          </View>
          {f.scoreLabel ? (
            <Card className="flex-row items-center justify-center gap-3">
              <DataNum className="text-3xl">{f.scoreLabel}</DataNum>
              {f.outcome ? (
                <Pill
                  label={f.outcome === "win" ? "Won" : f.outcome === "loss" ? "Lost" : "Drew"}
                  tone={
                    f.outcome === "win" ? "success" : f.outcome === "loss" ? "danger" : "neutral"
                  }
                  icon={null}
                />
              ) : null}
            </Card>
          ) : null}
          <MatchShare f={f} />
          {f.scorers.length ? (
            <Section title={f.scorerLabel ?? "Scorers"} pictogram="athlete">
              <Card className="gap-2">
                {f.scorers.map((s) => (
                  <View key={s.athleteId} className="flex-row justify-between">
                    <Text className="font-body text-sm text-foreground">{s.name}</Text>
                    <DataNum className="text-sm">{s.count}</DataNum>
                  </View>
                ))}
              </Card>
            </Section>
          ) : null}
          {f.format === "gala" && f.swims.length ? <GalaResults f={f} /> : null}
          {f.lineupId ? (
            <Button
              variant="secondary"
              onPress={() =>
                router.push({ pathname: "/studio/lineup/[id]", params: { id: f.lineupId! } })
              }
            >
              <Button.Label>Match-day lineup</Button.Label>
            </Button>
          ) : null}
          {f.canEnterResult ? <ResultEntry key={`${f.id}:${f.version}`} f={f} /> : null}
        </Screen>
      )}
    </QueryState>
  );
}

function GalaResults({ f }: { f: FixtureDetail }) {
  return (
    <Section title="Results" pictogram="report">
      {f.galaEvents.map((ev) => {
        const ours = f.swims.filter((s) => s.eventKey === ev.key && s.athleteId);
        if (ours.length === 0) return null;
        return (
          <Card key={ev.key} className="gap-2">
            <Text className="font-body-semibold text-sm text-foreground">{ev.label}</Text>
            {ours
              .sort((a, b) => (a.place ?? 99) - (b.place ?? 99))
              .map((s) => (
                <View key={`${s.athleteId}`} className="flex-row items-center gap-2">
                  <Text className="w-8 font-body text-xs text-muted">
                    {s.place ? `${s.place}.` : "DQ"}
                  </Text>
                  <Text className="flex-1 font-body text-sm text-foreground">{s.swimmerName}</Text>
                  <DataNum className="text-sm">{s.formatted}</DataNum>
                  {s.pb ? <Pill label="PB" tone="success" icon={null} /> : null}
                </View>
              ))}
          </Card>
        );
      })}
    </Section>
  );
}

function Stepper({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
}) {
  return (
    <View className="flex-1 items-center gap-2">
      <Text className="text-center font-body text-xs text-muted" numberOfLines={2}>
        {label}
      </Text>
      <View className="flex-row items-center gap-3">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Decrease ${label}`}
          hitSlop={8}
          onPress={() => onChange(Math.max(0, value - 1))}
          className="size-10 items-center justify-center rounded-full bg-surface-secondary"
        >
          <Icon as={Minus} size={18} />
        </Pressable>
        <DataNum className="w-10 text-center text-3xl" accessibilityLabel={`${label} ${value}`}>
          {value}
        </DataNum>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Increase ${label}`}
          hitSlop={8}
          onPress={() => onChange(value + 1)}
          className="size-10 items-center justify-center rounded-full bg-surface-secondary"
        >
          <Icon as={Plus} size={18} />
        </Pressable>
      </View>
    </View>
  );
}

function ResultEntry({ f }: { f: FixtureDetail }) {
  const enter = useEnterFixtureResult();
  const { toast } = useToast();
  const started = Date.parse(f.startsAt) <= Date.now();
  const sets = f.result?.kind === "sets";
  const [home, setHome] = useState(f.result?.kind === "score" ? f.result.home : 0);
  const [away, setAway] = useState(f.result?.kind === "score" ? f.result.away : 0);
  const [dHome, setDHome] = useState(
    f.result?.kind === "score" && f.result.decider ? f.result.decider.home : 0,
  );
  const [dAway, setDAway] = useState(
    f.result?.kind === "score" && f.result.decider ? f.result.decider.away : 0,
  );
  const [scorers, setScorers] = useState<Record<string, number>>(
    Object.fromEntries(f.scorers.map((s) => [s.athleteId, s.count])),
  );
  const [times, setTimes] = useState<Record<string, string>>(
    Object.fromEntries(
      f.swims
        .filter((s) => s.athleteId)
        .map((s) => [`${s.eventKey}:${s.athleteId}`, s.timeS === null ? "DQ" : s.formatted]),
    ),
  );
  const ourEntry = f.home.ours ? f.home.entryId : f.away?.ours ? f.away.entryId : null;

  if (!started)
    return (
      <Card>
        <Text className="font-body text-sm text-muted">
          You can enter the result once the fixture has started.
        </Text>
      </Card>
    );
  if (sets)
    return (
      <Card>
        <Text className="font-body text-sm text-muted">
          Enter set scores in the academy console.
        </Text>
      </Card>
    );

  const save = () => {
    let swims: GalaSwim[] | undefined;
    if (f.format === "gala") {
      const others = f.swims
        .filter((s) => s.entryId !== ourEntry)
        .map(({ eventKey, entryId, athleteId, swimmerName, timeS }) => ({
          eventKey,
          entryId,
          athleteId,
          swimmerName,
          timeS,
        }));
      const ours: GalaSwim[] = [];
      for (const [k, raw] of Object.entries(times)) {
        if (!raw.trim()) continue;
        const [eventKey, athleteId] = k.split(":") as [string, Id<"athlete">];
        const t = raw.trim().toUpperCase() === "DQ" ? null : parseSwimTime(raw);
        if (t === undefined || (t === null && raw.trim().toUpperCase() !== "DQ")) {
          toast.show({
            variant: "danger",
            label: "Check the times",
            description: `"${raw}" isn't a time like 32.45 or 1:04.10`,
          });
          return;
        }
        ours.push({
          eventKey,
          entryId: ourEntry!,
          athleteId,
          swimmerName: f.roster.find((r) => r.athleteId === athleteId)?.name ?? "",
          timeS: t,
        });
      }
      swims = [...others, ...ours];
    }
    enter.mutate(
      {
        fixtureId: f.id,
        version: f.version,
        result:
          f.format === "gala"
            ? undefined
            : {
                kind: "score",
                home,
                away,
                decider: home === away && f.decider ? { home: dHome, away: dAway } : null,
              },
        scorers: Object.entries(scorers)
          .filter(([, n]) => n > 0)
          .map(([athleteId, count]) => ({ athleteId: athleteId as Id<"athlete">, count })),
        swims,
      },
      {
        onSuccess: (out) => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          toast.show({
            variant: "success",
            label: "Result saved",
            description: out.personalBests.length
              ? `${out.personalBests.length} personal best${out.personalBests.length === 1 ? "" : "s"} — review them for the card`
              : "The schedule and table are updated.",
          });
        },
        onError: (e) => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          toast.show({
            variant: "danger",
            label: "Couldn't save",
            description: isApiError(e) ? e.message : "Try again.",
          });
        },
      },
    );
  };

  return (
    <Section title={f.status === "completed" ? "Update result" : "Enter result"} pictogram="coach">
      {f.format === "gala" ? (
        f.galaEvents.map((ev) => (
          <Card key={ev.key} className="gap-2">
            <Text className="font-body-semibold text-sm text-foreground">{ev.label}</Text>
            {f.roster.map((r) => (
              <View key={r.athleteId} className="flex-row items-center gap-2">
                <Text className="flex-1 font-body text-sm text-foreground" numberOfLines={1}>
                  {r.name}
                </Text>
                <TextInput
                  accessibilityLabel={`${r.name} ${ev.label} time`}
                  value={times[`${ev.key}:${r.athleteId}`] ?? ""}
                  onChangeText={(v) => setTimes((t) => ({ ...t, [`${ev.key}:${r.athleteId}`]: v }))}
                  keyboardType="numbers-and-punctuation"
                  placeholder="m:ss.hh"
                  className="w-28 rounded-lg border border-field-border bg-field-background px-3 py-2 text-right font-body-semibold text-base text-field-foreground"
                  placeholderTextColorClassName="accent-muted"
                />
              </View>
            ))}
          </Card>
        ))
      ) : (
        <>
          <Card className="flex-row gap-3">
            <Stepper label={f.home.name} value={home} onChange={setHome} />
            <Stepper label={f.away?.name ?? ""} value={away} onChange={setAway} />
          </Card>
          {home === away && f.decider ? (
            <Card className="gap-2">
              <Text className="font-body text-xs text-muted">
                {f.decider} — a level tie needs a winner
              </Text>
              <View className="flex-row gap-3">
                <Stepper label={f.home.name} value={dHome} onChange={setDHome} />
                <Stepper label={f.away?.name ?? ""} value={dAway} onChange={setDAway} />
              </View>
            </Card>
          ) : null}
          {f.scorerLabel && f.roster.length ? (
            <Card className="gap-2">
              <Text className="font-body-semibold text-sm text-foreground">{f.scorerLabel}</Text>
              {f.roster.map((r) => (
                <View key={r.athleteId} className="flex-row items-center gap-2">
                  <Text className="flex-1 font-body text-sm text-foreground" numberOfLines={1}>
                    {r.jersey !== null ? `#${r.jersey} ` : ""}
                    {r.name}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`One less for ${r.name}`}
                    hitSlop={6}
                    onPress={() =>
                      setScorers((s) => ({
                        ...s,
                        [r.athleteId]: Math.max(0, (s[r.athleteId] ?? 0) - 1),
                      }))
                    }
                  >
                    <Icon as={Minus} size={16} color="muted" />
                  </Pressable>
                  <DataNum className="w-6 text-center text-sm">{scorers[r.athleteId] ?? 0}</DataNum>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`One more for ${r.name}`}
                    hitSlop={6}
                    onPress={() =>
                      setScorers((s) => ({ ...s, [r.athleteId]: (s[r.athleteId] ?? 0) + 1 }))
                    }
                  >
                    <Icon as={Plus} size={16} color="muted" />
                  </Pressable>
                </View>
              ))}
            </Card>
          ) : null}
        </>
      )}
      <Button onPress={save} isDisabled={enter.isPending}>
        {enter.isPending ? <ButtonSpinner /> : null}
        <Button.Label className="font-body-semibold">Save result</Button.Label>
      </Button>
    </Section>
  );
}
