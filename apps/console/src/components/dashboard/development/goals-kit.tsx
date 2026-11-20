import { PageState } from "@/components/platform/page-states";
import type {
  FileRef,
  GoalCheckInView,
  GoalDetail,
  GoalEventView,
  GoalView,
} from "@academorix/api";
import { notify } from "@/components/platform";
import { FileDropzone } from "@/components/platform/files/file-dropzone";
import {
  useCheckInGoal,
  useConfirmMilestone,
  useDecideGoal,
  useDropGoal,
  useExtendGoal,
  useGoal,
} from "@academorix/api/react";
import {
  GOAL_CHECK_IN_MAX_PHOTOS,
  validateCheckIn,
  type GoalPace,
  type GoalStatus,
  type GoalType,
  type IsoDate,
} from "@academorix/domain";
import {
  Calendar,
  CircleCheck,
  CircleExclamation,
  CircleMinus,
  CircleXmark,
  Clock,
  Ellipsis,
  Flag,
  Star,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { Timeline } from "@heroui-pro/react/timeline";
import { Button, Dropdown, ProgressBar } from "@heroui/react";
import { useState, type ReactNode } from "react";

import { useI18n, useT } from "@/lib/i18n";

import { Field } from "../crud/resource-form";
import { DrawerFacts, DrawerSection, OverlaySheet, ResourceDrawer } from "../drawer";
import { FromTo } from "../from-to";
import { ReasonDialog } from "../reason-dialog";
import { describeError } from "../refine/http-error";
import { ToneChip, type ChipTone } from "../tone-chip";
import { academyToday } from "../datetime";

/*
 * Goals — the pieces the athlete drawer's Goals tab and the team overview
 * (/development/goals) share: status / pace chips, the target line, the progress bar, one
 * goal row with its actions (approve, decline, confirm milestone, extend, drop) and the goal
 * detail drawer (facts, timeline, check-ins with their photos, the check-in form, cheers). What
 * the viewer may do comes from the server (`goal.can`); pace and progress are the server's too —
 * nothing is recomputed here.
 * Every word comes from the catalog (`console.goals.*`).
 */

type Tone = ChipTone;

const STATUS_TONE: Readonly<Record<GoalStatus, Tone>> = {
  proposed: "accent",
  active: "default",
  achieved: "success",
  missed: "danger",
  dropped: "default",
  declined: "default",
};
const STATUS_ICON: Readonly<Record<GoalStatus, typeof Clock>> = {
  proposed: Clock,
  active: Flag,
  achieved: Star,
  missed: CircleExclamation,
  dropped: CircleMinus,
  declined: CircleXmark,
};
const PACE_TONE: Readonly<Record<GoalPace, Tone>> = {
  on_track: "success",
  behind: "warning",
  due_soon: "accent",
  overdue: "danger",
};
const PACE_ICON: Readonly<Record<GoalPace, typeof Clock>> = {
  on_track: CircleCheck,
  behind: TriangleExclamation,
  due_soon: Clock,
  overdue: CircleExclamation,
};

/** "Due 12 Oct 2026" — an ISO date (a calendar day, no time zone) in the UI locale. */
export function useGoalDate() {
  const { format } = useI18n();
  return (d: IsoDate | string) =>
    format.date(`${d.slice(0, 10)}T00:00:00Z`, { dateStyle: "medium", timeZone: "UTC" });
}

export function GoalTypeLabel({ type }: { type: GoalType }) {
  const t = useT();
  return <span>{t(`console.goals.type.${type}`)}</span>;
}

/** The status chip; an active goal shows its pace instead (on track, behind, due soon, overdue). */
export function GoalStateChip({ goal }: { goal: GoalView }) {
  const t = useT();
  if (goal.status === "active") {
    const pace = goal.progress.pace;
    return (
      <ToneChip
        icon={PACE_ICON[pace]}
        label={t(`console.goals.pace.${pace}`)}
        tone={PACE_TONE[pace]}
      />
    );
  }
  return (
    <ToneChip
      icon={STATUS_ICON[goal.status]}
      label={t(`console.goals.status.${goal.status}`)}
      tone={STATUS_TONE[goal.status]}
    />
  );
}

/**
 * "Passing 62 → 70", "20m sprint 3.6 → 3.2 s", "90% attendance", "3 check-ins a week". Built
 * from the flat target so the arrow mirrors in Arabic (`FromTo`); only the label when the
 * numbers are hidden.
 */
export function GoalTargetLine({ goal }: { goal: GoalView }) {
  const t = useT();
  const { format } = useI18n();
  const x = goal.target;
  if (goal.numbersHidden || goal.type === "milestone") return <span>{goal.targetLabel}</span>;
  if (goal.type === "commitment") {
    if (x.target === null) return <span>{goal.targetLabel}</span>;
    return (
      <span>
        {x.commitment === "checkins"
          ? t("console.goals.target.checkins", { count: x.target })
          : t("console.goals.target.attendance", { rate: x.target })}
      </span>
    );
  }
  const n = (v: number | null) => (v === null ? "—" : format.number(v));
  return (
    <span>
      {goal.targetLabel}{" "}
      <FromTo
        className="type-data"
        from={n(x.baseline)}
        label={t("console.goals.target.to")}
        to={
          <>
            {n(x.target)}
            {x.unit ? ` ${x.unit}` : ""}
          </>
        }
      />
    </span>
  );
}

export function GoalProgress({ goal }: { goal: GoalView }) {
  const t = useT();
  const pct = Math.round(goal.progress.pct * 100);
  return (
    <ProgressBar
      aria-label={t("console.goals.progress", { pct })}
      color={goal.status === "achieved" ? "success" : "accent"}
      size="sm"
      value={pct}
    >
      <ProgressBar.Track>
        <ProgressBar.Fill />
      </ProgressBar.Track>
    </ProgressBar>
  );
}

/** "Due 12 Oct 2026 · 5 days left" (or overdue / achieved on …). */
export function GoalDueLine({ goal }: { goal: GoalView }) {
  const t = useT();
  const date = useGoalDate();
  if (goal.status === "achieved" && goal.achievedAt)
    return <span>{t("console.goals.achievedOn", { date: date(goal.achievedAt) })}</span>;
  const due = t("console.goals.due", { date: date(goal.dueDate) });
  if (goal.status !== "active") return <span>{due}</span>;
  const d = goal.progress.daysLeft;
  return (
    <>
      {due} ·{" "}
      {d < 0
        ? t("console.goals.daysOverdue", { count: -d })
        : t("console.goals.daysLeft", { count: d })}
    </>
  );
}

// --- actions ---------------------------------------------------------------------------------

type Dialog = "decline" | "extend" | "drop" | null;

/**
 * The goal's actions as buttons — approve / decline for a proposal, confirm for an active
 * milestone, extend and drop in the overflow menu — each shown only when `goal.can` allows it.
 * Declining and dropping need a reason; extending picks a later due date.
 */
export function GoalActions({ goal }: { goal: GoalView }) {
  const t = useT();
  const date = useGoalDate();
  const decide = useDecideGoal();
  const confirm = useConfirmMilestone();
  const extend = useExtendGoal();
  const drop = useDropGoal();
  const [dialog, setDialog] = useState<Dialog>(null);
  const [dueDate, setDueDate] = useState<string | null>(null);
  const can = goal.can;
  const more = [
    ...(can.extend ? [{ id: "extend" as const, label: t("console.goals.action.extend") }] : []),
    ...(can.drop ? [{ id: "drop" as const, label: t("console.goals.action.drop") }] : []),
  ];
  if (!can.approve && !can.decline && !can.confirmMilestone && more.length === 0) return null;

  const fail = (e: unknown) => notify.danger(describeError(e));
  const size = "sm";

  return (
    <div className="flex flex-wrap items-center gap-2">
      {can.approve ? (
        <Button
          isPending={decide.isPending && decide.variables?.decision === "approve"}
          size={size}
          variant="primary"
          onPress={() =>
            decide.mutate(
              { goalId: goal.id, decision: "approve" },
              {
                onSuccess: () =>
                  notify.success(t("console.goals.toast.approved", { title: goal.title })),
                onError: fail,
              },
            )
          }
        >
          {t("console.goals.action.approve")}
        </Button>
      ) : null}
      {can.decline ? (
        <Button size={size} variant="secondary" onPress={() => setDialog("decline")}>
          {t("console.goals.action.decline")}
        </Button>
      ) : null}
      {can.confirmMilestone ? (
        <Button
          isPending={confirm.isPending}
          size={size}
          variant="primary"
          onPress={() =>
            confirm.mutate(
              { goalId: goal.id },
              {
                onSuccess: () =>
                  notify.success(t("console.goals.toast.confirmed", { title: goal.title })),
                onError: fail,
              },
            )
          }
        >
          <CircleCheck aria-hidden className="size-4" />
          {t("console.goals.action.confirm")}
        </Button>
      ) : null}
      {more.length ? (
        <Dropdown>
          <Button
            isIconOnly
            aria-label={t("console.goals.action.more", { title: goal.title })}
            size="sm"
            variant="ghost"
          >
            <Ellipsis aria-hidden className="size-4" />
          </Button>
          <Dropdown.Popover className="min-w-[200px]" placement="bottom end">
            <Dropdown.Menu
              aria-label={t("console.goals.action.more", { title: goal.title })}
              onAction={(k) => {
                if (k === "extend") setDueDate(null);
                setDialog(k as Dialog);
              }}
            >
              {more.map((m) => (
                <Dropdown.Item
                  key={m.id}
                  id={m.id}
                  textValue={m.label}
                  variant={m.id === "drop" ? "danger" : undefined}
                >
                  {m.label}…
                </Dropdown.Item>
              ))}
            </Dropdown.Menu>
          </Dropdown.Popover>
        </Dropdown>
      ) : null}

      <ReasonDialog
        body={t("console.goals.decline.body", { name: goal.athleteName })}
        confirmLabel={t("console.goals.action.decline")}
        isOpen={dialog === "decline"}
        reasonHint={t("console.goals.reasonHint")}
        reasonLabel={t("console.goals.reason")}
        title={t("console.goals.decline.title", { title: goal.title })}
        onConfirm={async (reason) => {
          await decide.mutateAsync({ goalId: goal.id, decision: "decline", reason });
          notify.success(t("console.goals.toast.declined", { title: goal.title }));
        }}
        onOpenChange={(open) => !open && setDialog(null)}
      />
      <ReasonDialog
        body={t("console.goals.drop.body")}
        confirmLabel={t("console.goals.action.drop")}
        isOpen={dialog === "drop"}
        reasonHint={t("console.goals.reasonHint")}
        reasonLabel={t("console.goals.reason")}
        title={t("console.goals.drop.title", { title: goal.title })}
        onConfirm={async (reason) => {
          await drop.mutateAsync({ goalId: goal.id, reason });
          notify.success(t("console.goals.toast.dropped", { title: goal.title }));
        }}
        onOpenChange={(open) => !open && setDialog(null)}
      />
      <ReasonDialog
        body={t("console.goals.extend.body", { date: date(goal.dueDate) })}
        confirmLabel={t("console.goals.action.extend")}
        extra={
          <Field
            field={{
              name: "dueDate",
              kind: "date",
              label: t("console.goals.extend.date"),
              required: true,
            }}
            value={dueDate}
            onBlur={() => undefined}
            onChange={(v) => setDueDate(typeof v === "string" ? v : null)}
          />
        }
        isOpen={dialog === "extend"}
        reasonHint={t("console.goals.reasonHint")}
        reasonLabel={t("console.goals.extend.reason")}
        reasonRequired={false}
        title={t("console.goals.extend.title", { title: goal.title })}
        tone="default"
        onConfirm={async (reason) => {
          if (!dueDate || dueDate <= goal.dueDate) throw new Error(t("console.goals.extend.later"));
          await extend.mutateAsync({
            goalId: goal.id,
            dueDate: dueDate as IsoDate,
            reason: reason || null,
          });
          notify.success(t("console.goals.toast.extended", { title: goal.title }));
        }}
        onOpenChange={(open) => !open && setDialog(null)}
      />
    </div>
  );
}

// --- one goal ----------------------------------------------------------------------------------

/**
 * A goal as a row: title (opens the detail), state chip, target, progress and due date, and the
 * viewer's actions. `showAthlete` adds the athlete and team (the team overview).
 */
export function GoalRow({
  goal,
  onOpen,
  showAthlete,
  footer,
}: {
  goal: GoalView;
  onOpen: (goal: GoalView) => void;
  showAthlete?: boolean;
  /** Under the row (e.g. a link to the athlete). */
  footer?: ReactNode;
}) {
  const t = useT();
  return (
    <li className="space-y-2 px-4 py-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          {showAthlete ? (
            <p className="type-small text-muted">
              <bdi className="bidi-name" dir="auto">
                {goal.athleteName}
              </bdi>
              {goal.teamName ? (
                <>
                  {" · "}
                  <bdi dir="auto">{goal.teamName}</bdi>
                </>
              ) : null}
            </p>
          ) : null}
          <button
            className="text-start font-medium hover:underline focus-visible:underline focus-visible:outline-none"
            type="button"
            onClick={() => onOpen(goal)}
          >
            <bdi dir="auto">{goal.title}</bdi>
          </button>
          <p className="type-small text-muted">
            <GoalTypeLabel type={goal.type} />
            {goal.type === "milestone" ? null : (
              <>
                {" · "}
                <GoalTargetLine goal={goal} />
              </>
            )}
          </p>
        </div>
        <GoalStateChip goal={goal} />
      </div>
      {goal.status === "active" || goal.status === "achieved" ? <GoalProgress goal={goal} /> : null}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="type-small text-muted">
          <GoalDueLine goal={goal} />
          {goal.status === "proposed"
            ? ` · ${t(`console.goals.proposedBy.${goal.role === "guardian" ? "guardian" : "athlete"}`, { name: goal.createdByName })}`
            : ""}
          {goal.reason && (goal.status === "declined" || goal.status === "dropped")
            ? ` · “${goal.reason}”`
            : ""}
        </p>
        <GoalActions goal={goal} />
      </div>
      {footer}
    </li>
  );
}

// --- detail -------------------------------------------------------------------------------------

const EVENT_ICON: Readonly<Record<GoalEventView["kind"], typeof Clock>> = {
  proposed: Clock,
  created: Flag,
  approved: CircleCheck,
  declined: CircleXmark,
  extended: Calendar,
  dropped: CircleMinus,
  achieved: Star,
  missed: CircleExclamation,
};
const EVENT_STATUS: Readonly<
  Record<GoalEventView["kind"], "default" | "current" | "success" | "warning" | "danger" | "muted">
> = {
  proposed: "default",
  created: "default",
  approved: "success",
  declined: "danger",
  extended: "warning",
  dropped: "muted",
  achieved: "success",
  missed: "danger",
};

/** The goal's own history (proposed, approved, extended, achieved…) as a HeroUI Pro Timeline. */
function GoalTimeline({ events }: { events: readonly GoalEventView[] }) {
  const t = useT();
  const { format } = useI18n();
  if (events.length === 0)
    return <p className="type-small text-muted">{t("console.goals.none")}</p>;
  return (
    <Timeline density="compact" size="sm">
      {events.map((e, i) => {
        const I = EVENT_ICON[e.kind];
        return (
          <Timeline.Item
            key={`${e.at}-${e.kind}-${i}`}
            align={e.note ? "start" : "center"}
            status={EVENT_STATUS[e.kind]}
          >
            <Timeline.Marker aria-hidden="true">
              <I />
            </Timeline.Marker>
            <Timeline.Content className="gap-1">
              <div className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
                <p className="m-0 type-small font-medium leading-tight">
                  {t(`console.goals.event.${e.kind}`)}
                  <span className="font-normal text-muted">
                    {" · "}
                    <bdi dir="auto">{e.byName}</bdi>
                  </span>
                </p>
                <time className="type-small shrink-0 text-muted" dateTime={e.at}>
                  {format.date(e.at, "medium")}
                </time>
              </div>
              {e.note ? (
                <p className="type-small m-0 text-muted">
                  <bdi dir="auto">{e.note}</bdi>
                </p>
              ) : null}
            </Timeline.Content>
          </Timeline.Item>
        );
      })}
    </Timeline>
  );
}

const todayIso = () => academyToday() as IsoDate;

/** `validateCheckIn`'s English answers → their catalog keys (`console.goals.checkIn.problem.*`). */
const CHECK_IN_PROBLEM: Readonly<Record<string, string>> = {
  [`Add up to ${GOAL_CHECK_IN_MAX_PHOTOS} photos`]: "photosMax",
  "Add a value or a note": "empty",
  "The value must be a positive number": "value",
  "Keep the note under 500 characters": "noteLong",
  "Choose a date": "date",
  "A check-in can't be in the future": "future",
  "That date is before the goal started": "beforeStart",
};

/**
 * A check-in's photos (row 2.33): signed URLs minted by the server for this read (5 minutes),
 * so they are shown as they came and never kept. A photo still in the virus scan has no URL yet;
 * a minor's photos are withheld while photo consent is missing — both are said in words.
 */
function CheckInPhotos({ checkIn }: { checkIn: GoalCheckInView }) {
  const t = useT();
  if (checkIn.photosWithheld)
    return (
      <span className="type-small block text-muted">
        {t("console.goals.checkIns.photosWithheld")}
      </span>
    );
  if (checkIn.photos.length === 0) return null;
  const total = checkIn.photos.length;
  return (
    <span className="mt-1.5 flex flex-wrap gap-2">
      {checkIn.photos.map((p, i) =>
        p.url ? (
          <a
            key={p.fileId}
            aria-label={t("console.goals.checkIns.photoOpen", { n: i + 1, total })}
            className="block rounded-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            href={p.url}
            rel="noreferrer"
            target="_blank"
          >
            <img
              alt={t("console.goals.checkIns.photo", { n: i + 1, total })}
              className="size-20 rounded-surface border border-separator object-cover"
              decoding="async"
              loading="lazy"
              src={p.url}
            />
          </a>
        ) : (
          <span
            key={p.fileId}
            className="type-small flex size-20 items-center justify-center rounded-surface border border-dashed border-separator p-1 text-center text-muted"
          >
            {t("console.goals.checkIns.photoChecking")}
          </span>
        ),
      )}
    </span>
  );
}

/**
 * Add a check-in for the athlete (a coach on their behalf): the date, the result for a
 * performance goal, a note and — where the server allows it (`can.attachPhoto`: the minors
 * photo-consent rule) — up to three photos, uploaded through the files service first.
 */
function GoalCheckInForm({ goal }: { goal: GoalDetail }) {
  const t = useT();
  const checkIn = useCheckInGoal();
  const [date, setDate] = useState<IsoDate>(todayIso);
  const [value, setValue] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const [photos, setPhotos] = useState<FileRef[]>([]);
  const [uploading, setUploading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // A fresh dropzone after each save, so the finished uploads leave the field.
  const [round, setRound] = useState(0);
  const askValue = goal.type === "performance" && !goal.numbersHidden;

  const submit = () => {
    const today = todayIso();
    const input = {
      date,
      value: askValue ? value : null,
      note: note.trim() || null,
    };
    if (input.value === null && !input.note && photos.length === 0)
      return setProblem(t("console.goals.checkIn.empty"));
    const invalid = validateCheckIn(
      { ...input, photoCount: photos.length },
      { startedOn: goal.startedOn > today ? today : goal.startedOn, today },
    );
    if (invalid) {
      const key = CHECK_IN_PROBLEM[invalid];
      return setProblem(
        key
          ? t.dynamic(`console.goals.checkIn.problem.${key}`, invalid, {
              count: GOAL_CHECK_IN_MAX_PHOTOS,
            })
          : invalid,
      );
    }
    setProblem(null);
    checkIn.mutate(
      {
        goalId: goal.id,
        ...input,
        ...(photos.length ? { photoFileIds: photos.map((f) => f.id) } : {}),
      },
      {
        onSuccess: () => {
          notify.success(t("console.goals.checkIn.saved"));
          setValue(null);
          setNote("");
          setPhotos([]);
          setRound((n) => n + 1);
        },
        onError: (e) => setProblem(describeError(e)),
      },
    );
  };

  return (
    <form
      className="space-y-3 rounded-surface border border-separator p-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <p className="type-small font-medium">{t("console.goals.checkIn.title")}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field
          field={{
            name: "date",
            kind: "date",
            label: t("console.goals.checkIn.date"),
            required: true,
          }}
          value={date}
          onBlur={() => undefined}
          onChange={(v) => typeof v === "string" && v && setDate(v as IsoDate)}
        />
        {askValue ? (
          <Field
            field={{
              name: "value",
              kind: "number",
              label: goal.target.unit
                ? t("console.goals.checkIn.valueUnit", { unit: goal.target.unit })
                : t("console.goals.checkIn.value"),
            }}
            value={value}
            onBlur={() => undefined}
            onChange={(v) => setValue(typeof v === "number" && Number.isFinite(v) ? v : null)}
          />
        ) : null}
      </div>
      <Field
        field={{ name: "note", kind: "textarea", label: t("console.goals.checkIn.note") }}
        value={note}
        onBlur={() => undefined}
        onChange={(v) => setNote(typeof v === "string" ? v : "")}
      />
      {goal.can.attachPhoto ? (
        <FileDropzone
          key={round}
          multiple
          accept={["image/*"]}
          description={t("console.goals.checkIn.photosHelp", { count: GOAL_CHECK_IN_MAX_PHOTOS })}
          label={t("console.goals.checkIn.photos")}
          maxFiles={GOAL_CHECK_IN_MAX_PHOTOS}
          purpose="goal_photo"
          value={photos}
          onBusyChange={setUploading}
          onChange={setPhotos}
        />
      ) : (
        <p className="type-small text-muted">{t("console.goals.checkIn.photosConsent")}</p>
      )}
      {problem ? (
        <p className="type-small text-danger" role="alert">
          {problem}
        </p>
      ) : null}
      <div className="flex justify-end">
        <Button
          isDisabled={uploading}
          isPending={checkIn.isPending}
          size="sm"
          type="submit"
          variant="primary"
        >
          {t("console.goals.checkIn.save")}
        </Button>
      </div>
    </form>
  );
}

function DetailBody({ d }: { d: GoalDetail }) {
  const t = useT();
  const { format } = useI18n();
  const date = useGoalDate();
  return (
    <div className="space-y-6">
      {d.status === "active" || d.status === "achieved" ? (
        <div className="space-y-1.5">
          <GoalProgress goal={d} />
          <p className="type-small text-muted">
            {t("console.goals.progress", { pct: Math.round(d.progress.pct * 100) })} ·{" "}
            <GoalDueLine goal={d} />
          </p>
        </div>
      ) : null}
      <DrawerFacts
        items={[
          { label: t("console.goals.fact.type"), value: <GoalTypeLabel type={d.type} /> },
          { label: t("console.goals.fact.status"), value: <GoalStateChip goal={d} /> },
          { label: t("console.goals.fact.target"), value: <GoalTargetLine goal={d} /> },
          { label: t("console.goals.fact.started"), value: date(d.startedOn) },
          { label: t("console.goals.fact.due"), value: date(d.dueDate) },
          {
            label: t("console.goals.fact.setBy"),
            value: <bdi dir="auto">{d.createdByName}</bdi>,
          },
          ...(d.approvedByName
            ? [
                {
                  label: t("console.goals.fact.approvedBy"),
                  value: <bdi dir="auto">{d.approvedByName}</bdi>,
                },
              ]
            : []),
          ...(d.description
            ? [{ label: t("console.goals.fact.description"), value: d.description, wide: true }]
            : []),
          ...(d.reason
            ? [{ label: t("console.goals.fact.reason"), value: d.reason, wide: true }]
            : []),
        ]}
      />
      <DrawerSection title={t("console.goals.section.timeline")}>
        <GoalTimeline events={d.timeline} />
      </DrawerSection>
      <DrawerSection title={t("console.goals.section.checkIns", { count: d.checkInList.length })}>
        {d.can.checkIn ? <GoalCheckInForm goal={d} /> : null}
        {d.checkInList.length === 0 ? (
          <p className="type-small text-muted">{t("console.goals.checkIns.none")}</p>
        ) : (
          <ul className="divide-y divide-separator rounded-surface border border-separator">
            {d.checkInList.map((c) => (
              <li
                key={c.id}
                className="flex flex-wrap items-start justify-between gap-2 px-4 py-2.5"
              >
                <span className="min-w-0">
                  <span className="block type-small font-medium">
                    <bdi dir="auto">{c.byName}</bdi>
                    <span className="font-normal text-muted">
                      {" · "}
                      {t(`console.goals.checkIns.by.${c.byRole}`)}
                    </span>
                  </span>
                  {c.note ? (
                    <span className="type-small block text-muted">
                      <bdi dir="auto">{c.note}</bdi>
                    </span>
                  ) : null}
                  <CheckInPhotos checkIn={c} />
                </span>
                <span className="type-small shrink-0 text-muted">
                  {c.value !== null ? (
                    <bdi className="type-data me-2">
                      {format.number(c.value)}
                      {d.target.unit ? ` ${d.target.unit}` : ""}
                    </bdi>
                  ) : null}
                  {date(c.date)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </DrawerSection>
      <DrawerSection title={t("console.goals.section.cheers", { count: d.cheerList.length })}>
        {d.cheerList.length === 0 ? (
          <p className="type-small text-muted">{t("console.goals.cheers.none")}</p>
        ) : (
          <ul className="space-y-2">
            {d.cheerList.map((c) => (
              <li
                key={c.id}
                className="rounded-surface border border-separator bg-surface px-3 py-2"
              >
                <p className="type-small">
                  <bdi dir="auto">{c.message}</bdi>
                </p>
                <p className="type-small text-muted">
                  <bdi dir="auto">{c.byName}</bdi> · {format.relative(c.createdAt)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </DrawerSection>
    </div>
  );
}

/**
 * The goal detail — a drawer from the inline end (nested over the athlete drawer when opened
 * from it). Opened by id; the goal is fetched fresh so the timeline and lists are complete.
 */
export function GoalDetailDrawer({
  goalId,
  onClose,
}: {
  goalId: GoalView["id"] | null;
  onClose: () => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(goalId);
  if (goalId !== open && goalId !== null) setOpen(goalId);
  const q = useGoal(open);
  const d = q.data;
  return (
    <OverlaySheet
      ariaLabel={t("console.goals.detail")}
      isOpen={goalId !== null}
      size="md"
      onExited={() => setOpen(null)}
      onOpenChange={(o) => !o && onClose()}
    >
      <ResourceDrawer
        cancelLabel={t("console.goals.close")}
        headerActions={d ? <GoalActions goal={d} /> : null}
        meta={d ? <GoalStateChip goal={d} /> : null}
        subtitle={
          d ? (
            <span>
              <bdi className="bidi-name" dir="auto">
                {d.athleteName}
              </bdi>
              {d.teamName ? (
                <>
                  {" · "}
                  <bdi dir="auto">{d.teamName}</bdi>
                </>
              ) : null}
            </span>
          ) : null
        }
        title={d ? <bdi dir="auto">{d.title}</bdi> : t("console.goals.detail")}
      >
        <PageState
          error={q.error}
          isPending={!d}
          label={t("console.goals.loading")}
          onRetry={() => void q.refetch()}
          rows={6}
        >
          {d ? <DetailBody d={d} /> : null}
        </PageState>
      </ResourceDrawer>
    </OverlaySheet>
  );
}
