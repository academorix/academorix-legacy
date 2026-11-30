import type { FixtureDetail } from "@academorix/api";
import {
  useCancelFixture,
  useEnterFixtureResult,
  useFixture,
  useFlag,
} from "@academorix/api/react";
import { parseSwimTime, type GalaSwim, type Id } from "@academorix/domain";
import * as Haptics from "@/src/functions/haptics.function";
import { toastFailure } from "@/src/components/commerce/feedback";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { MapPin, Minus, Plus } from "lucide-react-native";
import { useState } from "react";
import { Alert, Text, View } from "react-native";

import { useToast } from "@/src/functions/toast.function";
import { useNow } from "@/src/components/coach/use-now";
import { MatchShare } from "@/src/components/competition/match-share";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { FormField } from "@/src/components/ui/form-field";
import { HeroPoster } from "@/src/components/ui/hero-poster";
import { VideoReviewEntry } from "@/src/components/video/review-entry";
import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Rise } from "@/src/components/ui/rise";
import { Card, Section } from "@/src/components/ui/section";
import { Body, DataNum, DisplayNum } from "@/src/components/ui/typography";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { longDate, time } from "@/src/functions/format.function";
import { deciderLabel, scorerLabel } from "@/src/functions/domain-labels.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";

/**
 * One fixture: a poster in the sport's tone with the teams and the time, the venue, the score
 * and scorers (or gala placings), blocks arriving in order. The team's coach
 * enters the result here once the fixture has started — score steppers + scorer counts, or
 * swim times per event; gala PBs go to the coach's card review.
 */
export default function FixtureScreen() {
  const { t } = useI18n();
  const { fixtureId } = useLocalSearchParams<{ fixtureId: Id<"fixture"> }>();
  const q = useFixture(fixtureId);
  return (
    <QueryState query={q} title={t("mobile.queryState.title.fixture")}>
      {(f) => (
        <Screen onRefresh={q.refetch}>
          <Stack.Screen options={{ title: f.roundLabel }} />
          <HeroPoster
            testID="fixture.poster"
            index={0}
            programme={f.sportKey}
            eyebrow={memberText(
              `${f.competitionName} · ${longDate(f.startsAt)} · ${time(f.startsAt)}`,
            )}
            title={memberText(
              f.away
                ? t("mobile.competition.versus", { home: f.home.name, away: f.away.name })
                : f.competitionName,
            )}
          />
          {f.canManage ? <VideoReviewEntry fixtureId={f.id} /> : null}
          <Rise index={1} className="gap-3">
            {f.venue ? (
              <View className="flex-row items-center gap-2 px-1">
                <Icon as={MapPin} size={16} color="muted" />
                <Body className="flex-1 text-sm text-muted">{memberText(f.venue)}</Body>
              </View>
            ) : null}
            {f.scoreLabel ? (
              <Card className="flex-row items-center justify-center gap-3">
                <DisplayNum testID="fixture.score" className="text-5xl leading-[52px]">
                  {f.scoreLabel}
                </DisplayNum>
                {f.outcome ? (
                  <Pill
                    label={
                      f.outcome === "win"
                        ? t("mobile.competition.fixture.won")
                        : f.outcome === "loss"
                          ? t("mobile.competition.fixture.lost")
                          : t("mobile.competition.fixture.drew")
                    }
                    tone={
                      f.outcome === "win" ? "success" : f.outcome === "loss" ? "danger" : "neutral"
                    }
                    icon={null}
                  />
                ) : null}
              </Card>
            ) : null}
          </Rise>
          <MatchShare f={f} />
          <MatchDayLinks f={f} />
          {f.scorers.length ? (
            <Rise index={3}>
              <Section
                title={
                  f.scorerLabel
                    ? scorerLabel(t, f.scorerLabel)
                    : t("mobile.competition.fixture.scorers")
                }
                pictogram="athlete"
              >
                <Card className="gap-2">
                  {f.scorers.map((s) => (
                    <View key={s.athleteId} className="flex-row justify-between">
                      <Text className="font-body text-sm text-foreground">
                        {memberText(s.name)}
                      </Text>
                      <DataNum className="text-sm">{s.count}</DataNum>
                    </View>
                  ))}
                </Card>
              </Section>
            </Rise>
          ) : null}
          {f.format === "gala" && f.swims.length ? (
            <Rise index={3}>
              <GalaResults f={f} />
            </Rise>
          ) : null}
          {f.lineupId ? (
            <Button
              variant="secondary"
              testID="fixture.lineup"
              accessibilityLabel={t("mobile.competition.fixture.lineup")}
              onPress={() =>
                router.push({ pathname: "/studio/lineup/[id]", params: { id: f.lineupId! } })
              }
            >
              <Button.Label>{t("mobile.competition.fixture.lineup")}</Button.Label>
            </Button>
          ) : null}
          {f.canEnterResult ? <ResultEntry key={`${f.id}:${f.version}`} f={f} /> : null}
          {f.canManage &&
          f.format !== "cup" &&
          (f.status === "scheduled" || f.status === "postponed") ? (
            <CancelFixture f={f} />
          ) : null}
        </Screen>
      )}
    </QueryState>
  );
}

/**
 * Match Day (plan ai-full-scope §16): the coach's match mode, the live scoreboard and the match
 * report, each behind its own flag. Whether the caller may record or read is the server's answer
 * (the screens show what it returns); this only hides entries that can't apply.
 */
function MatchDayLinks({ f }: { f: FixtureDetail }) {
  const { t } = useI18n();
  const logOn = useFlag("match.eventLog") === true;
  const liveOn = useFlag("match.live") === true;
  const reportsOn = useFlag("ai.match.reports") === true;
  if (!f.away || f.format === "gala" || f.status === "cancelled") return null;
  const go = (
    pathname: "/match/[fixtureId]/mode" | "/match/[fixtureId]/live" | "/match/[fixtureId]/summary",
  ) => router.push({ pathname, params: { fixtureId: f.id } });
  return (
    <View className="gap-2">
      {logOn && f.canEnterResult && f.status !== "completed" ? (
        <Button
          testID="fixture.match-mode"
          accessibilityLabel={t("mobile.match.mode.open")}
          onPress={() => go("/match/[fixtureId]/mode")}
        >
          <Button.Label>{t("mobile.match.mode.open")}</Button.Label>
        </Button>
      ) : null}
      {logOn && liveOn && f.status !== "completed" ? (
        <Button
          variant="secondary"
          testID="fixture.match-live"
          accessibilityLabel={t("mobile.match.live.open")}
          onPress={() => go("/match/[fixtureId]/live")}
        >
          <Button.Label>{t("mobile.match.live.open")}</Button.Label>
        </Button>
      ) : null}
      {reportsOn && f.status === "completed" ? (
        <Button
          variant="secondary"
          testID="fixture.match-report"
          accessibilityLabel={t("mobile.match.summary.open")}
          onPress={() => go("/match/[fixtureId]/summary")}
        >
          <Button.Label>{t("mobile.match.summary.open")}</Button.Label>
        </Button>
      ) : null}
    </View>
  );
}

/** Managers cancel an unplayed fixture; its match event leaves the schedule. */
function CancelFixture({ f }: { f: FixtureDetail }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const cancel = useCancelFixture();
  const online = useIsOnline();
  const confirm = () =>
    Alert.alert(
      t("mobile.competition.fixture.cancelTitle"),
      t("mobile.competition.fixture.cancelBody"),
      [
        { text: t("mobile.competition.fixture.keep"), style: "cancel" },
        {
          text: t("mobile.competition.fixture.cancel"),
          style: "destructive",
          onPress: () =>
            cancel.mutate(
              { fixtureId: f.id },
              {
                onSuccess: () => {
                  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                  toast.show({
                    variant: "success",
                    label: t("mobile.competition.fixture.cancelled"),
                  });
                },
                onError: (e) => {
                  toastFailure(toast, t("mobile.competition.fixture.cancelFailed"), e, {
                    fallback: t("mobile.competition.fixture.tryAgain"),
                  });
                },
              },
            ),
        },
      ],
    );
  return (
    <View className="gap-2">
      <Button
        variant="danger-soft"
        testID="fixture.cancel"
        className="min-h-11"
        onPress={confirm}
        isDisabled={cancel.isPending || !online}
        accessibilityLabel={t("mobile.competition.fixture.cancel")}
      >
        {cancel.isPending ? <ButtonSpinner /> : null}
        <Button.Label>{t("mobile.competition.fixture.cancel")}</Button.Label>
      </Button>
      {!online ? (
        <Text
          testID="fixture.cancel.offline"
          accessibilityLiveRegion="polite"
          className="px-1 font-body text-xs text-muted"
        >
          {t("mobile.offline.needsConnection")}
        </Text>
      ) : null}
    </View>
  );
}

function GalaResults({ f }: { f: FixtureDetail }) {
  const { t } = useI18n();
  return (
    <Section title={t("mobile.competition.fixture.results")} pictogram="report">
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
                    {s.place ? `${s.place}.` : t("mobile.competition.fixture.disqualified")}
                  </Text>
                  <Text className="flex-1 font-body text-sm text-foreground">
                    {memberText(s.swimmerName)}
                  </Text>
                  <DataNum className="text-sm">{s.formatted}</DataNum>
                  {s.pb ? (
                    <Pill label={t("mobile.competition.fixture.pb")} tone="success" icon={null} />
                  ) : null}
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
  testID,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
  testID: string;
}) {
  const { t } = useI18n();
  return (
    <View className="flex-1 items-center gap-2">
      <Text className="text-center font-body text-xs text-muted" numberOfLines={2}>
        {label}
      </Text>
      <View className="flex-row items-center gap-3">
        <Button
          isIconOnly
          size="sm"
          variant="secondary"
          testID={`${testID}.less`}
          accessibilityLabel={t("mobile.competition.fixture.decrease", { label })}
          onPress={() => onChange(Math.max(0, value - 1))}
          className="size-11"
        >
          <Icon as={Minus} size={18} />
        </Button>
        <DataNum
          className="w-10 text-center text-3xl"
          accessibilityLabel={t("mobile.competition.fixture.stepperValue", { label, value })}
        >
          {value}
        </DataNum>
        <Button
          isIconOnly
          size="sm"
          variant="secondary"
          testID={`${testID}.more`}
          accessibilityLabel={t("mobile.competition.fixture.increase", { label })}
          onPress={() => onChange(value + 1)}
          className="size-11"
        >
          <Icon as={Plus} size={18} />
        </Button>
      </View>
    </View>
  );
}

function ResultEntry({ f }: { f: FixtureDetail }) {
  const { t } = useI18n();
  const enter = useEnterFixtureResult();
  const online = useIsOnline();
  const { toast } = useToast();
  const now = useNow(30_000);
  const started = Date.parse(f.startsAt) <= now.getTime();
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
          {t("mobile.competition.fixture.notStarted")}
        </Text>
      </Card>
    );
  if (sets)
    return (
      <Card>
        <Text className="font-body text-sm text-muted">
          {t("mobile.competition.fixture.setsInConsole")}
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
        const secs = raw.trim().toUpperCase() === "DQ" ? null : parseSwimTime(raw);
        if (secs === undefined || (secs === null && raw.trim().toUpperCase() !== "DQ")) {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          toast.show({
            variant: "danger",
            label: t("mobile.competition.fixture.checkTimes"),
            description: t("mobile.competition.fixture.badTime", { raw }),
          });
          return;
        }
        ours.push({
          eventKey,
          entryId: ourEntry!,
          athleteId,
          swimmerName: f.roster.find((r) => r.athleteId === athleteId)?.name ?? "",
          timeS: secs,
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
            label: t("mobile.competition.fixture.saved"),
            description: out.personalBests.length
              ? t("mobile.competition.fixture.savedPbs", { count: out.personalBests.length })
              : t("mobile.competition.fixture.savedUpdated"),
          });
        },
        onError: (e) => {
          toastFailure(toast, t("mobile.competition.fixture.saveFailed"), e, {
            fallback: t("mobile.competition.fixture.tryAgain"),
          });
        },
      },
    );
  };

  return (
    <Section
      title={
        f.status === "completed"
          ? t("mobile.competition.fixture.updateResult")
          : t("mobile.competition.fixture.enterResult")
      }
      pictogram="coach"
    >
      {f.format === "gala" ? (
        f.galaEvents.map((ev) => (
          <Card key={ev.key} className="gap-2">
            <Text className="font-body-semibold text-sm text-foreground">{ev.label}</Text>
            {f.roster.map((r) => (
              <View key={r.athleteId} className="flex-row items-center gap-2">
                <Text className="flex-1 font-body text-sm text-foreground" numberOfLines={1}>
                  {memberText(r.name)}
                </Text>
                <FormField
                  hideLabel
                  className="w-28"
                  inputClassName="text-end font-body-semibold"
                  label={t("mobile.competition.fixture.timeA11y", {
                    name: r.name,
                    event: ev.label,
                  })}
                  value={times[`${ev.key}:${r.athleteId}`] ?? ""}
                  onChangeText={(v) =>
                    setTimes((prev) => ({ ...prev, [`${ev.key}:${r.athleteId}`]: v }))
                  }
                  placeholder={t("mobile.competition.fixture.timePlaceholder")}
                  inputProps={{ keyboardType: "numbers-and-punctuation" }}
                />
              </View>
            ))}
          </Card>
        ))
      ) : (
        <>
          <Card className="flex-row gap-3">
            <Stepper testID="fixture.home" label={f.home.name} value={home} onChange={setHome} />
            <Stepper
              testID="fixture.away"
              label={f.away?.name ?? ""}
              value={away}
              onChange={setAway}
            />
          </Card>
          {home === away && f.decider ? (
            <Card className="gap-2">
              <Text className="font-body text-xs text-muted">
                {t("mobile.competition.fixture.deciderHint", {
                  decider: deciderLabel(t, f.decider),
                })}
              </Text>
              <View className="flex-row gap-3">
                <Stepper
                  testID="fixture.decider.home"
                  label={f.home.name}
                  value={dHome}
                  onChange={setDHome}
                />
                <Stepper
                  testID="fixture.decider.away"
                  label={f.away?.name ?? ""}
                  value={dAway}
                  onChange={setDAway}
                />
              </View>
            </Card>
          ) : null}
          {f.scorerLabel && f.roster.length ? (
            <Card className="gap-2">
              <Text className="font-body-semibold text-sm text-foreground">
                {scorerLabel(t, f.scorerLabel)}
              </Text>
              {f.roster.map((r) => (
                <View key={r.athleteId} className="flex-row items-center gap-2">
                  <Text className="flex-1 font-body text-sm text-foreground" numberOfLines={1}>
                    {r.jersey !== null ? `#${r.jersey} ` : ""}
                    {memberText(r.name)}
                  </Text>
                  <Button
                    isIconOnly
                    size="sm"
                    variant="ghost"
                    testID={`fixture.scorer.${r.athleteId}.less`}
                    accessibilityLabel={t("mobile.competition.fixture.oneLess", { name: r.name })}
                    onPress={() =>
                      setScorers((s) => ({
                        ...s,
                        [r.athleteId]: Math.max(0, (s[r.athleteId] ?? 0) - 1),
                      }))
                    }
                    className="size-11"
                  >
                    <Icon as={Minus} size={16} color="muted" />
                  </Button>
                  <DataNum className="w-6 text-center text-sm">{scorers[r.athleteId] ?? 0}</DataNum>
                  <Button
                    isIconOnly
                    size="sm"
                    variant="ghost"
                    testID={`fixture.scorer.${r.athleteId}.more`}
                    accessibilityLabel={t("mobile.competition.fixture.oneMore", { name: r.name })}
                    onPress={() =>
                      setScorers((s) => ({ ...s, [r.athleteId]: (s[r.athleteId] ?? 0) + 1 }))
                    }
                    className="size-11"
                  >
                    <Icon as={Plus} size={16} color="muted" />
                  </Button>
                </View>
              ))}
            </Card>
          ) : null}
        </>
      )}
      <Button
        testID="fixture.save-result"
        accessibilityLabel={t("mobile.competition.fixture.save")}
        onPress={save}
        isDisabled={enter.isPending || !online}
        className="min-h-11"
      >
        {enter.isPending ? <ButtonSpinner /> : null}
        <Button.Label className="font-body-semibold">
          {t("mobile.competition.fixture.save")}
        </Button.Label>
      </Button>
      {!online ? (
        <Text
          testID="fixture.save-result.offline"
          accessibilityLiveRegion="polite"
          className="px-1 font-body text-xs text-muted"
        >
          {t("mobile.offline.needsConnection")}
        </Text>
      ) : null}
    </Section>
  );
}
