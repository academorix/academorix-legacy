import type { FixtureDetail, MatchEvent, MatchEventInput } from "@academorix/api";
import { isApiError } from "@academorix/api";
import {
  useConfirmFullTime,
  useFixture,
  useFlag,
  useMatchEventLog,
  useSyncMatchEvents,
  useVoidMatchEvent,
} from "@academorix/api/react";
import {
  emptyMatchQueue,
  enqueueMatchEvent,
  fairMinutes,
  fairMinutesReminderDue,
  markQueueSynced,
  matchState,
  mergeMatchLog,
  minutesFromLog,
  nextMatchBatch,
  persistableMatchQueue,
  voidInMatchQueue,
  type MatchLogEvent,
  type MatchQueue,
} from "@academorix/domain";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeftRight,
  CheckCheck,
  Crosshair,
  Goal,
  HeartPulse,
  Mic,
  RectangleVertical,
  Timer,
  type LucideIcon,
} from "lucide-react-native";
import { Alert, Text, View } from "react-native";

import { AiResult } from "@/src/components/ai/ai-result";
import { MatchScoreboard } from "@/src/components/competition/scoreboard";
import { ReadNotice } from "@/src/components/development/read-notice";
import { logGate } from "@/src/components/development/state-model";
import { nameParts, PadTile, PlayerTile } from "@/src/components/competition/player-tile";
import { useAiRun } from "@/src/components/ai/use-ai-run";
import { AiAction } from "@/src/components/ui/ai-action";
import { AiDraftLabel } from "@/src/components/ui/ai-draft-label";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { FormField } from "@/src/components/ui/form-field";
import { Empty } from "@/src/components/ui/empty";
import { MessageScreen } from "@/src/components/ui/message-screen";
import { Pill } from "@/src/components/ui/pill";
import { PressableScale } from "@/src/components/ui/press";
import { Rise } from "@/src/components/ui/rise";
import { QueryPending, QueryState, Screen } from "@/src/components/ui/screen";
import { Card, Section } from "@/src/components/ui/section";
import { Face } from "@/src/components/ui/staff-avatar";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { useIsOnline } from "@/src/functions/connectivity.function";
import * as Haptics from "@/src/functions/haptics.function";
import { toastFailure } from "@/src/components/commerce/feedback";
import { useI18n } from "@/src/components/i18n/i18n";
import { matchQueueKey } from "@/src/functions/match-queue-store.function";
import { memberText } from "@/src/functions/member-text.function";
import { programmeOf } from "@/src/functions/programme.function";
import { useToast } from "@/src/functions/toast.function";

/**
 * Coach match mode (plan ai-full-scope §16, "MatchMode" artboard): clock, score and a one-tap event
 * pad. Every tap goes into an offline queue first ("Saved on this phone · syncs"): the queue holds
 * ids, minutes and kinds only (a note waits in memory until it syncs) and the server is idempotent
 * on each tap's id. The score and minutes on screen follow the log, queued taps included. Fair
 * minutes (rules, no AI) remind the coach who is behind; at the break, AI half-time talk points.
 * Wording is sport-agnostic: "We scored" / "They scored", never a sport's word.
 */

type Pick =
  | { kind: "lineup" }
  | { kind: "goal" }
  | { kind: "assist"; scorer: string }
  | { kind: "sub_out" }
  | { kind: "sub_in"; out: string }
  | { kind: "card" }
  | { kind: "card_colour"; athleteId: string }
  | { kind: "shot" }
  | { kind: "injury" }
  | { kind: "note" };

const newClientId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

const toLogEvent = (e: MatchEvent): MatchLogEvent => ({
  id: e.id,
  clientEventId: e.clientEventId,
  kind: e.kind as MatchLogEvent["kind"],
  minute: e.minute,
  period: e.period,
  side: (e.side ?? null) as MatchLogEvent["side"],
  athleteId: e.athleteId,
  assistAthleteId: e.assistAthleteId,
  inAthleteId: e.inAthleteId,
  outAthleteId: e.outAthleteId,
  card: (e.card ?? null) as MatchLogEvent["card"],
  onPitch: e.onPitch,
  noteText: e.noteText,
  recordedAt: e.recordedAt,
  voidedAt: e.voidedAt,
});

export default function MatchModeScreen() {
  const { t } = useI18n();
  const { fixtureId } = useLocalSearchParams<{ fixtureId: string }>();
  const on = useFlag("match.eventLog") === true;
  const fixture = useFixture(fixtureId as never);
  if (!on)
    return (
      <MessageScreen
        headerTitle={t("mobile.match.mode.title")}
        illustration="onboarding"
        testID="match.mode.off"
        title={t("mobile.match.unavailable.title")}
        description={t("mobile.match.unavailable")}
      />
    );
  return (
    <QueryState query={fixture} title={t("mobile.queryState.title.match")}>
      {(f) => <MatchMode f={f} fixtureId={fixtureId} />}
    </QueryState>
  );
}

function MatchMode({ f, fixtureId }: { f: FixtureDetail; fixtureId: string }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const log = useMatchEventLog(fixtureId);
  const sync = useSyncMatchEvents();
  const voidEvent = useVoidMatchEvent();
  const confirm = useConfirmFullTime();
  const fairOn = useFlag("match.fairMinutes") === true;
  const halfOn = useFlag("ai.match.halfTime") === true;
  const ai = useAiRun();
  const online = useIsOnline();
  const [queue, setQueue] = useState<MatchQueue>(emptyMatchQueue());
  const [loaded, setLoaded] = useState(false);
  const [pick, setPick] = useState<Pick | null>(null);
  const [starters, setStarters] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const lastReminder = useRef<number | null>(null);
  const syncing = useRef(false);

  // Restore and persist the queue (ids only: persistableMatchQueue drops note text; sign-out
  // drops it: src/functions/match-queue-store.function.ts).
  useEffect(() => {
    AsyncStorage.getItem(matchQueueKey(fixtureId))
      .then((raw) => {
        if (raw) setQueue(JSON.parse(raw) as MatchQueue);
      })
      .catch(() => undefined)
      .finally(() => setLoaded(true));
  }, [fixtureId]);
  useEffect(() => {
    if (!loaded) return;
    void AsyncStorage.setItem(
      matchQueueKey(fixtureId),
      JSON.stringify(persistableMatchQueue(queue)),
    ).catch(() => undefined);
  }, [queue, loaded, fixtureId]);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const server = useMemo(() => (log.data?.events ?? []).map(toLogEvent), [log.data]);
  const merged = useMemo(() => mergeMatchLog(server, queue, fixtureId), [server, queue, fixtureId]);
  const state = matchState(merged);
  const names = useMemo(() => new Map(f.roster.map((r) => [r.athleteId, r.name])), [f.roster]);
  const nameOf = (id: string | null) => (id ? (names.get(id) ?? "—") : "—");

  // The clock: the current period's kickoff (minute + when it was tapped) runs on from there.
  const kick = [...merged].reverse().find((e) => e.kind === "kickoff" && !e.voidedAt);
  const minute =
    state.phase === "live" && kick
      ? kick.minute + Math.max(0, Math.floor((now - Date.parse(kick.recordedAt)) / 60_000))
      : state.minute;
  const seconds =
    state.phase === "live" && kick
      ? Math.max(0, Math.floor((now - Date.parse(kick.recordedAt)) / 1000) % 60)
      : 0;
  const mins = minutesFromLog(merged, state.phase === "live" ? minute : undefined);
  const matchLength = Math.max(
    1,
    Math.round((Date.parse(f.endsAt) - Date.parse(f.startsAt)) / 60_000) || 60,
  );
  const fair = fairMinutes({
    available: f.roster.map((r) => r.athleteId),
    minutes: mins.minutes,
    onPitch: mins.onPitch,
    now: minute,
    matchLength,
  });

  // Fair-minutes reminder: a warning haptic and a toast at most every few match minutes.
  useEffect(() => {
    if (!fairOn || state.phase !== "live") return;
    if (fairMinutesReminderDue(fair, minute, lastReminder.current)) {
      lastReminder.current = minute;
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      toast.show({
        variant: "warning",
        label: t("mobile.match.fair.reminder", { count: fair.behind.length }),
      });
    }
  }, [fairOn, fair, minute, state.phase, toast, t, lastReminder]);

  // Sync: events in batches, then voids one by one. A failure leaves the queue as it was.
  useEffect(() => {
    if (!loaded || !queue.items.length) return;
    const flush = async () => {
      if (syncing.current) return;
      const batch = nextMatchBatch(queue, fixtureId);
      const voids = queue.items.filter((x) => x.op === "void" && x.fixtureId === fixtureId);
      if (!batch.length && !voids.length) return;
      syncing.current = true;
      try {
        if (batch.length) {
          const r = await sync.mutateAsync({
            fixtureId,
            events: batch.map(({ fixtureId: _f, ...e }): MatchEventInput => ({
              ...e,
              kind: e.kind,
              onPitch: [...e.onPitch],
            })),
          });
          setQueue((q) => markQueueSynced(q, r.accepted));
        }
        for (const v of voids)
          if (v.op === "void") {
            await voidEvent.mutateAsync({ fixtureId, eventId: v.eventId });
            setQueue((q) => markQueueSynced(q, [v.clientEventId]));
          }
      } catch (e) {
        // Offline or the server is away: keep the queue and try again on the next change.
        if (isApiError(e) && e.code !== "unavailable") {
          toastFailure(toast, t("mobile.match.error"), e);
          // A tap the server can never take (e.g. a player who left the squad) leaves the queue.
          if (e.code === "invalid_argument")
            setQueue((q) =>
              markQueueSynced(
                q,
                batch.map((x) => x.clientEventId),
              ),
            );
        }
      } finally {
        syncing.current = false;
      }
    };
    void flush();
  }, [loaded, queue, fixtureId, sync, voidEvent, toast, t]);

  const tap = (e: Omit<MatchEventInput, "clientEventId" | "minute" | "period">) => {
    const clientEventId = newClientId();
    const period = Math.max(
      1,
      e.kind === "kickoff" && state.phase !== "not_started" ? state.period + 1 : state.period || 1,
    );
    setQueue((q) =>
      enqueueMatchEvent(q, {
        op: "event",
        clientEventId,
        fixtureId,
        event: {
          clientEventId,
          fixtureId,
          kind: e.kind,
          minute: Math.min(200, minute),
          period,
          side: e.side ?? null,
          athleteId: e.athleteId ?? null,
          assistAthleteId: e.assistAthleteId ?? null,
          inAthleteId: e.inAthleteId ?? null,
          outAthleteId: e.outAthleteId ?? null,
          card: e.card ?? null,
          onPitch: e.onPitch ?? [],
          noteText: e.noteText ?? null,
          recordedAt: new Date().toISOString(),
        },
      }),
    );
    setPick(null);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  const undo = (e: (typeof merged)[number]) =>
    Alert.alert(t("mobile.match.void.title"), t("mobile.match.void.body"), [
      { text: t("mobile.match.void.keep"), style: "cancel" },
      {
        text: t("mobile.match.void.confirm"),
        style: "destructive",
        onPress: () => {
          setQueue((q) =>
            voidInMatchQueue(q, {
              clientEventId: e.clientEventId,
              eventId: e.id.startsWith("local:") ? null : e.id,
              fixtureId,
            }),
          );
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        },
      },
    ]);

  const confirmFullTime = () =>
    Alert.alert(
      t("mobile.match.fullTime.title"),
      t("mobile.match.fullTime.body", { ours: state.ours, theirs: state.theirs }),
      [
        { text: t("mobile.match.void.keep"), style: "cancel" },
        {
          text: t("mobile.match.fullTime.confirm"),
          onPress: () =>
            confirm.mutate(
              { fixtureId, version: log.data?.version ?? f.version },
              {
                onSuccess: () => {
                  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                  toast.show({ variant: "success", label: t("mobile.match.fullTime.done") });
                },
                onError: (e) => {
                  // A clash keeps its specific line ("Someone else changed this match"), not only the shared one.
                  toastFailure(
                    toast,
                    isApiError(e, "aborted") ? t("mobile.match.reload") : t("mobile.match.error"),
                    e,
                  );
                  if (isApiError(e) && e.code === "aborted") void log.refetch();
                },
              },
            ),
        },
      ],
    );

  // The server's log is what tells "not started" from a match already under way: until it is here
  // (and nothing is queued on this phone) the pad would read "Not started 0-0". Queued taps stay.
  const gate = logGate(log.data !== undefined, queue.items.length, online);
  if (gate === "gate")
    return <QueryPending query={log} title={t("mobile.queryState.title.match")} />;

  const canRecord = log.data?.canRecord ?? f.canEnterResult;
  const pending = queue.items.length;
  const onPitch = [...mins.onPitch];
  const bench = f.roster.map((r) => r.athleteId).filter((id) => !mins.onPitch.has(id));
  const live = state.phase === "live";
  const clock = `${String(minute).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  const jerseys = new Map(f.roster.map((r) => [r.athleteId as string, r.jersey]));
  const opponent = f.ourSide === "home" ? f.away : f.ourSide === "away" ? f.home : null;
  const eyebrow = opponent
    ? t("mobile.match.live.versus", {
        team: f.team?.name ?? f.competitionName,
        opponent: opponent.name,
      })
    : (f.team?.name ?? f.competitionName);

  const players = (
    ids: readonly string[],
    onChoose: (id: string) => void,
    group: string,
    selected?: string[],
  ) => (
    <View className="flex-row flex-wrap gap-2">
      {ids.map((id) => (
        <PlayerTile
          key={id}
          testID={`match.mode.${group}.${id}`}
          athleteId={id}
          name={nameOf(id)}
          jersey={jerseys.get(id) ?? null}
          sportKey={f.sportKey}
          multi={selected !== undefined}
          selected={selected?.includes(id) ?? false}
          onPress={() => onChoose(id)}
        />
      ))}
    </View>
  );

  const pad = (
    key: string,
    label: string,
    icon: LucideIcon,
    onPress: () => void,
    primary = false,
  ) => (
    <PadTile
      key={key}
      testID={`match.mode.pad.${key}`}
      label={label}
      icon={icon}
      primary={primary}
      disabled={!canRecord}
      onPress={onPress}
    />
  );

  return (
    <Screen onRefresh={log.refetch}>
      <Stack.Screen options={{ title: t("mobile.match.mode.title") }} />
      <ToneGlow testID="match.mode.glow" programme={f.sportKey} />
      <MatchScoreboard
        index={0}
        testID="match.mode.scoreboard"
        sportKey={f.sportKey}
        eyebrow={memberText(eyebrow)}
        ours={state.ours}
        theirs={state.theirs}
        clock={state.phase === "not_started" ? null : clock}
        clockA11y={t("mobile.match.minuteA11y", { minute })}
        phaseLabel={t(`mobile.match.phase.${state.phase}` as never)}
        live={live}
        scoreA11y={t("mobile.match.scoreA11y", { ours: state.ours, theirs: state.theirs })}
        note={pending ? t("mobile.match.queued", { count: pending }) : null}
      />

      {gate === "partial" || gate === "offline" ? (
        <ReadNotice
          testID="match.mode.logUnknown"
          title={t("mobile.queryState.title.match")}
          note={t("mobile.development.state.logUnknownBody")}
          error={log.error}
          onRetry={() => void log.refetch()}
        />
      ) : null}

      {!canRecord ? (
        <Rise index={1}>
          <Text className="px-1 font-body text-sm text-muted">{t("mobile.match.readOnly")}</Text>
        </Rise>
      ) : null}

      {state.phase === "not_started" || state.phase === "break" ? (
        <Rise index={1}>
          <Section
            title={
              state.phase === "not_started"
                ? t("mobile.match.lineup.title")
                : t("mobile.match.break.title")
            }
            pictogram="programme-team"
          >
            <View className="gap-3">
              {state.phase === "not_started" ? (
                <>
                  <Text className="px-1 font-body text-sm text-muted">
                    {t("mobile.match.lineup.hint")}
                  </Text>
                  {players(
                    f.roster.map((r) => r.athleteId),
                    (id) =>
                      setStarters((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id])),
                    "starter",
                    starters,
                  )}
                  <Text
                    accessibilityLiveRegion="polite"
                    className="px-1 font-body-medium text-sm text-foreground"
                  >
                    {t("mobile.match.lineup.count", { count: starters.length })}
                  </Text>
                </>
              ) : null}
              <Button
                testID="match.mode.kickoff"
                isDisabled={
                  !canRecord ||
                  (gate !== "ready" && gate !== "offline") ||
                  (state.phase === "not_started" && !starters.length)
                }
                accessibilityLabel={t("mobile.match.pad.kickoff")}
                onPress={() =>
                  tap({ kind: "kickoff", onPitch: state.phase === "not_started" ? starters : [] })
                }
                className="min-h-12"
              >
                <Button.Label className="font-body-semibold">
                  {t("mobile.match.pad.kickoff")}
                </Button.Label>
              </Button>
            </View>
          </Section>
        </Rise>
      ) : null}

      {live ? (
        <Rise index={1}>
          <Section title={t("mobile.match.pad.title")} pictogram="programme-team">
            <View className="flex-row flex-wrap gap-2">
              {pad(
                "weScored",
                t("mobile.match.pad.weScored"),
                Goal,
                () => setPick({ kind: "goal" }),
                true,
              )}
              {pad("theyScored", t("mobile.match.pad.theyScored"), Goal, () =>
                tap({ kind: "goal", side: "theirs" }),
              )}
              {pad("sub", t("mobile.match.pad.sub"), ArrowLeftRight, () =>
                setPick({ kind: "sub_out" }),
              )}
              {pad("card", t("mobile.match.pad.card"), RectangleVertical, () =>
                setPick({ kind: "card" }),
              )}
              {pad("shot", t("mobile.match.pad.shot"), Crosshair, () => setPick({ kind: "shot" }))}
              {pad("injury", t("mobile.match.pad.injury"), HeartPulse, () =>
                setPick({ kind: "injury" }),
              )}
              {pad("note", t("mobile.match.pad.note"), Mic, () => setPick({ kind: "note" }))}
              {pad("periodEnd", t("mobile.match.pad.periodEnd"), Timer, () =>
                tap({ kind: "period_end" }),
              )}
              {pad("fullTime", t("mobile.match.pad.fullTime"), CheckCheck, () =>
                tap({ kind: "full_time" }),
              )}
            </View>
          </Section>
        </Rise>
      ) : null}

      {pick ? (
        <Rise index={2}>
          <StripeRow
            testID="match.mode.pick"
            programme={programmeOf(f.sportKey)}
            title={t(`mobile.match.pick.${pick.kind}` as never)}
          >
            {pick.kind === "goal"
              ? players(onPitch, (id) => setPick({ kind: "assist", scorer: id }), "scorer")
              : null}
            {pick.kind === "assist" ? (
              <>
                {players(
                  onPitch.filter((id) => id !== pick.scorer),
                  (id) =>
                    tap({
                      kind: "goal",
                      side: "ours",
                      athleteId: pick.scorer,
                      assistAthleteId: id,
                    }),
                  "assist",
                )}
                <Button
                  variant="secondary"
                  testID="match.mode.pick.noAssist"
                  accessibilityLabel={t("mobile.match.pick.noAssist")}
                  onPress={() => tap({ kind: "goal", side: "ours", athleteId: pick.scorer })}
                  className="min-h-11"
                >
                  <Button.Label className="font-body-semibold">
                    {t("mobile.match.pick.noAssist")}
                  </Button.Label>
                </Button>
              </>
            ) : null}
            {pick.kind === "sub_out"
              ? players(onPitch, (id) => setPick({ kind: "sub_in", out: id }), "off")
              : null}
            {pick.kind === "sub_in"
              ? players(
                  bench,
                  (id) => tap({ kind: "substitution", outAthleteId: pick.out, inAthleteId: id }),
                  "on",
                )
              : null}
            {pick.kind === "card"
              ? players(onPitch, (id) => setPick({ kind: "card_colour", athleteId: id }), "carded")
              : null}
            {pick.kind === "card_colour" ? (
              <View className="flex-row gap-2">
                {(["yellow", "red"] as const).map((c) => (
                  <Button
                    key={c}
                    variant="secondary"
                    testID={`match.mode.card.${c}`}
                    className="min-h-12 flex-1"
                    accessibilityLabel={t(`mobile.match.card.${c}`)}
                    onPress={() => tap({ kind: "card", card: c, athleteId: pick.athleteId })}
                  >
                    <Button.Label className="font-body-semibold">
                      {t(`mobile.match.card.${c}`)}
                    </Button.Label>
                  </Button>
                ))}
              </View>
            ) : null}
            {pick.kind === "shot"
              ? players(
                  onPitch,
                  (id) => tap({ kind: "shot", side: "ours", athleteId: id }),
                  "shooter",
                )
              : null}
            {pick.kind === "injury" ? (
              <>
                <Text className="font-body text-xs text-muted">
                  {t("mobile.match.injury.hint")}
                </Text>
                {players(onPitch, (id) => tap({ kind: "injury_flag", athleteId: id }), "hurt")}
              </>
            ) : null}
            {pick.kind === "note" ? (
              <>
                <FormField
                  multiline
                  hideLabel
                  label={t("mobile.match.note.label")}
                  testID="match.mode.note.input"
                  value={note}
                  onChangeText={setNote}
                  accessibilityLabel={t("mobile.match.note.label")}
                  placeholder={t("mobile.match.note.placeholder")}
                  inputProps={{
                    maxLength: 500,
                    accessibilityHint: t("mobile.match.note.dictate"),
                  }}
                />
                <Text className="font-body text-xs text-muted">
                  {t("mobile.match.note.dictate")}
                </Text>
                <Button
                  testID="match.mode.note.save"
                  isDisabled={!note.trim()}
                  accessibilityLabel={t("mobile.match.note.save")}
                  onPress={() => {
                    tap({ kind: "note", noteText: note.trim() });
                    setNote("");
                  }}
                  className="min-h-11"
                >
                  <Button.Label className="font-body-semibold">
                    {t("mobile.match.note.save")}
                  </Button.Label>
                </Button>
              </>
            ) : null}
            <Button
              variant="ghost"
              testID="match.mode.pick.cancel"
              accessibilityLabel={t("mobile.match.pick.cancel")}
              onPress={() => setPick(null)}
              className="min-h-11"
            >
              <Button.Label className="font-body-semibold">
                {t("mobile.match.pick.cancel")}
              </Button.Label>
            </Button>
          </StripeRow>
        </Rise>
      ) : null}

      {fairOn && state.phase !== "not_started" ? (
        <Rise index={3}>
          <Section title={t("mobile.match.fair.title")} pictogram="athlete">
            <Text className="px-1 font-body text-sm text-muted">
              {t("mobile.match.fair.target", {
                minutes: fair.target,
                met: fair.met,
                total: fair.rows.length,
              })}
            </Text>
            {fair.behind.slice(0, 5).map((r) => {
              const { firstName, lastName } = nameParts(nameOf(r.athleteId));
              return (
                <StripeRow
                  key={r.athleteId}
                  testID={`match.mode.fair.${r.athleteId}`}
                  programme={programmeOf(f.sportKey)}
                  title={memberText(nameOf(r.athleteId))}
                  leading={
                    <Face
                      kind="athlete"
                      size="sm"
                      firstName={firstName}
                      lastName={lastName}
                      seed={r.athleteId}
                      sportKey={f.sportKey}
                    />
                  }
                  trailing={
                    <Pill
                      label={t("mobile.match.fair.short", { minutes: r.short })}
                      tone={r.atRisk ? "danger" : "warning"}
                    />
                  }
                />
              );
            })}
            {fair.suggestion ? (
              <Text className="px-1 font-body-medium text-sm text-foreground">
                {memberText(
                  t("mobile.match.fair.suggest", {
                    in: nameOf(fair.suggestion.inAthleteId),
                    out: nameOf(fair.suggestion.outAthleteId),
                  }),
                )}
              </Text>
            ) : null}
          </Section>
        </Rise>
      ) : null}

      {halfOn && state.phase === "break" ? (
        <Rise index={4}>
          <Section title={t("mobile.match.half.title")}>
            <Card className="gap-3">
              <AiAction
                action={t("mobile.match.half.action")}
                working={ai.state.status === "running"}
                used={ai.state.status === "done"}
                onPress={() =>
                  ai.start({ capability: "match.halftime-points", subjectId: fixtureId })
                }
              />
              <AiResult state={ai.state} onRetry={ai.retry} />
              {ai.state.status === "done" ? <AiDraftLabel /> : null}
            </Card>
          </Section>
        </Rise>
      ) : null}

      {state.phase === "full_time" && log.data?.canConfirm && !log.data.confirmed ? (
        <Rise index={5}>
          <View className="gap-2">
            <Button
              testID="match.mode.confirm"
              isDisabled={pending > 0 || confirm.isPending || !online}
              accessibilityLabel={t("mobile.match.fullTime.confirm")}
              onPress={confirmFullTime}
              className="min-h-12"
            >
              {confirm.isPending ? <ButtonSpinner /> : null}
              <Button.Label className="font-body-semibold">
                {t("mobile.match.fullTime.confirm")}
              </Button.Label>
            </Button>
            {!online ? (
              <Text
                testID="match.mode.confirm.offline"
                accessibilityLiveRegion="polite"
                className="px-1 font-body text-xs text-muted"
              >
                {t("mobile.offline.needsConnection")}
              </Text>
            ) : null}
          </View>
        </Rise>
      ) : null}
      {log.data?.confirmed ? (
        <Rise index={5}>
          <Button
            variant="secondary"
            testID="match.mode.summary"
            accessibilityLabel={t("mobile.match.summary.open")}
            onPress={() =>
              router.push({ pathname: "/match/[fixtureId]/summary", params: { fixtureId } })
            }
            className="min-h-12"
          >
            <Button.Label className="font-body-semibold">
              {t("mobile.match.summary.open")}
            </Button.Label>
          </Button>
        </Rise>
      ) : null}

      <Rise index={6}>
        <Section title={t("mobile.match.log.title")} pictogram="report">
          {merged.filter((e) => !e.voidedAt).length === 0 ? (
            <Empty
              compact
              pictogram="report"
              testID="match.mode.log.empty"
              title={t("mobile.match.log.empty")}
              description={t("mobile.development.state.logEmptyBody")}
            />
          ) : null}
          {merged
            .filter((e) => !e.voidedAt)
            .slice(-12)
            .reverse()
            .map((e) => (
              <StripeRow
                key={e.clientEventId}
                testID={`match.mode.log.${e.clientEventId}`}
                programme={programmeOf(f.sportKey)}
                title={memberText(describe(t, e, nameOf))}
                subtitleLines={1}
                leading={
                  <Text
                    accessibilityLabel={t("mobile.match.minuteA11y", { minute: e.minute })}
                    className="w-10 font-body-semibold text-base text-foreground"
                    style={{ fontVariant: ["tabular-nums"] }}
                    maxFontSizeMultiplier={1.4}
                  >
                    {`${e.minute}′`}
                  </Text>
                }
                trailing={
                  <View className="flex-row items-center gap-1">
                    {e.pending ? (
                      <Pill label={t("mobile.match.pending")} tone="neutral" icon={null} />
                    ) : null}
                    {canRecord && !log.data?.confirmed ? (
                      <PressableScale
                        testID={`match.mode.log.void.${e.clientEventId}`}
                        accessibilityRole="button"
                        accessibilityLabel={t("mobile.match.void.a11y", {
                          event: describe(t, e, nameOf),
                        })}
                        onPress={() => undo(e)}
                        className="min-h-11 justify-center px-2"
                      >
                        <Text className="font-body-medium text-sm text-danger">
                          {t("mobile.match.void.short")}
                        </Text>
                      </PressableScale>
                    ) : null}
                  </View>
                }
              />
            ))}
        </Section>
      </Rise>
    </Screen>
  );
}

function describe(
  t: ReturnType<typeof useI18n>["t"],
  e: MatchLogEvent,
  nameOf: (id: string | null) => string,
): string {
  switch (e.kind) {
    case "goal":
      return e.side === "ours"
        ? e.assistAthleteId
          ? t("mobile.match.event.goalAssist", {
              name: nameOf(e.athleteId),
              assist: nameOf(e.assistAthleteId),
            })
          : t("mobile.match.event.goal", { name: nameOf(e.athleteId) })
        : t("mobile.match.event.conceded");
    case "substitution":
      return t("mobile.match.event.sub", {
        in: nameOf(e.inAthleteId),
        out: nameOf(e.outAthleteId),
      });
    case "card":
      return t(e.card === "red" ? "mobile.match.event.red" : "mobile.match.event.yellow", {
        name: nameOf(e.athleteId),
      });
    case "shot":
      return t("mobile.match.event.shot", { name: nameOf(e.athleteId) });
    case "injury_flag":
      return t("mobile.match.event.injury", { name: nameOf(e.athleteId) });
    case "note":
      return t("mobile.match.event.note");
    case "kickoff":
      return t("mobile.match.event.kickoff", { period: e.period });
    case "period_end":
      return t("mobile.match.event.periodEnd", { period: e.period });
    default:
      return t("mobile.match.event.fullTime");
  }
}
