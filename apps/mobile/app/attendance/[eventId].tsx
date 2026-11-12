import type { EventDetail, RosterEntry } from "@academorix/api";
import { isApiError } from "@academorix/api";
import {
  useAttendance,
  useEffectiveSettings,
  useEvent,
  useSaveAttendance,
  useTeam,
} from "@academorix/api/react";
import {
  type AttendanceMark,
  type AttendanceSheet,
  type AttendanceStatus,
  type Id,
} from "@academorix/domain";
import * as Haptics from "@/lib/haptics";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { Lock, TriangleAlert } from "lucide-react-native";
import { useMemo, useState } from "react";
import { Text, View } from "react-native";

import { useToast } from "@/lib/toast";
import { FilterSegment, filterToolbar } from "@/components/bottom-toolbar";
import { AttendanceToggle } from "@/components/coach/attendance-toggle";
import { attendanceOpen, useNow } from "@/components/coach/use-now";
import { ATTENDANCE } from "@/components/status";
import { Avatar } from "@/components/ui/avatar";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Icon } from "@/components/ui/icon";
import { OfflineBanner } from "@/components/ui/offline-banner";
import { Pill } from "@/components/ui/pill";
import { ListScreen, QueryPending, QueryState } from "@/components/ui/screen";
import { Card, Section } from "@/components/ui/section";
import { DataNum } from "@/components/ui/typography";
import { dayLabel, timeRange } from "@/lib/format";
import { localizedSport } from "@/lib/domain-labels";
import { useI18n } from "@/lib/i18n";
import type { AcademorixMessageKey } from "@/lib/message";
import { useQueue, useQueuedMarks } from "@/lib/queue-runtime";
import { useIsOnline } from "@/lib/connectivity";

type Athletes = Map<string, { firstName: string; lastName: string; photoUrl: string | null }>;

const STATE_LABEL: Record<
  AttendanceSheet["state"],
  { labelKey: AcademorixMessageKey; tone: "neutral" | "warning" | "success" | "danger" }
> = {
  draft: { labelKey: "mobile.labels.state.draft", tone: "neutral" },
  submitted: { labelKey: "mobile.attendance.state.submitted", tone: "warning" },
  confirmed: { labelKey: "mobile.attendance.state.confirmed", tone: "success" },
  rejected: { labelKey: "mobile.attendance.state.rejected", tone: "danger" },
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
  const { t } = useI18n();
  const { event, team } = detail;
  const teamQ = useTeam(team.id);
  const save = useSaveAttendance();
  const { toast } = useToast();
  const now = useNow();
  const terms = localizedSport(t, event.sportKey).terminology;
  const kind = event.kind === "match" ? terms.event : terms.training;
  const online = useIsOnline();
  const { enqueue } = useQueue();
  const queuedMarks = useQueuedMarks(event.id);
  // spec 057 V.27: the coach may turn offline marks off (then an offline save waits for signal).
  const offlineAllowed =
    useEffectiveSettings("user").data?.entries.find((e) => e.key === "attendance.offline")
      ?.value !== false;

  const [marks, setMarks] = useState<Record<string, AttendanceStatus>>(() => toRecord(sheet.marks));
  const [dirty, setDirty] = useState(false);

  // Overlay queued marks on top of server marks
  const displayedMarks = useMemo(() => {
    const base = toRecord(sheet.marks);
    for (const entry of queuedMarks) {
      if (entry.payload.kind === "attendance.mark") {
        base[entry.payload.athleteId] = entry.payload.status;
      }
    }
    return base;
  }, [sheet.marks, queuedMarks]);

  const readOnly = sheet.state === "confirmed" || event.status === "cancelled";
  // Sent back by the head coach / a manager (2.61); cleared by the server on resubmit.
  const sentBackNote = sheet.state === "draft" ? (sheet.rejectReason ?? null) : null;
  const notOpen = !attendanceOpen(event.startsAt, now);
  const hasQueued = queuedMarks.length > 0;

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
  const markAll = (status: AttendanceStatus) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setMarks((prev) => Object.fromEntries(Object.keys(prev).map((k) => [k, status])));
    setDirty(true);
  };
  const markAllPresent = () => markAll("present");

  // iOS: filter rows by mark + bulk "mark all as" in the bottom toolbar (row 4.23); Android keeps
  // the Pro Segment and the "Mark all present" section action.
  const [show, setShow] = useState<AttendanceStatus | "all">("all");
  const statuses = Object.keys(ATTENDANCE) as AttendanceStatus[];
  const filterOptions = [
    { value: "all" as const, label: t("mobile.orders.list.all") },
    ...statuses.map((s) => ({ value: s, label: t(ATTENDANCE[s].labelKey) })),
  ];
  const shownRows =
    show === "all" ? rows : rows.filter((r) => (displayedMarks[r.id] ?? "absent") === show);

  const handleSaveDraft = async () => {
    if (!online && !offlineAllowed) {
      toast.show({ variant: "warning", label: t("mobile.attendance.offlineOff") });
      return;
    }
    if (!online) {
      // Offline path: enqueue each changed mark
      const payload: AttendanceMark[] = sheet.marks.map((m) => ({
        ...m,
        status: marks[m.athleteId] ?? m.status,
        method: "manual",
      }));

      for (const m of payload) {
        if (marks[m.athleteId] !== undefined) {
          await enqueue({
            kind: "attendance.mark",
            eventId: event.id,
            athleteId: m.athleteId,
            status: m.status,
            method: "manual",
            note: m.note ?? null,
          });
        }
      }

      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({ variant: "default", label: t("mobile.sync.savedOffline") });
      setDirty(false);
      return;
    }

    // Online path: use saveAttendance
    submitWith(false);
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
              label:
                next.state === "confirmed"
                  ? t("mobile.attendance.confirmedToast")
                  : t("mobile.attendance.submittedToast"),
              description: `${event.title} · ${team.name}`,
            });
            router.back();
          } else {
            toast.show({ variant: "default", label: t("mobile.attendance.draftSaved") });
          }
        },
        onError: (e) => {
          if (isApiError(e, "aborted")) {
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
            toast.show({
              variant: "warning",
              label: t("mobile.attendance.staleTitle"),
              description: t("mobile.attendance.staleBody"),
            });
            void refetch();
            return;
          }
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          toast.show({
            variant: "danger",
            label: t("mobile.attendance.saveFailed"),
            description: e instanceof Error ? e.message : undefined,
          });
        },
      },
    );
  };

  return (
    <View className="flex-1 bg-background">
      <Stack.Screen options={{ title: t("mobile.attendance.registerTitle", { kind }) }} />
      {filterToolbar({
        title: t("mobile.attendance.filterA11y"),
        options: filterOptions,
        value: show,
        onChange: setShow,
        children: readOnly ? null : (
          <Stack.Toolbar.Menu
            icon="checkmark.circle"
            title={t("mobile.attendance.markAllAs")}
            accessibilityLabel={t("mobile.attendance.markAllAs")}
          >
            {statuses.map((s) => (
              <Stack.Toolbar.MenuAction key={s} onPress={() => markAll(s)}>
                {t(ATTENDANCE[s].labelKey)}
              </Stack.Toolbar.MenuAction>
            ))}
          </Stack.Toolbar.Menu>
        ),
      })}
      <ListScreen
        onRefresh={refetch}
        contentClassName="pt-4"
        data={teamQ.isPending && athletes.size === 0 ? undefined : shownRows}
        pending={<QueryPending query={teamQ} rows={5} />}
        grouped
        keyExtractor={(r) => r.id}
        renderItem={({ id, athlete }, i) => {
          const name = athlete
            ? `${athlete.firstName} ${athlete.lastName}`
            : t("mobile.attendance.athleteFallback");
          const jersey = roster.get(id)?.enrollment.jerseyNumber;
          return (
            <View
              testID={`attendance.row.${id}`}
              className={`flex-row items-center gap-3 px-3 py-2.5 ${i > 0 ? "border-t border-border" : ""}`}
            >
              <Avatar
                role="athlete"
                firstName={athlete?.firstName ?? "?"}
                lastName={athlete?.lastName ?? ""}
                photoUrl={athlete?.photoUrl}
                seed={id}
                sportKey={event.sportKey}
                size="sm"
              />
              <View className="flex-1">
                <Text numberOfLines={1} className="font-body-semibold text-sm text-foreground">
                  {name}
                </Text>
                {jersey != null ? (
                  <Text className="font-body text-xs text-muted">#{jersey}</Text>
                ) : null}
              </View>
              <AttendanceToggle
                athleteName={name}
                value={displayedMarks[id] ?? "absent"}
                onChange={(s) => setOne(id, s)}
                disabled={readOnly || save.isPending}
              />
            </View>
          );
        }}
        header={
          <>
            <OfflineBanner />
            <View className="gap-1 px-1">
              <Text className="font-heading-bold uppercase text-xl text-foreground">
                {event.title}
              </Text>
              <Text className="font-body text-sm text-muted">
                {team.name} · {dayLabel(event.startsAt, now)}{" "}
                {timeRange(event.startsAt, event.endsAt)}
              </Text>
              {/* `attendance.submitted` once the register is in (Maestro J3 / E2). */}
              <View
                testID={`attendance.${sheet.state}`}
                className="mt-2 flex-row flex-wrap gap-1.5"
              >
                <Pill
                  label={t(STATE_LABEL[sheet.state].labelKey)}
                  tone={STATE_LABEL[sheet.state].tone}
                />
                {event.status === "cancelled" ? (
                  <Pill label={t("mobile.labels.state.cancelled")} tone="danger" />
                ) : null}
                {sentBackNote ? (
                  <Pill label={t("mobile.attendance.needsCorrection")} tone="danger" />
                ) : null}
              </View>
            </View>

            {sentBackNote ? (
              <Card className="flex-row items-center gap-3 border-danger/40">
                <Icon as={TriangleAlert} size={18} color="danger" />
                <Text className="flex-1 font-body text-sm text-foreground">
                  {t("mobile.attendance.sentBackNotice", { reason: sentBackNote })}
                </Text>
              </Card>
            ) : null}

            {readOnly ? (
              <Card className="flex-row items-center gap-3">
                <Icon as={Lock} size={18} color="muted" />
                <Text className="flex-1 font-body text-sm text-muted">
                  {event.status === "cancelled"
                    ? t("mobile.attendance.cancelledNotice", { kind: kind.toLowerCase() })
                    : t("mobile.attendance.confirmedNotice")}
                </Text>
              </Card>
            ) : notOpen ? (
              <Card className="flex-row items-center gap-3 border-warning/40">
                <Icon as={TriangleAlert} size={18} color="warning" />
                <Text className="flex-1 font-body text-sm text-foreground">
                  {t("mobile.attendance.notOpen")}
                </Text>
              </Card>
            ) : null}

            <View
              accessible
              accessibilityLabel={t("mobile.attendance.countsA11y", {
                present: counts.present,
                late: counts.late,
                absent: counts.absent,
                excused: counts.excused,
              })}
              className="flex-row gap-2"
            >
              {(Object.keys(ATTENDANCE) as AttendanceStatus[]).map((s) => (
                <View
                  key={s}
                  className="flex-1 items-center rounded-md border border-border bg-surface-secondary py-2.5"
                >
                  <DataNum className="text-xl">{counts[s]}</DataNum>
                  <Text className="font-body text-xs text-muted">{t(ATTENDANCE[s].labelKey)}</Text>
                </View>
              ))}
            </View>

            <FilterSegment options={filterOptions} value={show} onChange={setShow} />

            <Section
              title={t("mobile.attendance.athletes", { count: rows.length })}
              action={readOnly ? undefined : t("mobile.attendance.markAll")}
              onAction={readOnly ? undefined : markAllPresent}
              actionTestID="attendance.markAllPresent"
            >
              {null}
            </Section>
          </>
        }
        footer={
          !readOnly ? (
            <View className="gap-3">
              {!online ? (
                <Text className="font-body text-sm text-muted">
                  {t("mobile.sync.submitOffline")}
                </Text>
              ) : null}
              <Button
                testID="attendance.submit"
                onPress={() => submitWith(true)}
                isDisabled={save.isPending || !online}
                accessibilityLabel={t("mobile.attendance.submitA11y")}
              >
                {save.isPending && save.variables?.submit ? <ButtonSpinner /> : null}
                <Button.Label className="font-body-semibold">
                  {t("mobile.attendance.submit")}
                </Button.Label>
              </Button>
              <Button
                variant="secondary"
                onPress={handleSaveDraft}
                isDisabled={save.isPending || !dirty}
                accessibilityLabel={t("mobile.attendance.saveDraftA11y")}
              >
                <Button.Label className="font-body-semibold">
                  {t("mobile.attendance.saveDraft")}
                </Button.Label>
              </Button>
              {hasQueued ? (
                <Pill
                  label={t("mobile.sync.waiting", { count: queuedMarks.length })}
                  tone="neutral"
                />
              ) : null}
            </View>
          ) : null
        }
      />
    </View>
  );
}

function toRecord(marks: readonly AttendanceMark[]): Record<string, AttendanceStatus> {
  return Object.fromEntries(marks.map((m) => [m.athleteId, m.status]));
}
