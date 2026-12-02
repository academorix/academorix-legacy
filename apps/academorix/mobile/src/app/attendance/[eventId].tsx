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
import * as Haptics from "@/src/functions/haptics.function";
import { toastFailure } from "@/src/components/commerce/feedback";
import { router, Stack, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { Lock, TriangleAlert } from "lucide-react-native";
import { useMemo, useState } from "react";
import { Text, View } from "react-native";

import { useToast } from "@/src/functions/toast.function";
import { FilterSegment, filterToolbar } from "@/src/components/bottom-toolbar/bottom-toolbar";
import { ATTENDANCE_ICON, RegisterTile } from "@/src/components/coach/register-tile";
import { attendanceOpen, useNow } from "@/src/components/coach/use-now";
import { ATTENDANCE } from "@/src/components/status/status";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { Empty } from "@/src/components/ui/empty";
import { Icon } from "@/src/components/ui/icon";
import { Notice } from "@/src/components/ui/notice";
import { OfflineBanner } from "@/src/components/ui/offline-banner";
import { Pill } from "@/src/components/ui/pill";
import { ListScreen, QueryPending, QueryState } from "@/src/components/ui/screen";
import { Card, Section } from "@/src/components/ui/section";
import { CountUp } from "@/src/components/ui/count-up";
import { Rise } from "@/src/components/ui/rise";
import { SuccessTick } from "@/src/components/ui/success-tick";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { Title } from "@/src/components/ui/typography";
import { dayLabel, timeRange } from "@/src/functions/format.function";
import { localizedSport } from "@/src/functions/domain-labels.function";
import { useI18n } from "@/src/components/i18n/i18n";
import type { AcademorixMessageKey } from "@/src/types/message.type";
import { draftMarks } from "@/src/components/coach/register-status";
import { useQueue, useQueuedMarks } from "@/src/components/queue-runtime/queue-runtime";
import { useIsOnline } from "@/src/functions/connectivity.function";

type Athletes = Map<string, { firstName: string; lastName: string; photoUrl: string | null }>;

/** The state the sheet reached on submit; the register shows its "sent" view for it. */
type SentState = Extract<AttendanceSheet["state"], "submitted" | "confirmed">;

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
  // Kept here, not in `Register`: a newer sheet version remounts the register, and the sent view stays.
  const [sent, setSent] = useState<SentState | null>(null);
  const { t } = useI18n();
  return (
    <QueryState query={eventQ} title={t("mobile.queryState.title.session")}>
      {(detail) => (
        <QueryState query={sheetQ} title={t("mobile.queryState.title.register")}>
          {(sheet) => (
            // Keyed by version: a newer sheet (after a save or an `aborted` reload) resets local edits.
            <Register
              key={sheet.version}
              detail={detail}
              sheet={sheet}
              sent={sent}
              onSent={setSent}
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
  sent,
  onSent,
  refetch,
}: {
  detail: EventDetail;
  sheet: AttendanceSheet;
  sent: SentState | null;
  onSent: (state: SentState) => void;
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

  // The coach's own edits only; the saved sheet (plus marks still waiting in the offline queue) is the
  // base. What the tiles, the counts and the submitted register show is one merge of the three, so the
  // screen and what is sent can never disagree.
  const [edits, setEdits] = useState<Record<string, AttendanceStatus>>({});
  const [dirty, setDirty] = useState(false);

  const queuedStatuses = useMemo(() => {
    const queued: Record<string, AttendanceStatus> = {};
    for (const entry of queuedMarks) {
      if (entry.payload.kind === "attendance.mark") {
        queued[entry.payload.athleteId] = entry.payload.status;
      }
    }
    return queued;
  }, [queuedMarks]);
  const marks = useMemo(
    () => draftMarks(toRecord(sheet.marks), queuedStatuses, edits),
    [sheet.marks, queuedStatuses, edits],
  );
  const displayedMarks = marks;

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
    setEdits((prev) => ({ ...prev, [athleteId]: s }));
    setDirty(true);
  };
  const markAll = (status: AttendanceStatus) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setEdits(Object.fromEntries(sheet.marks.map((m) => [m.athleteId, status])));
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
            // The "register sent" view (done button goes back); it replaces the old straight pop.
            if (next.state === "submitted" || next.state === "confirmed") onSent(next.state);
            else router.back();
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
          toastFailure(toast, t("mobile.attendance.saveFailed"), e);
        },
      },
    );
  };

  const countTiles = (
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
          className="flex-1 items-center gap-0.5 rounded-lg border border-border bg-surface-secondary py-2.5"
        >
          <Icon as={ATTENDANCE_ICON[s]} size={14} color="muted" />
          <CountUp value={counts[s]} className="text-xl leading-6" />
          <Text numberOfLines={1} className="font-body text-xs text-muted">
            {t(ATTENDANCE[s].labelKey)}
          </Text>
        </View>
      ))}
    </View>
  );

  // Frame "register sent": the tick draws once, the counts say what went in, one accent action.
  // Only while the sheet is still submitted or confirmed: if it came back as a draft (sent back by the
  // head coach) the coach must see the register and the reason, not a stale 'sent' view.
  if (sent && (sheet.state === "submitted" || sheet.state === "confirmed"))
    return (
      <View testID={`attendance.${sent}`} className="flex-1 bg-background">
        <Stack.Screen options={{ title: t("mobile.attendance.registerTitle", { kind }) }} />
        <ToneGlow programme={event.sportKey} testID="attendance.sent.glow" />
        <View className="flex-1 justify-center gap-6 px-4 pb-16">
          <View className="items-center gap-4">
            <SuccessTick
              size={72}
              label={
                sent === "confirmed"
                  ? t("mobile.coach.register.confirmedTitle")
                  : t("mobile.coach.register.sentTitle")
              }
              testID="attendance.sent.tick"
            />
            <Rise index={1} className="items-center gap-1">
              <Title className="text-center">
                {sent === "confirmed"
                  ? t("mobile.coach.register.confirmedTitle")
                  : t("mobile.coach.register.sentTitle")}
              </Title>
              <Text className="text-center font-body text-sm text-muted">
                {event.title} · {team.name}
              </Text>
            </Rise>
          </View>
          <Rise index={2}>{countTiles}</Rise>
          <Rise index={3}>
            <Button
              testID="attendance.done"
              onPress={() => router.back()}
              accessibilityLabel={t("mobile.coach.register.doneA11y")}
            >
              <Button.Label className="font-body-semibold">
                {t("mobile.coach.register.done")}
              </Button.Label>
            </Button>
          </Rise>
        </View>
      </View>
    );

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
        pending={<QueryPending query={teamQ} rows={5} title={t("mobile.queryState.title.team")} />}
        keyExtractor={(r) => r.id}
        empty={
          show !== "all" && rows.length > 0 ? (
            <Empty
              compact
              pictogram="athlete"
              testID="attendance.empty.filtered"
              actionTestID="attendance.empty.showAll"
              title={t("mobile.desk.state.registerFilteredTitle")}
              description={t("mobile.desk.state.registerFilteredDescription")}
              actionLabel={t("mobile.desk.state.showAll")}
              onAction={() => setShow("all")}
            />
          ) : (
            <Empty
              compact
              pictogram="athlete"
              testID="attendance.empty"
              title={t("mobile.desk.state.registerEmptyTitle")}
              description={t("mobile.desk.state.registerEmptyDescription")}
            />
          )
        }
        renderItem={({ id, athlete }) => {
          const name = athlete
            ? `${athlete.firstName} ${athlete.lastName}`
            : t("mobile.attendance.athleteFallback");
          return (
            <RegisterTile
              id={id}
              name={name}
              jersey={roster.get(id)?.enrollment.jerseyNumber}
              sportKey={event.sportKey}
              athlete={athlete}
              value={displayedMarks[id] ?? "absent"}
              {...(readOnly
                ? {}
                : { onChange: (s) => (save.isPending ? undefined : setOne(id, s)) })}
            />
          );
        }}
        header={
          <>
            <ToneGlow programme={event.sportKey} testID="attendance.glow" />
            <OfflineBanner />
            {teamQ.isError && !teamQ.data ? (
              <Notice
                tone="warning"
                testID="attendance.namesError"
                title={t("mobile.desk.state.namesTitle")}
                action={
                  <Button
                    size="sm"
                    variant="secondary"
                    className="min-h-11 self-start"
                    testID="attendance.namesError.retry"
                    accessibilityLabel={t("mobile.queryState.retry")}
                    onPress={() => void teamQ.refetch()}
                  >
                    <Button.Label className="font-body-semibold">
                      {t("mobile.queryState.retry")}
                    </Button.Label>
                  </Button>
                }
              >
                {t("mobile.desk.state.namesBody")}
              </Notice>
            ) : null}
            <Rise index={0} className="gap-1 px-1">
              <Title numberOfLines={2} className="text-xl leading-6">
                {event.title}
              </Title>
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
            </Rise>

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

            <Rise index={1}>{countTiles}</Rise>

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
                testID="attendance.saveDraft"
                variant="secondary"
                onPress={handleSaveDraft}
                isDisabled={save.isPending || !dirty}
                accessibilityLabel={t("mobile.attendance.saveDraftA11y")}
              >
                {save.isPending && !save.variables?.submit ? <ButtonSpinner /> : null}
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
