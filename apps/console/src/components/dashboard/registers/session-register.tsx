import type { EventSummary } from "@academorix/api";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import {
  useAttendance,
  useLockAttendance,
  useRejectAttendance,
  useSaveAttendance,
  useTeam,
} from "@academorix/api/react";
import { fullName, type AttendanceMark, type AttendanceStatus } from "@academorix/domain";
import { CircleCheck, CircleMinus, CircleXmark, Clock } from "@gravity-ui/icons";
import { Button, Input } from "@heroui/react";
import { Segment } from "@heroui-pro/react/segment";
import { clsx } from "clsx";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type KeyboardEvent,
} from "react";

import { Notice } from "@/components/platform";
import { ShortcutKbd } from "@/components/platform/command-center/shortcut-kbd";
import { EmptyState } from "@/components/platform/empty-state";
import { notify } from "@/components/platform/notify";
import { useSingleKeyShortcuts } from "@/components/platform/preferences";
import { ActivityPanel } from "@/components/platform/records/activity-panel";
import { useHolds } from "@/lib/access";
import { useT } from "@/lib/i18n";

import { KpiStrip, MetricKpi } from "../analytics";
import { SummariseChip, useAssistantContext } from "../assistant";
import { errorText } from "../commerce/kit";
import { OverlaySheet, ResourceDrawer, useOverlayLayer } from "../drawer";
import { formatShortDate, formatTimeRange } from "../format";
import { ViewSegment } from "../layout";
import { ReasonDialog } from "../reason-dialog";
import {
  AttendanceCorrectionDialog,
  type CorrectionTarget,
} from "../schedule/attendance-correction";
import { ErrorNote, RowsSkeleton } from "../ui";
import { RoleAvatar } from "../role-avatar";
import {
  advanceAfterMark,
  focusStep,
  markRest,
  sameMarks,
  statusForKey,
  tallyMarks,
  turnout,
  unmarkedCount,
  type Marks,
} from "./registers-model";

/*
 * The register of one session (R1-49). Behaviour and server calls are the ones the schedule's
 * register drawer always made (save a draft, submit, confirm and lock, send back, correct one mark
 * after submit); this is its presentation. Marking is fast by keyboard (arrows move between
 * athletes, P / L / A / E mark and move on) and by touch (four large buttons, each an icon and a
 * word, never colour alone). Marking and "mark the rest present" are reversible (Undo), nothing
 * leaves the screen until the coach saves or submits. A note rides with each mark. The session's
 * own record (comments and history) is the second view.
 */

const STATUSES: readonly {
  id: AttendanceStatus;
  label: AcademorixMessageKey;
  icon: ComponentType<{ className?: string }>;
  /** The colour of the mark's icon on the selected item (a token; the word and icon carry it too). */
  tone: string;
}[] = [
  {
    id: "present",
    label: "console.ops.schedule.attendance.present",
    icon: CircleCheck,
    tone: "text-success",
  },
  {
    id: "late",
    label: "console.ops.schedule.attendance.late",
    icon: Clock,
    tone: "text-warning-text",
  },
  {
    id: "absent",
    label: "console.ops.schedule.attendance.absent",
    icon: CircleXmark,
    tone: "text-danger",
  },
  {
    id: "excused",
    label: "console.ops.schedule.attendance.excused",
    icon: CircleMinus,
    tone: "text-muted",
  },
];
const KEY_OF: Record<AttendanceStatus, string> = {
  present: "P",
  late: "L",
  absent: "A",
  excused: "E",
};

type SheetView = "register" | "record";

export function SessionRegisterSheet({
  session,
  onClose,
}: {
  session: EventSummary | null;
  onClose: () => void;
}) {
  const t = useT();
  return (
    <OverlaySheet
      ariaLabel={t("console.ops.schedule.attendance.register")}
      isOpen={session !== null}
      size="md"
      onOpenChange={(o) => !o && onClose()}
    >
      {session ? <SessionRegister session={session} /> : null}
    </OverlaySheet>
  );
}

function SessionRegister({ session }: { session: EventSummary }) {
  const t = useT();
  const sheet = useAttendance(session.event.id);
  const team = useTeam(session.team.id);
  const save = useSaveAttendance();
  const reject = useRejectAttendance();
  const lock = useLockAttendance();
  const [view, setView] = useState<SheetView>("register");
  const [sendingBack, setSendingBack] = useState(false);
  const [correcting, setCorrecting] = useState<CorrectionTarget | null>(null);
  // The server checks `attendance.take` with the own-teams condition.
  const canTake = useHolds()("attendance.take");
  const layer = useOverlayLayer();
  const [marks, setMarks] = useState<Marks>({});
  const [notes, setNotes] = useState<Readonly<Record<string, string>>>({});
  /** The marks and notes as last loaded or saved: unsaved edits are a difference from these. */
  const [baseline, setBaseline] = useState<{
    marks: Marks;
    notes: Readonly<Record<string, string>>;
  }>({ marks: {}, notes: {} });
  useAssistantContext({
    kind: "register",
    recordId: session.event.id,
    label: `${session.team.name} · ${formatShortDate(session.event.startsAt)}`,
  });

  // A loaded (or reloaded) sheet replaces the marks (adjusted while rendering, not in an effect).
  // Starts empty, like the marks: a sheet already cached when the drawer opens still loads them.
  const [seenSheet, setSeenSheet] = useState<typeof sheet.data>(undefined);
  if (sheet.data && seenSheet !== sheet.data) {
    setSeenSheet(sheet.data);
    const loaded: Marks = Object.fromEntries(sheet.data.marks.map((m) => [m.athleteId, m.status]));
    const loadedNotes = Object.fromEntries(
      sheet.data.marks.filter((m) => m.note).map((m) => [m.athleteId, m.note as string]),
    );
    setMarks(loaded);
    setNotes(loadedNotes);
    setBaseline({ marks: loaded, notes: loadedNotes });
  }

  const noteKeys = (n: Readonly<Record<string, string>>) =>
    Object.fromEntries(Object.entries(n).map(([k, v]) => [k, v.trim()]));
  const isDirty =
    !sameMarks(marks, baseline.marks) ||
    JSON.stringify(noteKeys(notes)) !== JSON.stringify(noteKeys(baseline.notes));
  const { setDirty } = layer;
  useEffect(() => setDirty(isDirty), [isDirty, setDirty]);
  useEffect(() => () => setDirty(false), [setDirty]);

  const roster = useMemo(() => team.data?.roster ?? [], [team.data]);
  const ids = useMemo(() => roster.map((r) => r.athlete.id as string), [roster]);
  const tally = tallyMarks(ids, marks);
  const done = tally.marked;
  const submitted = sheet.data?.state === "submitted" || sheet.data?.state === "confirmed";
  const canEdit = canTake && !submitted;
  const canSendBack = sheet.data?.state === "submitted" && sheet.data.canConfirm === true;
  const canLock = canSendBack;
  const canCorrect = submitted && sheet.data?.canCorrect === true;
  const sentBackNote = sheet.data?.state === "draft" ? (sheet.data.rejectReason ?? null) : null;

  const write = (submit: boolean) => {
    if (!sheet.data) return;
    const out: AttendanceMark[] = roster
      .filter((r) => marks[r.athlete.id])
      .map((r) => ({
        athleteId: r.athlete.id,
        status: marks[r.athlete.id]!,
        method: "manual",
        note: notes[r.athlete.id]?.trim() || null,
      }));
    const sent = { marks: { ...marks }, notes: { ...notes } };
    save.mutate(
      {
        idempotencyKey: crypto.randomUUID(),
        eventId: session.event.id,
        marks: out,
        version: sheet.data.version,
        submit,
      },
      {
        onSuccess: () => {
          notify.success(
            submit
              ? t("console.ops.schedule.attendance.submitted")
              : t("console.ops.schedule.attendance.draftSaved"),
          );
          setBaseline(sent);
          if (submit) layer.forceClose();
        },
        onError: (e) => notify.danger(errorText(e)),
      },
    );
  };

  const restPresent = () => {
    const before = marks;
    const count = unmarkedCount(ids, marks);
    setMarks(markRest(ids, marks, "present"));
    notify.success(t("console.registers.session.restMarked", { count }), {
      action: {
        label: t("console.registers.session.undoRest"),
        onPress: () => setMarks(before),
      },
    });
  };

  const error = sheet.error ?? team.error;
  return (
    <ResourceDrawer
      meta={<SummariseChip prompt={t("console.ops.schedule.attendance.summarise")} />}
      primary={
        canTake
          ? {
              label: t("console.ops.schedule.attendance.submit"),
              onPress: () => write(true),
              isPending: save.isPending,
              isDisabled: submitted || !roster.length || done < roster.length,
            }
          : undefined
      }
      secondary={[
        ...(canTake
          ? [
              {
                label: t("console.ops.schedule.attendance.saveDraft"),
                onPress: () => write(false),
                isDisabled: submitted || save.isPending,
              },
            ]
          : []),
        ...(canLock
          ? [
              {
                label: t("console.ops.schedule.attendance.lock"),
                isDisabled: lock.isPending,
                onPress: () =>
                  lock.mutate(
                    { idempotencyKey: crypto.randomUUID(), eventId: session.event.id },
                    {
                      onSuccess: () => notify.success(t("console.ops.schedule.attendance.locked2")),
                      onError: (e) => notify.danger(errorText(e)),
                    },
                  ),
              },
            ]
          : []),
        ...(canSendBack
          ? [
              {
                label: t("console.ops.schedule.attendance.sendBack"),
                variant: "danger-soft" as const,
                onPress: () => setSendingBack(true),
              },
            ]
          : []),
      ]}
      subtitle={`${formatShortDate(session.event.startsAt)} · ${formatTimeRange(session.event.startsAt, session.event.endsAt)} · ${t("console.ops.schedule.attendance.marked", { done, total: roster.length })}`}
      title={t("console.ops.schedule.attendance.title", { team: session.team.name })}
      toolbar={
        <ViewSegment
          ariaLabel={t("console.registers.session.views")}
          options={[
            { id: "register", label: t("console.registers.session.viewRegister") },
            { id: "record", label: t("console.registers.session.viewRecord") },
          ]}
          value={view}
          onChange={setView}
        />
      }
    >
      {view === "record" ? (
        <ActivityPanel history="attendance_register" id={session.event.id} type="session" />
      ) : error ? (
        <ErrorNote
          error={error}
          onRetry={() => {
            void sheet.refetch();
            void team.refetch();
          }}
        />
      ) : !sheet.data || !team.data ? (
        <RowsSkeleton label={t("console.ops.schedule.attendance.loading")} rows={6} />
      ) : (
        <div className="space-y-3">
          {sentBackNote ? (
            <Notice kind="danger" role="status">
              {t("console.ops.schedule.attendance.needsCorrection", { reason: sentBackNote })}
            </Notice>
          ) : null}
          {submitted ? (
            <Notice kind="info">
              {canCorrect
                ? t("console.ops.schedule.attendance.lockedCorrectable")
                : t("console.ops.schedule.attendance.locked")}
            </Notice>
          ) : null}
          {roster.length > 0 ? (
            <KpiStrip label={t("console.registers.session.figures")}>
              <MetricKpi
                label={t("console.ops.schedule.attendance.present")}
                tone="success"
                value={tally.present}
              />
              <MetricKpi label={t("console.ops.schedule.attendance.late")} value={tally.late} />
              <MetricKpi label={t("console.ops.schedule.attendance.absent")} value={tally.absent} />
              <MetricKpi
                label={t("console.registers.session.notMarked")}
                tone={tally.unmarked && submitted ? "warning" : undefined}
                value={tally.unmarked}
              />
              <MetricKpi
                kind="percent"
                label={t("console.registers.session.turnout")}
                value={turnout(tally)}
              />
            </KpiStrip>
          ) : null}
          {canEdit && roster.length > 0 ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              {tally.unmarked > 0 ? (
                <Button
                  className="min-h-11 sm:min-h-9"
                  size="sm"
                  variant="secondary"
                  onPress={restPresent}
                >
                  {t("console.ops.schedule.attendance.markRest")}
                </Button>
              ) : null}
              <KeyHints />
            </div>
          ) : null}
          {roster.length === 0 ? (
            <EmptyState
              className="py-6"
              pictogram="athlete"
              title={t("console.ops.schedule.attendance.emptyRoster")}
              why={t("console.ops.schedule.attendance.emptyRosterWhy")}
            />
          ) : (
            <RosterList
              canCorrect={canCorrect}
              canEdit={canEdit}
              marks={marks}
              notes={notes}
              roster={roster}
              onCorrect={setCorrecting}
              onMark={(id, status) => setMarks((m) => ({ ...m, [id]: status }))}
              onNote={(id, text) => setNotes((n) => ({ ...n, [id]: text }))}
            />
          )}
        </div>
      )}
      <AttendanceCorrectionDialog
        eventId={session.event.id}
        target={correcting}
        onClose={() => setCorrecting(null)}
      />
      <ReasonDialog
        body={t("console.ops.schedule.attendance.sendBackBody")}
        confirmLabel={t("console.ops.schedule.attendance.sendBack")}
        isOpen={sendingBack}
        reasonLabel={t("console.ops.schedule.attendance.sendBackReason")}
        title={t("console.ops.schedule.attendance.sendBackTitle")}
        onConfirm={async (reason) => {
          await reject.mutateAsync({
            idempotencyKey: crypto.randomUUID(),
            eventId: session.event.id,
            reason,
          });
          notify.success(t("console.ops.schedule.attendance.sentBack"));
        }}
        onOpenChange={setSendingBack}
      />
    </ResourceDrawer>
  );
}

/** The keys that work on an athlete's row; drawn only while single-key shortcuts are on. */
function KeyHints() {
  const t = useT();
  const on = useSingleKeyShortcuts();
  if (!on) return null;
  return (
    <p className="type-small flex flex-wrap items-center gap-x-3 gap-y-1 text-muted max-sm:hidden">
      <span>{t("console.registers.session.keysIntro")}</span>
      {STATUSES.map((s) => (
        <span key={s.id} className="inline-flex items-center gap-1">
          <ShortcutKbd shortcut={{ key: KEY_OF[s.id] }} />
          {t(s.label)}
        </span>
      ))}
    </p>
  );
}

type Roster = NonNullable<ReturnType<typeof useTeam>["data"]>["roster"];

function RosterList({
  roster,
  marks,
  notes,
  canEdit,
  canCorrect,
  onMark,
  onNote,
  onCorrect,
}: {
  roster: Roster;
  marks: Marks;
  notes: Readonly<Record<string, string>>;
  canEdit: boolean;
  canCorrect: boolean;
  onMark: (id: string, status: AttendanceStatus) => void;
  onNote: (id: string, text: string) => void;
  onCorrect: (target: CorrectionTarget) => void;
}) {
  const t = useT();
  const singleKeys = useSingleKeyShortcuts();
  const rows = useRef<(HTMLLIElement | null)[]>([]);
  const [current, setCurrent] = useState(0);
  const ids = roster.map((r) => r.athlete.id as string);

  const focusRow = (i: number) => {
    setCurrent(i);
    rows.current[i]?.focus();
  };

  // On the row itself (not inside its note field): arrows move, P / L / A / E mark and move on.
  const onKeyDown = (e: KeyboardEvent<HTMLLIElement>, index: number) => {
    if (e.target !== e.currentTarget || e.altKey || e.ctrlKey || e.metaKey) return;
    const to = focusStep(index, e.key, ids.length);
    if (to !== null) {
      e.preventDefault();
      focusRow(to);
      return;
    }
    const status = canEdit && singleKeys ? statusForKey(e.key) : null;
    if (status) {
      e.preventDefault();
      e.stopPropagation();
      onMark(ids[index]!, status);
      focusRow(advanceAfterMark(ids, { ...marks, [ids[index]!]: status }, index));
    }
  };

  return (
    <ul
      aria-label={t("console.ops.schedule.attendance.athletes")}
      className="divide-y divide-separator"
    >
      {roster.map((r, i) => {
        const id = r.athlete.id as string;
        const name = fullName(r.athlete);
        const mark = marks[id];
        const note = notes[id] ?? "";
        return (
          <li
            key={id}
            ref={(el) => {
              rows.current[i] = el;
            }}
            className="flex flex-wrap items-center gap-x-3 gap-y-2 px-1 py-3 focus-visible:outline-2 focus-visible:outline-focus sm:px-4"
            tabIndex={current === i ? 0 : -1}
            onFocus={(e) => e.target === e.currentTarget && setCurrent(i)}
            onKeyDown={(e) => onKeyDown(e, i)}
          >
            <span className="flex w-full min-w-0 items-center gap-3 sm:w-48 sm:shrink-0">
              <RoleAvatar
                avatar={r.athlete.avatar}
                className="size-10 shrink-0"
                dateOfBirth={r.athlete.dateOfBirth}
                decorative
                joinedOn={r.athlete.joinedOn}
                name={name}
                role="athlete"
                seed={id}
              />
              <span className="flex min-w-0 flex-col">
                <span className="truncate font-semibold">{name}</span>
                {r.enrollment.jerseyNumber !== null ? (
                  <span className="type-small truncate text-muted">
                    {t("console.video.shirt", { number: r.enrollment.jerseyNumber })}
                  </span>
                ) : null}
              </span>
            </span>
            <Segment
              aria-label={t("console.ops.schedule.attendance.for", { name })}
              className="max-sm:w-full [--segment-foreground:var(--foreground)] [--segment:var(--accent-soft)] border border-separator [&_.segment__indicator]:shadow-[inset_0_0_0_1px_var(--mark)]"
              selectedKey={mark ?? ""}
              onSelectionChange={(k) => onMark(id, String(k) as AttendanceStatus)}
            >
              {STATUSES.map((s) => {
                const on = mark === s.id;
                const Icon = s.icon;
                return (
                  <Segment.Item
                    key={s.id}
                    aria-label={`${t(s.label)}: ${name}`}
                    className={clsx(
                      "h-9 px-3 type-small max-sm:h-11 max-sm:min-w-0 max-sm:flex-1 max-sm:px-1",
                      on && "font-semibold",
                    )}
                    id={s.id}
                    isDisabled={!canEdit}
                  >
                    {on ? <Icon aria-hidden className={clsx("size-3.5 shrink-0", s.tone)} /> : null}
                    {t(s.label)}
                  </Segment.Item>
                );
              })}
            </Segment>
            {canEdit ? (
              <Input
                aria-label={t("console.registers.session.noteFor", { name })}
                className="min-w-0 grow sm:basis-48"
                disabled={!mark}
                maxLength={280}
                placeholder={t("console.registers.session.addNote")}
                value={note}
                onChange={(e) => onNote(id, e.target.value)}
              />
            ) : note !== "" ? (
              <p className="type-small min-w-0 grow text-muted sm:basis-48">
                {t("console.registers.session.noteFor", { name })}: {note}
              </p>
            ) : null}
            {canCorrect && mark ? (
              <Button
                aria-label={t("console.ops.schedule.attendance.correct.open", { name })}
                className="min-h-11 sm:min-h-9"
                size="sm"
                variant="tertiary"
                onPress={() => onCorrect({ athleteId: r.athlete.id, name, status: mark })}
              >
                {t("console.ops.schedule.attendance.correct.action")}
              </Button>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
