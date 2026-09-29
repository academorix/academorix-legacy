import type { EventDetail, RosterEntry } from "@academorix/api";
import { isApiError } from "@academorix/api";
import { useAttendance, useEvent, useSaveAttendance, useTeam } from "@academorix/api/react";
import {
  sport,
  type AttendanceMark,
  type AttendanceSheet,
  type AttendanceStatus,
  type Id,
} from "@academorix/domain";
import * as Haptics from "expo-haptics";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Button, Spinner, useToast } from "heroui-native";
import { Lock, TriangleAlert } from "lucide-react-native";
import { useMemo, useState } from "react";
import { Text, View } from "react-native";

import { AttendanceToggle } from "@/components/coach/attendance-toggle";
import { attendanceOpen, useNow } from "@/components/coach/use-now";
import { ATTENDANCE } from "@/components/status";
import { Avatar } from "@/components/ui/avatar";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Icon } from "@/components/ui/icon";
import { Pill } from "@/components/ui/pill";
import { ListSkeleton, QueryState, Screen } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { DataNum } from "@/components/ui/typography";
import { dayLabel, timeRange } from "@/lib/format";

type Athletes = Map<string, { firstName: string; lastName: string; photoUrl: string | null }>;

const STATE_LABEL: Record<
  AttendanceSheet["state"],
  { label: string; tone: "neutral" | "warning" | "success" | "danger" }
> = {
  draft: { label: "Draft", tone: "neutral" },
  submitted: { label: "Submitted — awaiting head coach", tone: "warning" },
  confirmed: { label: "Confirmed", tone: "success" },
  rejected: { label: "Returned — please review", tone: "danger" },
};

/** C2 — the register. Opens 30 min before start (server-enforced); a stale version is `aborted`. */
export default function AttendanceScreen() {
  const { eventId } = useLocalSearchParams<{ eventId: string }>();
  const id = eventId as Id<"event">;
  const eventQ = useEvent(id);
  const sheetQ = useAttendance(id);
  return (
    <QueryState query={eventQ}>
      {(detail) => (
        <QueryState query={sheetQ}>
          {(sheet) => (
            // Keyed by version: a newer sheet (after a save or an `aborted` reload) resets local edits.
            <Register
              key={sheet.version}
              detail={detail}
              sheet={sheet}
              refetch={async () => {
                await Promise.all([sheetQ.refetch(), eventQ.refetch()]);
              }}
            />
          )}
        </QueryState>
      )}
    </QueryState>
  );
}

function Register({
  detail,
  sheet,
  refetch,
}: {
  detail: EventDetail;
  sheet: AttendanceSheet;
  refetch: () => Promise<void>;
}) {
  const { event, team } = detail;
  const teamQ = useTeam(team.id);
  const save = useSaveAttendance();
  const { toast } = useToast();
  const now = useNow();
  const t = sport(event.sportKey).terminology;
  const kind = event.kind === "match" ? t.event : t.training;

  const [marks, setMarks] = useState<Record<string, AttendanceStatus>>(() => toRecord(sheet.marks));
  const [dirty, setDirty] = useState(false);

  const readOnly = sheet.state === "confirmed" || event.status === "cancelled";
  const notOpen = !attendanceOpen(event.startsAt, now);

  const athletes: Athletes = useMemo(() => {
    const m: Athletes = new Map();
    for (const r of detail.rsvps) m.set(r.athleteId, r.athlete);
    for (const r of teamQ.data?.roster ?? []) m.set(r.athlete.id, r.athlete);
    return m;
  }, [detail.rsvps, teamQ.data]);
  const roster: Map<string, RosterEntry> = useMemo(
    () => new Map((teamQ.data?.roster ?? []).map((r) => [r.athlete.id, r])),
    [teamQ.data],
  );

  const rows = useMemo(
    () =>
      sheet.marks
        .map((m) => ({ id: m.athleteId, athlete: athletes.get(m.athleteId) }))
        .sort((a, b) => (a.athlete?.firstName ?? "").localeCompare(b.athlete?.firstName ?? "")),
    [sheet.marks, athletes],
  );

  const counts = useMemo(() => {
    const c: Record<AttendanceStatus, number> = { present: 0, late: 0, absent: 0, excused: 0 };
    for (const s of Object.values(marks)) c[s]++;
    return c;
  }, [marks]);

  const setOne = (athleteId: string, s: AttendanceStatus) => {
    setMarks((prev) => ({ ...prev, [athleteId]: s }));
    setDirty(true);
  };
  const markAllPresent = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setMarks((prev) => Object.fromEntries(Object.keys(prev).map((k) => [k, "present" as const])));
    setDirty(true);
  };

  const submitWith = (submit: boolean) => {
    const payload: AttendanceMark[] = sheet.marks.map((m) => ({
      ...m,
      status: marks[m.athleteId] ?? m.status,
      method: "manual",
    }));
    save.mutate(
      { eventId: event.id, marks: payload, version: sheet.version, submit },
      {
        onSuccess: (next) => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          if (submit) {
            toast.show({
              variant: "success",
              label: next.state === "confirmed" ? "Attendance confirmed" : "Attendance submitted",
              description: `${event.title} · ${team.name}`,
            });
            router.back();
          } else {
            toast.show({ variant: "default", label: "Draft saved" });
          }
        },
        onError: (e) => {
          if (isApiError(e, "aborted")) {
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
            toast.show({
              variant: "warning",
              label: "Register was updated elsewhere",
              description: "We've reloaded the latest version — check and save again.",
            });
            void refetch();
            return;
          }
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          toast.show({
            variant: "danger",
            label: "Couldn't save attendance",
            description: e instanceof Error ? e.message : undefined,
          });
        },
      },
    );
  };

  return (
    <View className="flex-1 bg-background">
      <Stack.Screen options={{ title: `${kind} register` }} />
      <Screen onRefresh={refetch} contentClassName="pt-4">
        <View className="gap-1 px-1">
          <Text className="font-heading-bold uppercase text-xl text-foreground">{event.title}</Text>
          <Text className="font-body text-sm text-muted">
            {team.name} · {dayLabel(event.startsAt, now)} {timeRange(event.startsAt, event.endsAt)}
          </Text>
          <View className="mt-2 flex-row flex-wrap gap-1.5">
            <Pill label={STATE_LABEL[sheet.state].label} tone={STATE_LABEL[sheet.state].tone} />
            {event.status === "cancelled" ? <Pill label="Cancelled" tone="danger" /> : null}
          </View>
        </View>

        {readOnly ? (
          <Card className="flex-row items-center gap-3">
            <Icon as={Lock} size={18} color="muted" />
            <Text className="flex-1 font-body text-sm text-muted">
              {event.status === "cancelled"
                ? `This ${kind.toLowerCase()} was cancelled — the register is closed.`
                : "This register is confirmed and can no longer be changed."}
            </Text>
          </Card>
        ) : notOpen ? (
          <Card className="flex-row items-center gap-3 border-warning/40">
            <Icon as={TriangleAlert} size={18} color="warning" />
            <Text className="flex-1 font-body text-sm text-foreground">
              Attendance opens 30 minutes before the start. You can prepare marks, but saving will
              be refused until then.
            </Text>
          </Card>
        ) : null}

        <View
          accessible
          accessibilityLabel={`${counts.present} present, ${counts.late} late, ${counts.absent} absent, ${counts.excused} excused`}
          className="flex-row gap-2"
        >
          {(Object.keys(ATTENDANCE) as AttendanceStatus[]).map((s) => (
            <View
              key={s}
              className="flex-1 items-center rounded-md border border-border bg-surface py-2.5"
            >
              <DataNum className="text-xl">{counts[s]}</DataNum>
              <Text className="font-body text-xs text-muted">{ATTENDANCE[s].label}</Text>
            </View>
          ))}
        </View>

        <Section
          title={`${rows.length} athletes`}
          action={readOnly ? undefined : "Mark all present"}
          onAction={readOnly ? undefined : markAllPresent}
        >
          {teamQ.isPending && athletes.size === 0 ? (
            <ListSkeleton rows={5} />
          ) : (
            <View className="overflow-hidden rounded-md border border-border bg-surface">
              {rows.map(({ id, athlete }, i) => {
                const name = athlete ? `${athlete.firstName} ${athlete.lastName}` : "Athlete";
                const jersey = roster.get(id)?.enrollment.jerseyNumber;
                return (
                  <View
                    key={id}
                    className={`flex-row items-center gap-3 px-3 py-2.5 ${i > 0 ? "border-t border-border" : ""}`}
                  >
                    <Avatar
                      firstName={athlete?.firstName ?? "?"}
                      lastName={athlete?.lastName ?? ""}
                      photoUrl={athlete?.photoUrl}
                      seed={id}
                      size="sm"
                    />
                    <View className="flex-1">
                      <Text
                        numberOfLines={1}
                        className="font-body-semibold text-sm text-foreground"
                      >
                        {name}
                      </Text>
                      {jersey != null ? (
                        <Text className="font-body text-xs text-muted">#{jersey}</Text>
                      ) : null}
                    </View>
                    <AttendanceToggle
                      athleteName={name}
                      value={marks[id] ?? "absent"}
                      onChange={(s) => setOne(id, s)}
                      disabled={readOnly || save.isPending}
                    />
                  </View>
                );
              })}
            </View>
          )}
        </Section>

        {!readOnly ? (
          <View className="gap-3">
            <Button
              onPress={() => submitWith(true)}
              isDisabled={save.isPending}
              accessibilityLabel="Submit attendance"
            >
              {save.isPending && save.variables?.submit ? <ButtonSpinner /> : null}
              <Button.Label className="font-body-semibold">Submit register</Button.Label>
            </Button>
            <Button
              variant="secondary"
              onPress={() => submitWith(false)}
              isDisabled={save.isPending || !dirty}
              accessibilityLabel="Save attendance as draft"
            >
              <Button.Label className="font-body-semibold">Save draft</Button.Label>
            </Button>
          </View>
        ) : null}
      </Screen>
    </View>
  );
}

function toRecord(marks: readonly AttendanceMark[]): Record<string, AttendanceStatus> {
  return Object.fromEntries(marks.map((m) => [m.athleteId, m.status]));
}
