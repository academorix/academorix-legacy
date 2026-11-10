import type { RosterEntry, TestBatteryView } from "@academorix/api";
import {
  useTeam,
  useTestBattery,
  useTestSession,
  useTestSessions,
} from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import { Stack, useLocalSearchParams } from "expo-router";
import { Button, Input, PressableFeedback } from "heroui-native";
import { useMemo, useState } from "react";
import { Text, View } from "react-native";

import { Avatar } from "@/components/ui/avatar";
import { Empty } from "@/components/ui/empty";
import { OfflineBanner } from "@/components/ui/offline-banner";
import { Pill } from "@/components/ui/pill";
import { ListScreen, QueryState } from "@/components/ui/screen";
import { shortDate } from "@/lib/format";
import { localizedSport } from "@/lib/domain-labels";
import * as Haptics from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { useQueue, useQueueStatus } from "@/lib/queue-runtime";
import { useToast } from "@/lib/toast";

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

function Choice({
  label,
  selected,
  onPress,
  testID,
  accessibilityLabel,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  testID: string;
  accessibilityLabel: string;
}) {
  return (
    <PressableFeedback
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected }}
      onPress={() => {
        void Haptics.selectionAsync();
        onPress();
      }}
      className={`rounded-md border px-3 py-2 ${selected ? "border-link bg-surface-secondary" : "border-border bg-surface"}`}
    >
      <Text
        className={`text-sm ${selected ? "font-body-bold text-foreground" : "font-body text-muted"}`}
      >
        {selected ? `✓ ${label}` : label}
      </Text>
    </PressableFeedback>
  );
}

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
  return (
    <QueryState query={teamQ}>
      {(team) => (
        <QueryState query={batteryQ}>
          {(battery) => (
            <Entry
              teamId={id}
              sportKey={team.team.sportKey}
              roster={team.roster}
              tests={battery.tests}
              sessions={sessionsQ.data ?? []}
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
  sportKey,
  roster,
  tests,
  sessions,
  refetch,
}: {
  teamId: Id<"team">;
  sportKey: string;
  roster: readonly RosterEntry[];
  tests: readonly Test[];
  sessions: NonNullable<ReturnType<typeof useTestSessions>["data"]>;
  refetch: () => Promise<unknown>;
}) {
  const { t } = useI18n();
  const { toast } = useToast();
  const { enqueue, flush } = useQueue();
  const queued = useQueueStatus("test.record");
  const terms = localizedSport(t, sportKey).terminology;

  // null = a new session; the server names it and dates it by the day tested.
  const [sessionId, setSessionId] = useState<Id<"testSession"> | null>(null);
  const [testKey, setTestKey] = useState<string>(tests[0]?.key ?? "");
  const [values, setValues] = useState<Record<string, Record<string, string>>>({});
  const [saving, setSaving] = useState(false);

  const sessionQ = useTestSession(sessionId);
  // The server's flag decides; a new session is the team's coach's own call.
  const canRecord = sessionId ? sessionQ.data?.canRecord !== false : true;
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
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      toast.show({
        variant: "danger",
        label: t("mobile.tests.saveFailed"),
        description: e instanceof Error ? e.message : undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  const header = (
    <View className="gap-4">
      <OfflineBanner />
      {queued.pending > 0 ? (
        <Pill label={t("mobile.tests.waiting", { count: queued.pending })} tone="warning" />
      ) : null}
      <View className="gap-2">
        <Text className="font-body-semibold text-sm text-muted">
          {t("mobile.tests.sessionLabel")}
        </Text>
        <View className="flex-row flex-wrap gap-2">
          <Choice
            testID="tests.session.new"
            label={t("mobile.tests.newSession")}
            accessibilityLabel={t("mobile.tests.newSessionA11y")}
            selected={sessionId === null}
            onPress={() => setSessionId(null)}
          />
          {sessions.slice(0, 6).map((s) => (
            <Choice
              key={s.id}
              testID={`tests.session.${s.id}`}
              label={`${s.title} · ${shortDate(s.testedOn)}`}
              accessibilityLabel={t("mobile.tests.sessionA11y", {
                title: s.title,
                date: shortDate(s.testedOn),
              })}
              selected={sessionId === s.id}
              onPress={() => setSessionId(s.id)}
            />
          ))}
        </View>
      </View>
      <View className="gap-2">
        <Text className="font-body-semibold text-sm text-muted">{t("mobile.tests.testLabel")}</Text>
        <View className="flex-row flex-wrap gap-2">
          {tests.map((x) => (
            <Choice
              key={x.key}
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
      {!canRecord ? <Pill label={t("mobile.tests.cannotRecord")} tone="warning" /> : null}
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
          const name = `${r.athlete.firstName} ${r.athlete.lastName}`;
          const bad = test ? outOfRange(test, raw) : false;
          return (
            <View className="gap-1 rounded-md border border-border bg-surface p-3">
              <View className="flex-row items-center gap-3">
                <Avatar
                  role="athlete"
                  firstName={r.athlete.firstName}
                  lastName={r.athlete.lastName}
                  photoUrl={r.athlete.photoUrl}
                  seed={r.athlete.id}
                  size="sm"
                />
                <Text
                  numberOfLines={1}
                  className="flex-1 font-body-semibold text-base text-foreground"
                >
                  {name}
                </Text>
                <Input
                  testID={`tests.value.${r.athlete.id}`}
                  accessibilityLabel={t("mobile.tests.valueA11y", {
                    name,
                    test: test?.label ?? "",
                  })}
                  value={raw}
                  editable={canRecord}
                  onChangeText={(v) =>
                    setValues((prev) => ({
                      ...prev,
                      [testKey]: { ...(prev[testKey] ?? {}), [r.athlete.id]: v },
                    }))
                  }
                  placeholder={test?.unit ?? ""}
                  keyboardType="decimal-pad"
                  autoCorrect={false}
                  className="w-24 font-body"
                />
              </View>
              {bad && test ? (
                <Text className="font-body text-sm text-danger">
                  {t("mobile.tests.outOfRange", { min: test.min, max: test.max })}
                </Text>
              ) : null}
            </View>
          );
        }}
        footer={
          <Button
            testID="tests.save"
            size="lg"
            isDisabled={entered.length === 0 || hasInvalid || saving || !canRecord}
            onPress={() => void save()}
            accessibilityLabel={t("mobile.tests.saveA11y", { count: entered.length })}
          >
            <Button.Label className="font-body-semibold">
              {t("mobile.tests.save", { count: entered.length })}
            </Button.Label>
          </Button>
        }
      />
    </View>
  );
}
