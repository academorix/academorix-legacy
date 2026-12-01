import { zoneDay, type EventSummary } from "@academorix/api";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import {
  useAttendance,
  useLockAttendance,
  useRejectAttendance,
  useSaveAttendance,
  useTeam,
} from "@academorix/api/react";
import { fullName, type AttendanceMark } from "@academorix/domain";
import {
  ChevronRight,
  CircleCheck,
  CircleMinus,
  CircleXmark,
  Clock,
  ShieldCheck,
} from "@gravity-ui/icons";
import { Button, Card, Input, Tag, TagGroup } from "@heroui/react";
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
import { useHolds } from "@/functions/access.function";
import { useT } from "@/components/i18n/i18n";
import { useAcademyDefaults } from "@/hooks/use-academy-defaults";
import { useNow } from "@/hooks/use-now";

import { SummariseChip, useAssistantContext } from "../assistant";
import { SessionMedicalCardSheet, type MedicalCardTarget } from "../care/session-medical-card";
import { errorText } from "../commerce/kit";
import { OverlaySheet, ResourceDrawer, useOverlayLayer } from "../drawer";
import { formatShortDate, formatTime } from "../format";
import { ViewSegment } from "../layout";
import { SportTag } from "../programme";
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
  foldPresent,
  idsInFilter,
  MARK_STATUSES,
  markRest,
  sameMarks,
  statusForKey,
  tallyMarks,
  unmarkedCount,
  type MarkStatus,
  type Marks,
  type RowFilter,
} from "./registers-model";

/*
 * The register of one session (R1-49), drawn as the AttendanceRegister board's register: a head
 * (team, sport, when, where, who coaches, "Saved 16:43"), what is not accounted for yet, count chips
 * that are also the filter (Everyone, Not marked, Present, Late, Absent, Excused) with "Mark the rest
 * present", compact rows (mark, note, medical card), the present ones folded into one line, the
 * keys in the foot and "14 of 15 marked" beside Submit. Behaviour and server calls are the ones the
 * schedule's register drawer always made (save a draft, submit, confirm and lock, send back, correct
 * one mark after submit). It renders in a drawer (the owner's list) and in the page's register pane
 * (a coach's two-pane page, ACA-2646). Marking is fast by keyboard (arrows move between athletes,
 * P / L / A / E mark and move on) and by touch; marking and "mark the rest present" are reversible
 * (Undo), and nothing leaves the screen until the coach saves or submits.
 */

const STATUSES: readonly {
  id: MarkStatus;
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
const KEY_OF: Record<MarkStatus, string> = {
  present: "P",
  late: "L",
  absent: "A",
  excused: "E",
};

type SheetView = "register" | "record";
type Notes = Readonly<Record<string, string>>;

export function SessionRegisterSheet({
  session,
  coachNames,
  initialView = "register",
  onClose,
}: {
  session: EventSummary | null;
  coachNames?: readonly string[];
  initialView?: SheetView;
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
      {session ? (
        <SessionRegister coachNames={coachNames} initialView={initialView} session={session} />
      ) : null}
    </OverlaySheet>
  );
}

const noteKeys = (n: Notes) => Object.fromEntries(Object.entries(n).map(([k, v]) => [k, v.trim()]));

/** One session's register: the marks, the server's answers and the writes, for a drawer or a pane. */
function useRegister(session: EventSummary) {
  const t = useT();
  const sheet = useAttendance(session.event.id);
  const team = useTeam(session.team.id);
  const save = useSaveAttendance();
  const reject = useRejectAttendance();
  const lock = useLockAttendance();
  const holds = useHolds();
  // The server checks `attendance.take` with the own-teams condition.
  const canTake = holds("attendance.take");
  // The coach on duty may open a child's medical card; the server decides (assigned, in the window).
  const canOpenCard = holds("medical.card.read");
  const [marks, setMarks] = useState<Marks>({});
  const [notes, setNotes] = useState<Notes>({});
  /** The marks and notes as last loaded or saved: unsaved edits are a difference from these. */
  const [baseline, setBaseline] = useState<{ marks: Marks; notes: Notes }>({
    marks: {},
    notes: {},
  });
  /** When this screen last saved the register (the server's sheet carries no saved time). */
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [sendingBack, setSendingBack] = useState(false);
  const [correcting, setCorrecting] = useState<CorrectionTarget | null>(null);
  const [card, setCard] = useState<MedicalCardTarget | null>(null);
  useAssistantContext({
    kind: "register",
    recordId: session.event.id,
    label: `${session.team.name} · ${formatShortDate(session.event.startsAt)}`,
  });

  // A loaded (or reloaded) sheet replaces the marks (adjusted while rendering, not in an effect).
  // Starts empty, like the marks: a sheet already cached when the register opens still loads them.
  const [seenSheet, setSeenSheet] = useState<typeof sheet.data>(undefined);
  if (sheet.data && seenSheet !== sheet.data) {
    setSeenSheet(sheet.data);
    const loaded: Marks = Object.fromEntries(sheet.data.marks.map((m) => [m.athleteId, m.status]));
    const loadedNotes: Notes = Object.fromEntries(
      sheet.data.marks.flatMap((m) => (m.note ? [[m.athleteId, m.note]] : [])),
    );
    setMarks(loaded);
    setNotes(loadedNotes);
    setBaseline({ marks: loaded, notes: loadedNotes });
  }

  const isDirty =
    !sameMarks(marks, baseline.marks) ||
    JSON.stringify(noteKeys(notes)) !== JSON.stringify(noteKeys(baseline.notes));
  const roster = useMemo(() => team.data?.roster ?? [], [team.data]);
  const ids = useMemo(() => roster.map((r) => r.athlete.id as string), [roster]);
  const tally = tallyMarks(ids, marks);
  const submitted = sheet.data?.state === "submitted" || sheet.data?.state === "confirmed";
  const canSendBack = sheet.data?.state === "submitted" && sheet.data.canConfirm === true;

  const write = (submit: boolean, after?: (submitted: boolean) => void) => {
    if (!sheet.data) return;
    const out: AttendanceMark[] = roster.flatMap((r) => {
      const status = marks[r.athlete.id];
      return status
        ? [
            {
              athleteId: r.athlete.id,
              status,
              method: "manual" as const,
              note: notes[r.athlete.id]?.trim() || null,
            },
          ]
        : [];
    });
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
          setSavedAt(new Date().toISOString());
          after?.(submit);
        },
        onError: (e) => notify.danger(errorText(e)),
      },
    );
  };

  const confirmLock = () =>
    lock.mutate(
      { idempotencyKey: crypto.randomUUID(), eventId: session.event.id },
      {
        onSuccess: () => notify.success(t("console.ops.schedule.attendance.locked2")),
        onError: (e) => notify.danger(errorText(e)),
      },
    );

  const restPresent = () => {
    const before = marks;
    const count = unmarkedCount(ids, marks);
    setMarks(markRest(ids, marks, "present"));
    notify.success(t("console.registers.session.restMarked", { count }), {
      undo: {
        label: t("console.registers.session.undoA11y"),
        onUndo: () => setMarks(before),
      },
    });
  };

  return {
    session,
    sheet,
    team,
    roster,
    ids,
    marks,
    setMarks,
    notes,
    setNotes,
    tally,
    isDirty,
    savedAt,
    canTake,
    canOpenCard,
    submitted,
    canEdit: canTake && !submitted,
    canSendBack,
    canLock: canSendBack,
    canCorrect: submitted && sheet.data?.canCorrect === true,
    sentBackNote: sheet.data?.state === "draft" ? (sheet.data.rejectReason ?? null) : null,
    canSubmit: !submitted && roster.length > 0 && tally.marked === roster.length,
    error: sheet.error ?? team.error,
    ready: Boolean(sheet.data && team.data),
    retry: () => {
      void sheet.refetch();
      void team.refetch();
    },
    write,
    confirmLock,
    restPresent,
    save,
    lock,
    reject,
    sendingBack,
    setSendingBack,
    correcting,
    setCorrecting,
    card,
    setCard,
  };
}

type Register = ReturnType<typeof useRegister>;

/** "Today 16:30 to 18:00 · Downtown Sports Park · Omar Haddad": when, where and who, in one line. */
function useRegisterLine(session: EventSummary, coachNames: readonly string[] | undefined) {
  const t = useT();
  const now = useNow();
  const { timezone: zone } = useAcademyDefaults();
  const start = session.event.startsAt;
  const day =
    zoneDay(Date.parse(start), zone) === zoneDay(now, zone)
      ? t("console.analytics.overview.today")
      : formatShortDate(start);
  const when = t("console.registers.session.when", {
    day,
    from: formatTime(start),
    to: formatTime(session.event.endsAt),
  });
  return [when, session.branchName, ...(coachNames?.length ? [coachNames.join(", ")] : [])]
    .filter(Boolean)
    .join(" · ");
}

/** "Saved 16:43" after a save here; "Not saved yet" while marks differ from the last save. */
function SavedState({ reg }: { reg: Register }) {
  const t = useT();
  if (reg.isDirty)
    return (
      <span className="type-small inline-flex items-center gap-1.5 text-muted" role="status">
        <Clock aria-hidden className="size-3.5" />
        {t("console.registers.session.unsaved")}
      </span>
    );
  if (!reg.savedAt) return null;
  return (
    <span className="type-small inline-flex items-center gap-1.5 text-muted" role="status">
      <CircleCheck aria-hidden className="size-3.5 text-success" />
      {t("console.registers.session.saved", { time: formatTime(reg.savedAt) })}
    </span>
  );
}

/** Save draft, Confirm and lock, Send back: what this caller may do besides Submit. */
function useSecondary(reg: Register) {
  const t = useT();
  return [
    ...(reg.canTake
      ? [
          {
            id: "draft",
            label: t("console.ops.schedule.attendance.saveDraft"),
            onPress: () => reg.write(false),
            isDisabled: reg.submitted || reg.save.isPending,
            variant: "secondary" as const,
          },
        ]
      : []),
    ...(reg.canLock
      ? [
          {
            id: "lock",
            label: t("console.ops.schedule.attendance.lock"),
            isDisabled: reg.lock.isPending,
            onPress: reg.confirmLock,
            variant: "secondary" as const,
          },
        ]
      : []),
    ...(reg.canSendBack
      ? [
          {
            id: "sendBack",
            label: t("console.ops.schedule.attendance.sendBack"),
            isDisabled: false,
            onPress: () => reg.setSendingBack(true),
            variant: "danger-soft" as const,
          },
        ]
      : []),
  ];
}

/** "14 of 15 marked", beside Submit. */
function Progress({ reg }: { reg: Register }) {
  const t = useT();
  if (!reg.ready || reg.roster.length === 0) return null;
  return (
    <span className="type-small whitespace-nowrap text-muted tabular-nums">
      {t("console.registers.session.progress", {
        done: reg.tally.marked,
        total: reg.roster.length,
      })}
    </span>
  );
}

function SessionRegister({
  session,
  coachNames,
  initialView,
}: {
  session: EventSummary;
  coachNames?: readonly string[];
  initialView: SheetView;
}) {
  const t = useT();
  const reg = useRegister(session);
  const line = useRegisterLine(session, coachNames);
  const secondary = useSecondary(reg);
  const layer = useOverlayLayer();
  const [view, setView] = useState<SheetView>(initialView);
  const { setDirty, forceClose } = layer;
  useEffect(() => setDirty(reg.isDirty), [reg.isDirty, setDirty]);
  useEffect(() => () => setDirty(false), [setDirty]);

  return (
    <ResourceDrawer
      footerEnd={<Progress reg={reg} />}
      footerStart={reg.canEdit ? <KeyHints /> : undefined}
      meta={
        <>
          <SportTag sportKey={session.team.sportKey} />
          <SummariseChip prompt={t("console.ops.schedule.attendance.summarise")} />
          <SavedState reg={reg} />
        </>
      }
      primary={
        reg.canTake
          ? {
              label: t("console.ops.schedule.attendance.submit"),
              onPress: () => reg.write(true, () => forceClose()),
              isPending: reg.save.isPending,
              isDisabled: !reg.canSubmit,
            }
          : undefined
      }
      secondary={secondary.map(({ label, onPress, isDisabled, variant }) => ({
        label,
        onPress,
        isDisabled,
        variant,
      }))}
      subtitle={line}
      title={t("console.registers.session.title", { team: session.team.name })}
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
      ) : (
        <RegisterBody reg={reg} />
      )}
      <RegisterDialogs reg={reg} />
    </ResourceDrawer>
  );
}

/**
 * The register in place (a coach's two-pane page, the AttendanceRegister board): the same register
 * as the drawer in a card beside the list, with Submit in its foot. `onDirtyChange` lets the page
 * ask before another register replaces unsaved marks; `onSaved` refreshes the list.
 */
export function RegisterPane({
  session,
  coachNames,
  onDirtyChange,
  onSaved,
  onOpenRecord,
}: {
  session: EventSummary;
  coachNames?: readonly string[];
  onDirtyChange: (dirty: boolean) => void;
  onSaved: () => void;
  onOpenRecord: () => void;
}) {
  const t = useT();
  const reg = useRegister(session);
  const line = useRegisterLine(session, coachNames);
  const secondary = useSecondary(reg);
  useEffect(() => onDirtyChange(reg.isDirty), [reg.isDirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);
  const title = t("console.registers.session.title", { team: session.team.name });
  return (
    <Card
      aria-label={title}
      className="min-w-0 gap-0 p-0"
      data-testid="register-pane"
      role="region"
    >
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-separator p-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="type-h3 truncate">{title}</h2>
            <SportTag sportKey={session.team.sportKey} />
          </div>
          <p className="type-small mt-1 text-muted">{line}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SavedState reg={reg} />
          <SummariseChip prompt={t("console.ops.schedule.attendance.summarise")} />
          <Button size="sm" variant="ghost" onPress={onOpenRecord}>
            {t("console.registers.session.viewRecord")}
          </Button>
        </div>
      </header>
      <div className="p-4">
        <RegisterBody reg={reg} />
      </div>
      {reg.canTake && reg.ready ? (
        <footer className="flex flex-wrap items-center gap-2 border-t border-separator p-4">
          <div className="me-auto">{reg.canEdit ? <KeyHints /> : null}</div>
          <Progress reg={reg} />
          {secondary.map((a) => (
            <Button
              key={a.id}
              isDisabled={a.isDisabled}
              size="sm"
              variant={a.variant}
              onPress={a.onPress}
            >
              {a.label}
            </Button>
          ))}
          <Button
            isDisabled={!reg.canSubmit}
            isPending={reg.save.isPending}
            size="sm"
            variant="primary"
            onPress={() => reg.write(true, () => onSaved())}
          >
            {t("console.ops.schedule.attendance.submit")}
          </Button>
        </footer>
      ) : null}
      <RegisterDialogs reg={reg} />
    </Card>
  );
}

/** Correct one mark, send the register back, and the medical card of the coach on duty. */
function RegisterDialogs({ reg }: { reg: Register }) {
  const t = useT();
  const eventId = reg.session.event.id;
  return (
    <>
      <AttendanceCorrectionDialog
        eventId={eventId}
        target={reg.correcting}
        onClose={() => reg.setCorrecting(null)}
      />
      <ReasonDialog
        body={t("console.ops.schedule.attendance.sendBackBody")}
        confirmLabel={t("console.ops.schedule.attendance.sendBack")}
        isOpen={reg.sendingBack}
        reasonLabel={t("console.ops.schedule.attendance.sendBackReason")}
        title={t("console.ops.schedule.attendance.sendBackTitle")}
        onConfirm={async (reason) => {
          await reg.reject.mutateAsync({ idempotencyKey: crypto.randomUUID(), eventId, reason });
          notify.success(t("console.ops.schedule.attendance.sentBack"));
        }}
        onOpenChange={reg.setSendingBack}
      />
      <SessionMedicalCardSheet target={reg.card} onClose={() => reg.setCard(null)} />
    </>
  );
}

const FILTERS: readonly { id: RowFilter; label: AcademorixMessageKey }[] = [
  { id: "all", label: "console.registers.session.everyone" },
  { id: "unmarked", label: "console.registers.session.notMarked" },
  { id: "present", label: "console.ops.schedule.attendance.present" },
  { id: "late", label: "console.ops.schedule.attendance.late" },
  { id: "absent", label: "console.ops.schedule.attendance.absent" },
  { id: "excused", label: "console.ops.schedule.attendance.excused" },
];

/** What the register shows under its head: notices, the count chips, the rows. */
function RegisterBody({ reg }: { reg: Register }) {
  const t = useT();
  const now = useNow();
  const [filter, setFilter] = useState<RowFilter>("all");
  const [showAll, setShowAll] = useState(false);
  if (reg.error) return <ErrorNote error={reg.error} onRetry={reg.retry} />;
  if (!reg.ready)
    return <RowsSkeleton label={t("console.ops.schedule.attendance.loading")} rows={6} />;
  const { roster, ids, marks, notes, tally } = reg;
  const nameOf = new Map(roster.map((r) => [r.athlete.id as string, fullName(r.athlete)]));
  const unmarked = ids.filter((id) => !marks[id]);
  const started = Date.parse(reg.session.event.startsAt) <= now;
  const inFilter = idsInFilter(ids, marks, filter);
  // Only "Everyone" folds the present ones: a chip that asked for them shows them all.
  const { shown, folded } =
    filter === "all" && !showAll
      ? foldPresent(inFilter, marks, notes)
      : { shown: inFilter, folded: [] };
  const counts: Record<RowFilter, number> = {
    all: ids.length,
    unmarked: tally.unmarked,
    present: tally.present,
    late: tally.late,
    absent: tally.absent,
    excused: tally.excused,
  };
  return (
    <div className="space-y-3">
      {reg.sentBackNote ? (
        <Notice kind="danger" role="status">
          {t("console.ops.schedule.attendance.needsCorrection", { reason: reg.sentBackNote })}
        </Notice>
      ) : null}
      {reg.submitted ? (
        <Notice kind="info">
          {reg.canCorrect
            ? t("console.ops.schedule.attendance.lockedCorrectable")
            : t("console.ops.schedule.attendance.locked")}
        </Notice>
      ) : null}
      {reg.canEdit && started && unmarked.length > 0 ? (
        <Notice kind="warning">
          {t("console.registers.session.notAccounted", {
            count: unmarked.length,
            names: unmarked
              .slice(0, 3)
              .map((id) => nameOf.get(id) ?? "")
              .join(", "),
          })}
        </Notice>
      ) : null}
      {roster.length === 0 ? (
        <EmptyState
          className="py-6"
          pictogram="athlete"
          title={t("console.ops.schedule.attendance.emptyRoster")}
          why={t("console.ops.schedule.attendance.emptyRosterWhy")}
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <TagGroup
              aria-label={t("console.registers.session.chips")}
              disallowEmptySelection
              selectedKeys={[filter]}
              selectionMode="single"
              onSelectionChange={(keys) => {
                const k = String([...keys][0] ?? "all");
                const next = FILTERS.find((f) => f.id === k);
                if (next) setFilter(next.id);
              }}
            >
              <TagGroup.List className="flex-wrap gap-2 p-0.5">
                {FILTERS.map((f) => (
                  <Tag
                    key={f.id}
                    className="group h-7 gap-2 rounded-full border border-separator bg-surface px-3 whitespace-nowrap data-[selected=true]:bg-default data-[selected=true]:font-bold"
                    id={f.id}
                    textValue={`${t(f.label)} ${counts[f.id]}`}
                  >
                    <span className="inline-flex items-center gap-2">
                      <span
                        aria-hidden
                        className="hidden h-3.5 w-[3px] -skew-x-12 rounded-control bg-accent group-data-[selected=true]:block"
                      />
                      {t(f.label)}
                      <span className="type-caption rounded-full bg-surface-secondary px-1.5 tabular-nums">
                        {counts[f.id]}
                      </span>
                    </span>
                  </Tag>
                ))}
              </TagGroup.List>
            </TagGroup>
            {reg.canEdit && tally.unmarked > 0 ? (
              <Button className="ms-auto" size="sm" variant="secondary" onPress={reg.restPresent}>
                <CircleCheck aria-hidden className="size-4" />
                {t("console.ops.schedule.attendance.markRest")}
              </Button>
            ) : null}
          </div>
          {shown.length === 0 ? (
            <p className="type-small py-4 text-muted">
              {t("console.registers.session.noneInFilter")}
            </p>
          ) : (
            <RosterList reg={reg} shown={shown} />
          )}
          {folded.length > 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-separator pt-3">
              <span className="type-small">
                <span className="font-semibold">
                  {t("console.registers.session.moreAthletes", { count: folded.length })}
                </span>{" "}
                <span className="text-muted">· {t("console.registers.session.allPresent")}</span>
              </span>
              <Button size="sm" variant="ghost" onPress={() => setShowAll(true)}>
                {t("console.registers.session.showAll", { count: ids.length })}
                <ChevronRight aria-hidden className="size-4 rtl:-scale-x-100" />
              </Button>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}

/** The keys that work on an athlete's row; drawn only while single-key shortcuts are on. */
function KeyHints() {
  const t = useT();
  const on = useSingleKeyShortcuts();
  if (!on) return null;
  return (
    <p className="type-small m-0 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-muted max-sm:hidden">
      {STATUSES.map((s) => (
        <span key={s.id} title={t(s.label)}>
          <ShortcutKbd shortcut={{ key: KEY_OF[s.id] }} />
        </span>
      ))}
      <span className="ms-1">{t("console.registers.session.keysFoot")}</span>
    </p>
  );
}

function RosterList({ reg, shown }: { reg: Register; shown: readonly string[] }) {
  const t = useT();
  const singleKeys = useSingleKeyShortcuts();
  const rows = useRef<(HTMLLIElement | null)[]>([]);
  const [current, setCurrent] = useState(0);
  const { marks, notes, canEdit, canCorrect, canOpenCard } = reg;
  const byId = new Map(reg.roster.map((r) => [r.athlete.id as string, r]));
  const onMark = (id: string, status: MarkStatus) => reg.setMarks((m) => ({ ...m, [id]: status }));

  const focusRow = (i: number) => {
    setCurrent(i);
    rows.current[i]?.focus();
  };

  // On the row itself (not inside its note field): arrows move, P / L / A / E mark and move on.
  const onKeyDown = (e: KeyboardEvent<HTMLLIElement>, index: number) => {
    if (e.target !== e.currentTarget || e.altKey || e.ctrlKey || e.metaKey) return;
    const to = focusStep(index, e.key, shown.length);
    if (to !== null) {
      e.preventDefault();
      focusRow(to);
      return;
    }
    const id = shown[index];
    const status = canEdit && singleKeys ? statusForKey(e.key) : null;
    if (status && id) {
      e.preventDefault();
      e.stopPropagation();
      onMark(id, status);
      focusRow(advanceAfterMark(shown, { ...marks, [id]: status }, index));
    }
  };

  return (
    <ul
      aria-label={t("console.ops.schedule.attendance.athletes")}
      className="divide-y divide-separator"
    >
      {shown.map((id, i) => {
        const r = byId.get(id);
        if (!r) return null;
        const name = fullName(r.athlete);
        const mark = marks[id];
        const note = notes[id] ?? "";
        return (
          <li
            key={id}
            ref={(el) => {
              rows.current[i] = el;
            }}
            className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5 focus-visible:outline-2 focus-visible:outline-focus"
            tabIndex={current === i ? 0 : -1}
            onFocus={(e) => e.target === e.currentTarget && setCurrent(i)}
            onKeyDown={(e) => onKeyDown(e, i)}
          >
            <span className="flex w-full min-w-0 items-center gap-3 sm:w-44 sm:shrink-0">
              <RoleAvatar
                avatar={r.athlete.avatar}
                className="size-9 shrink-0"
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
              className="max-sm:w-full [--segment-foreground:var(--foreground)] [--segment:var(--accent-soft)] border border-separator"
              selectedKey={mark ?? ""}
              onSelectionChange={(k) => {
                const next = MARK_STATUSES.find((s) => s === String(k));
                if (next) onMark(id, next);
              }}
            >
              {STATUSES.map((s) => {
                const on = mark === s.id;
                const Icon = s.icon;
                return (
                  <Segment.Item
                    key={s.id}
                    aria-label={`${t(s.label)}: ${name}`}
                    className="h-8 px-3 type-small max-sm:h-11 max-sm:min-w-0 max-sm:flex-1 max-sm:px-1 data-[selected=true]:font-semibold"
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
                className="min-w-0 grow sm:basis-40"
                disabled={!mark}
                maxLength={280}
                placeholder={t("console.registers.session.addNote")}
                value={note}
                onChange={(e) => reg.setNotes((n) => ({ ...n, [id]: e.target.value }))}
              />
            ) : note !== "" ? (
              <p className="type-small m-0 min-w-0 grow text-muted sm:basis-40">
                {t("console.registers.session.noteFor", { name })}: {note}
              </p>
            ) : (
              <span className="grow" />
            )}
            {canOpenCard ? (
              <Button
                aria-label={t("console.ops.schedule.attendance.medicalCard.open", { name })}
                className="min-h-11 sm:min-h-8"
                size="sm"
                variant="secondary"
                onPress={() => reg.setCard({ eventId: reg.session.event.id, athleteId: id, name })}
              >
                <ShieldCheck aria-hidden className="size-4" />
                {t("console.registers.session.medical")}
              </Button>
            ) : null}
            {canCorrect && mark ? (
              <Button
                aria-label={t("console.ops.schedule.attendance.correct.open", { name })}
                className="min-h-11 sm:min-h-8"
                size="sm"
                variant="tertiary"
                onPress={() => reg.setCorrecting({ athleteId: r.athlete.id, name, status: mark })}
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
