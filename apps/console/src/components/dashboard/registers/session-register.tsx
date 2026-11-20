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
import { CircleCheck, CircleXmark, Clock, Comment, Shield } from "@gravity-ui/icons";
import { Button, Input } from "@heroui/react";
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
  short: AcademorixMessageKey;
  icon: ComponentType<{ className?: string }>;
}[] = [
  {
    id: "present",
    label: "console.ops.schedule.attendance.present",
    short: "console.ops.schedule.attendance.presentShort",
    icon: CircleCheck,
  },
  {
    id: "late",
    label: "console.ops.schedule.attendance.late",
    short: "console.ops.schedule.attendance.lateShort",
    icon: Clock,
  },
  {
    id: "absent",
    label: "console.ops.schedule.attendance.absent",
    short: "console.ops.schedule.attendance.absentShort",
    icon: CircleXmark,
  },
  {
    id: "excused",
    label: "console.ops.schedule.attendance.excused",
    short: "console.ops.schedule.attendance.excusedShort",
    icon: Shield,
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
  const [noteOpen, setNoteOpen] = useState<ReadonlySet<string>>(new Set());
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
        const showNote = noteOpen.has(id) || note !== "";
        return (
          <li
            key={id}
            ref={(el) => {
              rows.current[i] = el;
            }}
            className="space-y-2 py-2 focus-visible:outline-2 focus-visible:outline-focus"
            tabIndex={current === i ? 0 : -1}
            onFocus={(e) => e.target === e.currentTarget && setCurrent(i)}
            onKeyDown={(e) => onKeyDown(e, i)}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-2">
                <RoleAvatar
                  avatar={r.athlete.avatar}
                  className="size-8 shrink-0"
                  dateOfBirth={r.athlete.dateOfBirth}
                  decorative
                  joinedOn={r.athlete.joinedOn}
                  name={name}
                  role="athlete"
                  seed={id}
                />
                <span className="min-w-0 truncate font-medium">{name}</span>
              </span>
              <div
                aria-label={t("console.ops.schedule.attendance.for", { name })}
                className="grid w-full grid-cols-4 gap-1 sm:flex sm:w-auto"
                role="group"
              >
                {STATUSES.map((s) => {
                  const on = mark === s.id;
                  const Icon = s.icon;
                  return (
                    <button
                      key={s.id}
                      aria-label={`${t(s.label)}: ${name}`}
                      aria-pressed={on}
                      className={clsx(
                        "flex min-h-12 items-center justify-center gap-1 rounded-control border px-1 type-small font-semibold focus-visible:outline-2 focus-visible:outline-focus sm:min-h-9 sm:min-w-9 sm:px-2",
                        on
                          ? "border-(--mark) bg-surface-secondary"
                          : "border-separator text-muted hover:bg-surface-secondary",
                        !canEdit && "opacity-60",
                      )}
                      disabled={!canEdit}
                      tabIndex={-1}
                      title={t(s.label)}
                      type="button"
                      onClick={() => onMark(id, s.id)}
                    >
                      <Icon aria-hidden className="size-4 shrink-0" />
                      <span className="sm:hidden">{t(s.label)}</span>
                      <span className="max-sm:hidden">{t(s.short)}</span>
                    </button>
                  );
                })}
              </div>
            </div>
            {canEdit && mark && !showNote ? (
              <Button
                aria-label={t("console.registers.session.addNoteFor", { name })}
                className="min-h-11 sm:min-h-9"
                size="sm"
                variant="tertiary"
                onPress={() => setNoteOpen((s) => new Set(s).add(id))}
              >
                <Comment aria-hidden className="size-4" />
                {t("console.registers.session.addNote")}
              </Button>
            ) : null}
            {showNote && mark ? (
              canEdit ? (
                <Input
                  aria-label={t("console.registers.session.noteFor", { name })}
                  autoFocus={noteOpen.has(id) && note === ""}
                  className="w-full"
                  fullWidth
                  maxLength={280}
                  value={note}
                  onChange={(e) => onNote(id, e.target.value)}
                />
              ) : (
                <p className="type-small text-muted">
                  {t("console.registers.session.noteFor", { name })}: {note}
                </p>
              )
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
