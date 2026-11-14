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
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Pressable, Text, TextInput, View } from "react-native";

import { AiResult } from "@/components/ai/ai-result";
import { useAiRun } from "@/components/ai/use-ai-run";
import { AiAction } from "@/components/ui/ai-action";
import { AiDraftLabel } from "@/components/ui/ai-draft-label";
import { Pill } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { DataNum } from "@/components/ui/typography";
import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { matchQueueKey } from "@/lib/match-queue-store";
import { useToast } from "@/lib/toast";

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
      <Screen>
        <Stack.Screen options={{ title: t("mobile.match.mode.title") }} />
        <Text className="font-body text-sm text-muted">{t("mobile.match.unavailable")}</Text>
      </Screen>
    );
  return (
    <QueryState query={fixture}>{(f) => <MatchMode f={f} fixtureId={fixtureId} />}</QueryState>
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
  const [queue, setQueue] = useState<MatchQueue>(emptyMatchQueue());
  const [loaded, setLoaded] = useState(false);
  const [pick, setPick] = useState<Pick | null>(null);
  const [starters, setStarters] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const lastReminder = useRef<number | null>(null);
  const syncing = useRef(false);

  // Restore and persist the queue (ids only: persistableMatchQueue drops note text; sign-out
  // drops it: lib/match-queue-store.ts).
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
  }, [fairOn, fair, minute, state.phase, toast, t]);

  // Sync: events in batches, then voids one by one. A failure leaves the queue as it was.
  const flush = useCallback(async () => {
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
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        toast.show({ variant: "danger", label: e.message });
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
  }, [queue, fixtureId, sync, voidEvent, toast]);
  useEffect(() => {
    if (loaded && queue.items.length) void flush();
  }, [loaded, queue, flush]);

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
                  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
                  toast.show({
                    variant: "danger",
                    label: isApiError(e)
                      ? e.code === "aborted"
                        ? t("mobile.match.reload")
                        : e.message
                      : t("mobile.match.error"),
                  });
                  if (isApiError(e) && e.code === "aborted") void log.refetch();
                },
              },
            ),
        },
      ],
    );

  const canRecord = log.data?.canRecord ?? f.canEnterResult;
  const pending = queue.items.length;
  const onPitch = [...mins.onPitch];
  const bench = f.roster.map((r) => r.athleteId).filter((id) => !mins.onPitch.has(id));
  const live = state.phase === "live";
  const clock = `${String(minute).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;

  const players = (ids: readonly string[], onChoose: (id: string) => void, selected?: string[]) => (
    <View className="flex-row flex-wrap gap-2">
      {ids.map((id) => {
        const chosen = selected?.includes(id) ?? false;
        return (
          <Pressable
            key={id}
            accessibilityRole="button"
            accessibilityState={{ selected: chosen }}
            accessibilityLabel={nameOf(id)}
            onPress={() => {
              void Haptics.selectionAsync();
              onChoose(id);
            }}
            className={`min-h-11 justify-center rounded-full border px-3 ${chosen ? "border-accent bg-accent-soft" : "border-border bg-surface"}`}
          >
            <Text className="font-body-medium text-sm text-foreground">
              {chosen ? "✓ " : ""}
              {nameOf(id)}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );

  const padButton = (label: string, onPress: () => void, disabled = false) => (
    <Button
      key={label}
      variant="secondary"
      isDisabled={disabled || !canRecord}
      accessibilityLabel={label}
      onPress={() => {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        onPress();
      }}
      className="min-h-14 flex-1 basis-[30%]"
    >
      <Button.Label className="font-body-semibold">{label}</Button.Label>
    </Button>
  );

  return (
    <Screen onRefresh={log.refetch}>
      <Stack.Screen options={{ title: t("mobile.match.mode.title") }} />
      <Card className="items-center gap-2">
        <Text className="font-body text-xs text-muted">{f.team?.name ?? f.competitionName}</Text>
        <DataNum
          className="text-5xl"
          accessibilityLabel={t("mobile.match.scoreA11y", {
            ours: state.ours,
            theirs: state.theirs,
          })}
        >
          {state.ours} – {state.theirs}
        </DataNum>
        <View className="flex-row items-center gap-2">
          <DataNum
            className="text-lg"
            accessibilityLabel={t("mobile.match.minuteA11y", { minute })}
          >
            {clock}
          </DataNum>
          <Pill
            label={t(`mobile.match.phase.${state.phase}` as never)}
            tone={live ? "success" : state.phase === "full_time" ? "neutral" : "info"}
          />
        </View>
        {pending ? (
          <Text accessibilityLiveRegion="polite" className="font-body text-xs text-muted">
            {t("mobile.match.queued", { count: pending })}
          </Text>
        ) : null}
      </Card>

      {state.phase === "not_started" || state.phase === "break" ? (
        <Section
          title={
            state.phase === "not_started"
              ? t("mobile.match.lineup.title")
              : t("mobile.match.break.title")
          }
        >
          <Card className="gap-3">
            {state.phase === "not_started" ? (
              <>
                <Text className="font-body text-sm text-muted">
                  {t("mobile.match.lineup.hint")}
                </Text>
                {players(
                  f.roster.map((r) => r.athleteId),
                  (id) =>
                    setStarters((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id])),
                  starters,
                )}
              </>
            ) : null}
            <Button
              isDisabled={!canRecord || (state.phase === "not_started" && !starters.length)}
              accessibilityLabel={t("mobile.match.pad.kickoff")}
              onPress={() =>
                tap({ kind: "kickoff", onPitch: state.phase === "not_started" ? starters : [] })
              }
            >
              <Button.Label>{t("mobile.match.pad.kickoff")}</Button.Label>
            </Button>
          </Card>
        </Section>
      ) : null}

      {live ? (
        <Section title={t("mobile.match.pad.title")}>
          <View className="flex-row flex-wrap gap-2">
            {padButton(t("mobile.match.pad.weScored"), () => setPick({ kind: "goal" }))}
            {padButton(t("mobile.match.pad.theyScored"), () =>
              tap({ kind: "goal", side: "theirs" }),
            )}
            {padButton(t("mobile.match.pad.sub"), () => setPick({ kind: "sub_out" }))}
            {padButton(t("mobile.match.pad.card"), () => setPick({ kind: "card" }))}
            {padButton(t("mobile.match.pad.shot"), () => setPick({ kind: "shot" }))}
            {padButton(t("mobile.match.pad.injury"), () => setPick({ kind: "injury" }))}
            {padButton(t("mobile.match.pad.note"), () => setPick({ kind: "note" }))}
            {padButton(t("mobile.match.pad.periodEnd"), () => tap({ kind: "period_end" }))}
            {padButton(t("mobile.match.pad.fullTime"), () => tap({ kind: "full_time" }))}
          </View>
        </Section>
      ) : null}

      {pick ? (
        <Card className="gap-3">
          <Text className="font-body-semibold text-base text-foreground">
            {t(`mobile.match.pick.${pick.kind}` as never)}
          </Text>
          {pick.kind === "goal"
            ? players(onPitch, (id) => setPick({ kind: "assist", scorer: id }))
            : null}
          {pick.kind === "assist" ? (
            <>
              {players(
                onPitch.filter((id) => id !== pick.scorer),
                (id) =>
                  tap({ kind: "goal", side: "ours", athleteId: pick.scorer, assistAthleteId: id }),
              )}
              <Button
                variant="ghost"
                accessibilityLabel={t("mobile.match.pick.noAssist")}
                onPress={() => tap({ kind: "goal", side: "ours", athleteId: pick.scorer })}
              >
                <Button.Label>{t("mobile.match.pick.noAssist")}</Button.Label>
              </Button>
            </>
          ) : null}
          {pick.kind === "sub_out"
            ? players(onPitch, (id) => setPick({ kind: "sub_in", out: id }))
            : null}
          {pick.kind === "sub_in"
            ? players(bench, (id) =>
                tap({ kind: "substitution", outAthleteId: pick.out, inAthleteId: id }),
              )
            : null}
          {pick.kind === "card"
            ? players(onPitch, (id) => setPick({ kind: "card_colour", athleteId: id }))
            : null}
          {pick.kind === "card_colour" ? (
            <View className="flex-row gap-2">
              {(["yellow", "red"] as const).map((c) => (
                <Button
                  key={c}
                  variant="secondary"
                  className="flex-1"
                  accessibilityLabel={t(`mobile.match.card.${c}`)}
                  onPress={() => tap({ kind: "card", card: c, athleteId: pick.athleteId })}
                >
                  <Button.Label>{t(`mobile.match.card.${c}`)}</Button.Label>
                </Button>
              ))}
            </View>
          ) : null}
          {pick.kind === "shot"
            ? players(onPitch, (id) => tap({ kind: "shot", side: "ours", athleteId: id }))
            : null}
          {pick.kind === "injury" ? (
            <>
              <Text className="font-body text-xs text-muted">{t("mobile.match.injury.hint")}</Text>
              {players(onPitch, (id) => tap({ kind: "injury_flag", athleteId: id }))}
            </>
          ) : null}
          {pick.kind === "note" ? (
            <>
              <TextInput
                value={note}
                onChangeText={setNote}
                multiline
                maxLength={500}
                accessibilityLabel={t("mobile.match.note.label")}
                accessibilityHint={t("mobile.match.note.dictate")}
                placeholder={t("mobile.match.note.placeholder")}
                className="min-h-20 rounded-md border border-border bg-surface p-3 font-body text-base text-foreground"
              />
              <Text className="font-body text-xs text-muted">{t("mobile.match.note.dictate")}</Text>
              <Button
                isDisabled={!note.trim()}
                accessibilityLabel={t("mobile.match.note.save")}
                onPress={() => {
                  tap({ kind: "note", noteText: note.trim() });
                  setNote("");
                }}
              >
                <Button.Label>{t("mobile.match.note.save")}</Button.Label>
              </Button>
            </>
          ) : null}
          <Button
            variant="ghost"
            accessibilityLabel={t("mobile.match.pick.cancel")}
            onPress={() => setPick(null)}
          >
            <Button.Label>{t("mobile.match.pick.cancel")}</Button.Label>
          </Button>
        </Card>
      ) : null}

      {fairOn && state.phase !== "not_started" ? (
        <Section title={t("mobile.match.fair.title")}>
          <Card className="gap-2">
            <Text className="font-body text-sm text-muted">
              {t("mobile.match.fair.target", {
                minutes: fair.target,
                met: fair.met,
                total: fair.rows.length,
              })}
            </Text>
            {fair.behind.slice(0, 5).map((r) => (
              <View key={r.athleteId} className="flex-row items-center justify-between">
                <Text className="font-body text-sm text-foreground">{nameOf(r.athleteId)}</Text>
                <Pill
                  label={t("mobile.match.fair.short", { minutes: r.short })}
                  tone={r.atRisk ? "danger" : "warning"}
                />
              </View>
            ))}
            {fair.suggestion ? (
              <Text className="font-body-medium text-sm text-foreground">
                {t("mobile.match.fair.suggest", {
                  in: nameOf(fair.suggestion.inAthleteId),
                  out: nameOf(fair.suggestion.outAthleteId),
                })}
              </Text>
            ) : null}
          </Card>
        </Section>
      ) : null}

      {halfOn && state.phase === "break" ? (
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
      ) : null}

      {state.phase === "full_time" && log.data?.canConfirm && !log.data.confirmed ? (
        <Button
          isDisabled={pending > 0 || confirm.isPending}
          accessibilityLabel={t("mobile.match.fullTime.confirm")}
          onPress={confirmFullTime}
        >
          <Button.Label>{t("mobile.match.fullTime.confirm")}</Button.Label>
        </Button>
      ) : null}
      {log.data?.confirmed ? (
        <Button
          variant="secondary"
          accessibilityLabel={t("mobile.match.summary.open")}
          onPress={() =>
            router.push({ pathname: "/match/[fixtureId]/summary", params: { fixtureId } })
          }
        >
          <Button.Label>{t("mobile.match.summary.open")}</Button.Label>
        </Button>
      ) : null}

      <Section title={t("mobile.match.log.title")}>
        <Card className="gap-2">
          {merged.filter((e) => !e.voidedAt).length === 0 ? (
            <Text className="font-body text-sm text-muted">{t("mobile.match.log.empty")}</Text>
          ) : null}
          {merged
            .filter((e) => !e.voidedAt)
            .slice(-12)
            .reverse()
            .map((e) => (
              <View key={e.clientEventId} className="flex-row items-center justify-between gap-2">
                <View className="flex-1 flex-row items-center gap-2">
                  <DataNum className="w-10 text-sm">{e.minute}′</DataNum>
                  <Text className="flex-1 font-body text-sm text-foreground">
                    {describe(t, e, nameOf)}
                  </Text>
                  {e.pending ? (
                    <Pill label={t("mobile.match.pending")} tone="neutral" icon={null} />
                  ) : null}
                </View>
                {canRecord && !log.data?.confirmed ? (
                  <Pressable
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
                  </Pressable>
                ) : null}
              </View>
            ))}
        </Card>
      </Section>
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
