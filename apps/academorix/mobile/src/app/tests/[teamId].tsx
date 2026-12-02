import { isNotAvailable, type RosterEntry, type TestBatteryView } from "@academorix/api";
import { useTeam, useTestBattery, useTestSession, useTestSessions } from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { Stack, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { useMemo, useState } from "react";
import { Text, View } from "react-native";
import { useCSSVariable } from "uniwind";

import { programmeTone } from "@/src/components/brand/programme-tone";
import { ReadNotice } from "@/src/components/development/read-notice";
import { recordAccess } from "@/src/components/development/state-model";
import { TeamSuggestions } from "@/src/components/development/suggestion-queue";
import { TestAthleteRow } from "@/src/components/development/test-athlete-row";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { ChoiceChip } from "@/src/components/ui/choice-chip";
import { Empty } from "@/src/components/ui/empty";
import { HeroPoster } from "@/src/components/ui/hero-poster";
import { OfflineBanner } from "@/src/components/ui/offline-banner";
import { Pill } from "@/src/components/ui/pill";
import { Rise } from "@/src/components/ui/rise";
import { ListScreen, QueryState } from "@/src/components/ui/screen";
import { SpeedBars } from "@/src/components/ui/speed-bars";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { shortDate } from "@/src/functions/format.function";
import { localizedSport } from "@/src/functions/domain-labels.function";
import * as Haptics from "@/src/functions/haptics.function";
import { toastFailure } from "@/src/components/commerce/feedback";
import { useI18n } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";
import { useQueue, useQueueStatus } from "@/src/components/queue-runtime/queue-runtime";
import { useToast } from "@/src/functions/toast.function";

type Test = TestBatteryView["tests"][number];

/** "3,42" and "3.42" both parse; blank or non-numeric is null. */
function parseValue(raw: string | undefined): number | null {
  if (!raw || raw.trim() === "") return null;
  const n = Number(raw.trim().replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

function outOfRange(def: Test, raw: string | undefined): boolean {
  if (!raw || raw.trim() === "") return false;
  const v = parseValue(raw);
  return v === null || v < def.min || v > def.max;
}

const todayIsoDate = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

/**
 * Pitch-side test entry for one team: pick a session (or start a new one) and a test, type each
 * athlete's result. Saving always goes through the offline queue (`test.record`): it is sent at
 * once when online, and kept on the phone until signal returns otherwise.
 */
export default function TeamTestEntry() {
  const { teamId } = useLocalSearchParams<{ teamId: string }>();
  const id = teamId as Id<"team">;
  const teamQ = useTeam(id);
  const batteryQ = useTestBattery(id);
  const sessionsQ = useTestSessions(id);
  const { t } = useI18n();
  return (
    <QueryState query={teamQ} title={t("mobile.queryState.title.tests")}>
      {(team) => (
        <QueryState query={batteryQ} title={t("mobile.queryState.title.tests")}>
          {(battery) => (
            <Entry
              teamId={id}
              teamName={team.team.name}
              sportKey={team.team.sportKey}
              roster={team.roster}
              tests={battery.tests}
              sessions={sessionsQ.data ?? []}
              sessionsFailed={
                sessionsQ.data === undefined &&
                sessionsQ.isError &&
                !isNotAvailable(sessionsQ.error)
              }
              sessionsError={sessionsQ.error}
              onRetrySessions={() => void sessionsQ.refetch()}
              refetch={() =>
                Promise.all([teamQ.refetch(), batteryQ.refetch(), sessionsQ.refetch()])
              }
            />
          )}
        </QueryState>
      )}
    </QueryState>
  );
}

function Entry({
  teamId,
  teamName,
  sportKey,
  roster,
  tests,
  sessions,
  sessionsFailed,
  sessionsError,
  onRetrySessions,
  refetch,
}: {
  teamId: Id<"team">;
  teamName: string;
  sportKey: string;
  roster: readonly RosterEntry[];
  tests: readonly Test[];
  sessions: NonNullable<ReturnType<typeof useTestSessions>["data"]>;
  /** The earlier sessions did not load: the chips would otherwise offer only "New session". */
  sessionsFailed: boolean;
  sessionsError: unknown;
  onRetrySessions: () => void;
  refetch: () => Promise<unknown>;
}) {
  const { t } = useI18n();
  const { toast } = useToast();
  const { enqueue, flush } = useQueue();
  const queued = useQueueStatus("test.record");
  const terms = localizedSport(t, sportKey).terminology;
  const fill = useCSSVariable(programmeTone(sportKey).colorVar);

  // null = a new session; the server names it and dates it by the day tested.
  const [sessionId, setSessionId] = useState<Id<"testSession"> | null>(null);
  const [testKey, setTestKey] = useState<string>(tests[0]?.key ?? "");
  const [values, setValues] = useState<Record<string, Record<string, string>>>({});
  const [saving, setSaving] = useState(false);

  const sessionQ = useTestSession(sessionId);
  // The server's flag decides; a new session is the team's coach's own call.
  const access = recordAccess({
    sessionId,
    canRecord: sessionQ.data?.canRecord,
    fetching: sessionQ.fetchStatus === "fetching",
  });
  const canRecord = access === "yes";
  const test = tests.find((x) => x.key === testKey) ?? null;
  const cells = values[testKey] ?? {};

  const rows = useMemo(
    () => [...roster].sort((a, b) => a.athlete.firstName.localeCompare(b.athlete.firstName)),
    [roster],
  );

  // Only cells inside the test's plausible range are sent; the others are flagged.
  const { entered, hasInvalid } = useMemo(() => {
    const out: { athleteId: Id<"athlete">; testKey: string; value: number }[] = [];
    let bad = false;
    for (const [key, perAthlete] of Object.entries(values)) {
      const def = tests.find((x) => x.key === key);
      if (!def) continue;
      for (const [athleteId, raw] of Object.entries(perAthlete)) {
        if (outOfRange(def, raw)) bad = true;
        const v = parseValue(raw);
        if (v !== null && v >= def.min && v <= def.max) {
          out.push({ athleteId: athleteId as Id<"athlete">, testKey: key, value: v });
        }
      }
    }
    return { entered: out, hasInvalid: bad };
  }, [values, tests]);

  const save = async () => {
    if (entered.length === 0 || hasInvalid || saving) return;
    setSaving(true);
    try {
      await enqueue({
        kind: "test.record",
        sessionId,
        teamId,
        testedOn: todayIsoDate(),
        results: entered,
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setValues({});
      toast.show({ variant: "success", label: t("mobile.tests.saved", { count: entered.length }) });
      void flush();
    } catch (e) {
      toastFailure(toast, t("mobile.tests.saveFailed"), e);
    } finally {
      setSaving(false);
    }
  };

  // Athletes with a plausible result typed for the chosen test (the bar and the line under it).
  const done = rows.filter((r) => parseValue(cells[r.athlete.id]) !== null).length;

  const header = (
    <View className="gap-4">
      {/* The tone pool behind the top of the body. */}
      <View pointerEvents="none" className="absolute -inset-x-4 -top-2">
        <ToneGlow testID="tests.glow" programme={sportKey} height={240} />
      </View>
      <OfflineBanner />
      <HeroPoster
        index={0}
        testID="tests.poster"
        programme={sportKey}
        eyebrow={memberText(teamName)}
        title={t("mobile.tests.entryTitle")}
      />
      {queued.pending > 0 ? (
        <Pill label={t("mobile.tests.waiting", { count: queued.pending })} tone="warning" />
      ) : null}
      <Rise index={1}>
        <View className="gap-2">
          <Text className="font-body-semibold text-sm text-muted">
            {t("mobile.tests.sessionLabel")}
          </Text>
          <View className="flex-row flex-wrap gap-2">
            <ChoiceChip
              size="touch"
              shape="soft"
              testID="tests.session.new"
              label={t("mobile.tests.newSession")}
              accessibilityLabel={t("mobile.tests.newSessionA11y")}
              selected={sessionId === null}
              onPress={() => setSessionId(null)}
            />
            {sessions.slice(0, 6).map((s) => (
              <ChoiceChip
                key={s.id}
                size="touch"
                shape="soft"
                testID={`tests.session.${s.id}`}
                label={memberText(`${s.title} · ${shortDate(s.testedOn)}`)}
                accessibilityLabel={t("mobile.tests.sessionA11y", {
                  title: s.title,
                  date: shortDate(s.testedOn),
                })}
                selected={sessionId === s.id}
                onPress={() => setSessionId(s.id)}
              />
            ))}
          </View>
          {sessionsFailed ? (
            <ReadNotice
              testID="tests.sessions.error"
              title={t("mobile.development.state.sessionsFailed")}
              error={sessionsError}
              onRetry={onRetrySessions}
            />
          ) : null}
        </View>
      </Rise>
      <Rise index={2}>
        <View className="gap-2">
          <Text className="font-body-semibold text-sm text-muted">
            {t("mobile.tests.testLabel")}
          </Text>
          <View className="flex-row flex-wrap gap-2">
            {tests.map((x) => (
              <ChoiceChip
                key={x.key}
                size="touch"
                shape="soft"
                testID={`tests.metric.${x.key}`}
                label={x.short}
                accessibilityLabel={t("mobile.tests.metricA11y", { test: x.label, unit: x.unit })}
                selected={testKey === x.key}
                onPress={() => setTestKey(x.key)}
              />
            ))}
          </View>
          {test ? (
            <Text className="font-body text-sm text-muted">
              {t("mobile.tests.range", {
                test: test.label,
                unit: test.unit,
                min: test.min,
                max: test.max,
              })}
            </Text>
          ) : null}
        </View>
      </Rise>
      {access === "no" ? <Pill label={t("mobile.tests.cannotRecord")} tone="warning" /> : null}
      {access === "checking" ? (
        <Pill label={t("mobile.development.state.checkingAccess")} tone="neutral" icon={null} />
      ) : null}
      {rows.length > 0 ? (
        <Rise index={3}>
          <View className="gap-1.5 px-1">
            <Text className="font-body text-sm text-muted">
              {t("mobile.coachDev.tests.entered", { done, total: rows.length })}
            </Text>
            <SpeedBars
              testID="tests.progress"
              value={(done / rows.length) * 100}
              {...(typeof fill === "string" ? { color: fill } : {})}
              showValue={false}
              label={t("mobile.coachDev.tests.enteredBar")}
            />
          </View>
        </Rise>
      ) : null}
      {/* Test-result suggestions for this team: the coach decides each; nothing moves on its own. */}
      <TeamSuggestions teamId={teamId} sportKey={sportKey} />
    </View>
  );

  return (
    <View className="flex-1 bg-background">
      <Stack.Screen options={{ title: t("mobile.tests.entryTitle") }} />
      <ListScreen
        testID="tests.entry"
        onRefresh={refetch}
        contentClassName="pt-4"
        data={rows}
        header={header}
        keyExtractor={(r) => r.athlete.id}
        empty={
          <Empty
            illustration="empty-week"
            title={t("mobile.tests.noAthletesTitle", { squad: terms.squad })}
            description={t("mobile.tests.noAthletesBody")}
          />
        }
        renderItem={(r) => {
          const raw = cells[r.athlete.id] ?? "";
          return (
            <TestAthleteRow
              entry={r}
              sportKey={sportKey}
              test={test}
              raw={raw}
              invalid={test ? outOfRange(test, raw) : false}
              editable={canRecord}
              onChange={(v) =>
                setValues((prev) => ({
                  ...prev,
                  [testKey]: { ...prev[testKey], [r.athlete.id]: v },
                }))
              }
            />
          );
        }}
        footer={
          <Button
            testID="tests.save"
            size="lg"
            isDisabled={entered.length === 0 || hasInvalid || saving || !canRecord}
            onPress={() => void save()}
            accessibilityLabel={t("mobile.tests.saveA11y", { count: entered.length })}
            className="min-h-12"
          >
            {saving ? <ButtonSpinner /> : null}
            <Button.Label className="font-body-semibold">
              {t("mobile.tests.save", { count: entered.length })}
            </Button.Label>
          </Button>
        }
      />
    </View>
  );
}
