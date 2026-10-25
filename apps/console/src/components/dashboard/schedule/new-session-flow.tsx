import { notify } from "@/components/platform/notify";
import type { ScheduleBoard, SessionCreateResult, SessionDraft } from "@academorix/api";
import {
  DEFAULT_RSVP_SETTINGS,
  localDateOf,
  WEEKDAY_CODES,
  type EventKind,
  type Id,
  type RecurrenceFrequency,
  type WeekdayCode,
} from "@academorix/domain";
import { useAdminStaff, useEffectiveSettings } from "@academorix/api/react";
import { Checkbox, CheckboxGroup, Description, Label } from "@heroui/react";
import type { Translate } from "@academorix/i18n";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";

import { useT } from "@/lib/i18n";

import { CreateFlow } from "../flows/create-flow";
import { defineCreateFlow, type StepRenderProps } from "../flows/types";
import { isBranch } from "../tenancy/scope-picker";
import { ErrorNote, RowsSkeleton } from "../ui";
import { fieldHelp } from "../help/registry";
import { useBoard, useDraftPreview, useScheduleCommand } from "./data";
import { ConflictList } from "./move-dialog";
import { formatClockRange, formatDay } from "./time";
import { teamDescription } from "../pickers";

/*
 * "New session" — focus tier (/schedule/new, also opened by dragging on the Agenda or
 * double-clicking a resource lane, which pre-fill the time and lane):
 *   Team → Type → Venue → Coach → When & repeat → RSVP → Check → Review
 * The Check step expands the recurrence on the server (term breaks, holidays, season
 * end) and runs the conflict engine on every occurrence; a blocking clash stops the
 * flow there, warnings are listed and accepted by saving.
 */

export interface NewSessionValues {
  [k: string]: unknown;
  idempotencyKey: string;
  /** Branch the team list is narrowed to (ScopePicker; not sent). */
  branchScopeId: string | null;
  teamId: string | null;
  kind: EventKind;
  title: string;
  resourceIds: string[];
  coachStaffIds: string[];
  date: string;
  time: string;
  durationMinutes: number;
  repeat: "none" | RecurrenceFrequency;
  interval: number;
  weekdays: WeekdayCode[];
  endMode: "season" | "until" | "count";
  until: string | null;
  count: number | null;
  skipBreaks: boolean;
  rsvpRequired: boolean;
  opensDaysBefore: number;
  closesHoursBefore: number;
  reminder: string;
  notes: string;
  /** Set by the Check step. */
  blocked: string | null;
}

interface FlowData {
  board: ScheduleBoard;
  /** Active staff (the owner included), offered as coaches next to the teams' own (CON-040). */
  staff: { id: string; name: string }[];
  prefill: {
    start: string | null;
    end: string | null;
    resource: string | null;
    team: string | null;
    /** `match` from Schedule › Matches ("Add friendly"). */
    kind: string | null;
  };
}

const KIND_OPTIONS = [
  { id: "training", label: "console.ops.schedule.newFlow.kind.training" },
  { id: "match", label: "console.ops.schedule.newFlow.kind.match" },
  { id: "trial", label: "console.ops.schedule.newFlow.kind.trial" },
  { id: "private_session", label: "console.ops.schedule.newFlow.kind.privateSession" },
] as const satisfies readonly { id: EventKind; label: string }[];
const DAY_NAMES = {
  MO: "console.ops.schedule.newFlow.day.mo",
  TU: "console.ops.schedule.newFlow.day.tu",
  WE: "console.ops.schedule.newFlow.day.we",
  TH: "console.ops.schedule.newFlow.day.th",
  FR: "console.ops.schedule.newFlow.day.fr",
  SA: "console.ops.schedule.newFlow.day.sa",
  SU: "console.ops.schedule.newFlow.day.su",
} as const satisfies Record<WeekdayCode, string>;
const TIMES = Array.from({ length: (22 - 6) * 4 + 1 }, (_, i) => {
  const m = 6 * 60 + i * 15;
  const t = `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  return { id: t, label: t };
});

function weekdayOf(date: string): WeekdayCode {
  const d = new Date(`${date}T12:00:00Z`).getUTCDay();
  return (["SU", "MO", "TU", "WE", "TH", "FR", "SA"] as const)[d]!;
}

/** "Football U12 Training": what an empty Title becomes (CON-046). */
function defaultTitle(
  t: Translate<AcademorixMessageKey>,
  v: NewSessionValues,
  board: ScheduleBoard,
): string {
  const team = board.teams.find((tm) => tm.id === v.teamId);
  const kind = KIND_OPTIONS.find((o) => o.id === v.kind);
  return team && kind
    ? t("console.ops.schedule.newFlow.defaultTitle", { team: team.name, kind: t(kind.label) })
    : "";
}

export function toDraft(v: NewSessionValues, fallbackTitle = ""): SessionDraft | null {
  if (!v.teamId || !v.date || !v.time) return null;
  return {
    teamId: v.teamId as Id<"team">,
    kind: v.kind,
    title: v.title.trim() || fallbackTitle,
    startLocal: `${v.date}T${v.time}`,
    durationMinutes: Number(v.durationMinutes),
    resourceIds: v.resourceIds as Id<"resource">[],
    coachStaffIds: v.coachStaffIds as Id<"staff">[],
    recurrence:
      v.repeat === "none"
        ? null
        : {
            frequency: v.repeat,
            interval: Math.max(1, Number(v.interval) || 1),
            weekdays: v.repeat === "weekly" ? v.weekdays : [],
            until: v.endMode === "until" ? v.until : null,
            count: v.endMode === "count" ? Number(v.count) || null : null,
          },
    skipBreaks: v.skipBreaks,
    rsvp: {
      required: v.rsvpRequired,
      opensDaysBefore: Number(v.opensDaysBefore),
      closesHoursBefore: Number(v.closesHoursBefore),
      reminderHoursBefore: v.reminder === "none" ? null : Number(v.reminder),
    },
    notes: v.notes.trim() || null,
  };
}

function WeekdayPicker({ values, set }: StepRenderProps<NewSessionValues, FlowData>) {
  const t = useT();
  if (values.repeat !== "weekly") return null;
  return (
    <CheckboxGroup
      className="mt-2"
      value={values.weekdays}
      onChange={(v) => set("weekdays", v as WeekdayCode[])}
    >
      <Label>{t("console.ops.schedule.newFlow.on")}</Label>
      <div className="flex flex-wrap gap-3">
        {WEEKDAY_CODES.map((d) => (
          <Checkbox key={d} value={d}>
            <Checkbox.Content>
              <Checkbox.Control>
                <Checkbox.Indicator />
              </Checkbox.Control>
              <Label>{t(DAY_NAMES[d])}</Label>
            </Checkbox.Content>
          </Checkbox>
        ))}
      </div>
      <Description>{t("console.ops.schedule.newFlow.breaksFromSeason")}</Description>
    </CheckboxGroup>
  );
}

/** A step with nothing to pick yet: say so and link to where it is added (CON-040 / CON-046). */
function EmptyHint({ text, to, action }: { text: string; to: string; action: string }) {
  return (
    <p className="type-small text-muted" role="status">
      {text}{" "}
      <Link className="font-medium text-link" to={to}>
        {action}
      </Link>
    </p>
  );
}

function DraftCheck({ values, set, data }: StepRenderProps<NewSessionValues, FlowData>) {
  const t = useT();
  const draft = useMemo(
    () => toDraft(values, defaultTitle(t, values, data.board)),
    [values, t, data.board],
  );
  const preview = useDraftPreview(draft);
  const p = preview.data;
  useEffect(() => {
    if (!p) return;
    const msg =
      p.invalid ??
      (p.blocked
        ? t("console.ops.schedule.newFlow.blockedMessage", { count: p.blocked })
        : p.scheduled === 0
          ? t("console.ops.schedule.newFlow.noneInSeason")
          : null);
    if (msg !== values.blocked) set("blocked", msg);
  }, [p, set, values.blocked, t]);
  const tz = data.board.timeZone;
  if (preview.isError)
    return <ErrorNote error={preview.error} onRetry={() => void preview.refetch()} />;
  if (!p) return <RowsSkeleton label={t("console.ops.schedule.newFlow.checking")} rows={4} />;
  if (p.invalid) return <p className="type-small text-danger">{p.invalid}</p>;
  return (
    <div className="space-y-3">
      {values.blocked ? (
        <p className="type-small text-danger" role="alert">
          {t("console.ops.schedule.newFlow.cannotContinue", { reason: values.blocked })}
        </p>
      ) : null}
      <p className="type-small">
        {p.recurrenceText ? <>{p.recurrenceText}. </> : null}
        <strong className="type-data">{p.scheduled}</strong>{" "}
        {t("console.ops.schedule.newFlow.sessionsWord", { count: p.scheduled })}
        {p.skipped ? t("console.ops.schedule.newFlow.skippedCount", { count: p.skipped }) : null}
        {p.blocked ? (
          <span className="text-danger">
            {t("console.ops.schedule.newFlow.blockedCount", { count: p.blocked })}
          </span>
        ) : null}
        {p.warned ? (
          <span className="text-warning">
            {t("console.ops.schedule.newFlow.warnedCount", { count: p.warned })}
          </span>
        ) : null}
        {t("console.ops.schedule.newFlow.sentenceEnd")}
      </p>
      <ol
        className="max-h-[46vh] divide-y divide-separator overflow-auto rounded-lg border border-separator"
        aria-label={t("console.ops.schedule.newFlow.toCreate")}
      >
        {p.occurrences.map((o) => (
          <li key={o.startLocal} className="space-y-1.5 px-3 py-2 text-sm">
            <div className={o.status === "skipped" ? "text-muted line-through" : ""}>
              <span className="type-data">
                {formatDay(o.start, tz)} · {formatClockRange(o.start, o.end, tz)}
              </span>
              {o.status === "skipped" ? (
                <span className="ms-2 text-xs no-underline">
                  {t("console.ops.schedule.newFlow.skippedReason", { reason: o.reason ?? "" })}
                </span>
              ) : null}
            </div>
            <ConflictList conflicts={o.conflicts} />
          </li>
        ))}
      </ol>
    </div>
  );
}

/** `defaultMinutes`: the caller's `coach.session.defaultMinutes` (spec 057 V.27), 90 until it loads. */
export function buildNewSessionFlow(t: Translate<AcademorixMessageKey>, defaultMinutes = 90) {
  return defineCreateFlow<NewSessionValues, FlowData>({
    id: "m5.new-session",
    resource: "events",
    tier: "focus",
    module: "M5",
    title: t("console.ops.schedule.newSession"),
    description: t("console.ops.schedule.newFlow.description"),
    submitLabel: t("console.ops.schedule.newFlow.submit"),
    review: true,
    initialValues: ({ board, prefill }) => {
      const tz = board.timeZone;
      const startLocal =
        prefill.start ??
        `${localDateOf(new Date(Date.now() + 86_400_000).toISOString(), tz)}T17:00`;
      const date = startLocal.slice(0, 10);
      const duration =
        prefill.start && prefill.end
          ? Math.max(
              15,
              Math.round(
                (Date.parse(`${prefill.end}:00Z`) - Date.parse(`${prefill.start}:00Z`)) / 60_000,
              ),
            )
          : defaultMinutes;
      const res = prefill.resource
        ? board.resources.find((r) => r.id === prefill.resource)
        : undefined;
      const team = prefill.team ? board.teams.find((tm) => tm.id === prefill.team) : undefined;
      const match = prefill.kind === "match";
      return {
        idempotencyKey: crypto.randomUUID(),
        branchScopeId: team?.branchScopeId ?? null,
        teamId: team?.id ?? null,
        kind: match ? "match" : "training",
        title: "",
        resourceIds: res && res.kind !== "coach" ? [res.id] : [],
        coachStaffIds:
          res?.kind === "coach" && res.staffId
            ? [res.staffId]
            : (team?.coachStaffIds.slice() ?? []),
        date,
        time: TIMES.some((x) => x.id === startLocal.slice(11)) ? startLocal.slice(11) : "17:00",
        durationMinutes: duration,
        // A friendly is a one-off; training usually repeats.
        repeat: match ? "none" : "weekly",
        interval: 1,
        weekdays: [weekdayOf(date)],
        endMode: "season",
        until: null,
        count: null,
        skipBreaks: true,
        rsvpRequired: DEFAULT_RSVP_SETTINGS.required,
        opensDaysBefore: DEFAULT_RSVP_SETTINGS.opensDaysBefore,
        closesHoursBefore: DEFAULT_RSVP_SETTINGS.closesHoursBefore,
        reminder: String(DEFAULT_RSVP_SETTINGS.reminderHoursBefore ?? "none"),
        notes: "",
        blocked: null,
      };
    },
    steps: [
      {
        id: "team",
        title: t("console.ops.schedule.filter.team"),
        fields: ({ board }, v) => [
          {
            name: "branchScopeId",
            label: t("console.ops.schedule.filter.branch"),
            kind: "scope",
            wide: true,
            allow: isBranch,
            description: t("console.ops.schedule.newFlow.branchHint"),
          },
          {
            name: "teamId",
            label: t("console.ops.schedule.filter.team"),
            kind: "select",
            required: true,
            wide: true,
            options: board.teams
              .filter((tm) => !v.branchScopeId || tm.branchScopeId === v.branchScopeId)
              .map((tm) => ({
                id: tm.id,
                label: `${tm.name} · ${board.branches.find((b) => b.scopeId === tm.branchScopeId)?.name ?? ""} · ${t("console.ops.schedule.newFlow.athletes", { count: tm.rosterSize })}`,
              })),
            teams: board.teams
              .filter((tm) => !v.branchScopeId || tm.branchScopeId === v.branchScopeId)
              .map((tm) => ({
                id: tm.id,
                name: tm.name,
                sportKey: tm.sportKey,
                description: `${teamDescription(tm)} · ${board.branches.find((b) => b.scopeId === tm.branchScopeId)?.name ?? ""} · ${t("console.ops.schedule.newFlow.athletes", { count: tm.rosterSize })}`,
              })),
          },
        ],
      },
      {
        id: "type",
        title: t("console.ops.schedule.newFlow.type"),
        fields: ({ board }, v) => [
          {
            name: "kind",
            help: fieldHelp("newSession", "kind"),
            label: t("console.ops.schedule.newFlow.sessionType"),
            kind: "select",
            required: true,
            options: KIND_OPTIONS.map((o) => ({ id: o.id, label: t(o.label) })),
          },
          {
            name: "title",
            label: t("console.ops.schedule.newFlow.title"),
            kind: "text",
            // Empty = "<Team> <Type>" (the placeholder shows it), so a first session needs no typing.
            placeholder:
              defaultTitle(t, v, board) || t("console.ops.schedule.newFlow.titlePlaceholder"),
            description: t("console.ops.schedule.newFlow.titleHint"),
          },
          {
            name: "notes",
            label: t("console.ops.schedule.newFlow.notes"),
            kind: "textarea",
            wide: true,
            placeholder: t("console.ops.schedule.newFlow.notesPlaceholder"),
          },
        ],
      },
      {
        id: "venue",
        title: t("console.ops.schedule.filter.venue"),
        description: t("console.ops.schedule.newFlow.venueHint"),
        fields: ({ board }, v) => {
          const team = board.teams.find((tm) => tm.id === v.teamId);
          return [
            {
              name: "resourceIds",
              help: fieldHelp("newSession", "resources"),
              label: t("console.ops.schedule.newFlow.resource"),
              kind: "multiselect",
              wide: true,
              description: t("console.ops.schedule.newFlow.resourceHint"),
              options: board.resources
                .filter(
                  (r) => r.kind !== "coach" && (!team || r.branchScopeId === team.branchScopeId),
                )
                .map((r) => ({
                  id: r.id,
                  label: `${r.name}${r.capacity ? ` · ${t("console.ops.schedule.newFlow.holds", { count: r.capacity })}` : ""}${r.kind === "venue" ? ` · ${t("console.ops.schedule.newFlow.wholeVenue")}` : ""}`,
                })),
            },
          ];
        },
        render: ({ data }) =>
          data.board.resources.every((r) => r.kind === "coach") ? (
            <EmptyHint
              action={t("console.ops.schedule.newFlow.addVenue")}
              text={t("console.ops.schedule.newFlow.noVenues")}
              to="/academy/facilities"
            />
          ) : null,
      },
      {
        id: "coach",
        title: t("console.ops.schedule.filter.coach"),
        fields: ({ board, staff }, v) => {
          const team = board.teams.find((tm) => tm.id === v.teamId);
          const own = board.coaches
            .filter((c) => !team || c.sports.includes(team.sportKey))
            .map((c) => ({
              id: c.staffId,
              label: `${c.name}${c.syncsFreeBusy ? ` · ${t("console.ops.schedule.newFlow.calendarSynced")}` : ""}`,
            }));
          // Everyone on staff can be picked (the owner who coaches, a coach not yet on a team).
          const picked = new Set(own.map((o) => o.id));
          const others = staff.filter((s) => !picked.has(s.id)).map((s) => ({ id: s.id, label: s.name }));
          return [
            {
              name: "coachStaffIds",
              help: fieldHelp("newSession", "coaches"),
              label: t("console.ops.schedule.panel.coaches"),
              kind: "multiselect",
              wide: true,
              description: t("console.ops.schedule.newFlow.coachesHint"),
              options: [...own, ...others],
            },
          ];
        },
        render: ({ data }) =>
          data.board.coaches.length === 0 && data.staff.length === 0 ? (
            <EmptyHint
              action={t("console.ops.schedule.newFlow.inviteCoach")}
              text={t("console.ops.schedule.newFlow.noCoaches")}
              to="/people/staff/invite"
            />
          ) : null,
        // The rule is enforced here, not after six steps: a session with athletes needs a coach.
        validate: (v, data): Record<string, string> =>
          v.coachStaffIds.length === 0 &&
          (data.board.teams.find((tm) => tm.id === v.teamId)?.rosterSize ?? 0) > 0
            ? { coachStaffIds: t("console.ops.schedule.newFlow.coachRequired") }
            : {},
      },
      {
        id: "when",
        title: t("console.ops.schedule.newFlow.when"),
        fields: () => [
          {
            name: "date",
            label: t("console.ops.schedule.newFlow.firstSession"),
            kind: "date",
            required: true,
          },
          {
            name: "time",
            label: t("console.ops.schedule.newFlow.starts"),
            kind: "select",
            required: true,
            options: TIMES,
          },
          {
            name: "durationMinutes",
            label: t("console.ops.schedule.newFlow.length"),
            kind: "number",
            min: 15,
            max: 720,
            required: true,
          },
          {
            name: "repeat",
            help: fieldHelp("newSession", "repeat"),
            label: t("console.ops.schedule.panel.repeats"),
            kind: "select",
            required: true,
            options: [
              { id: "none", label: t("console.ops.schedule.newFlow.repeat.none") },
              { id: "weekly", label: t("console.ops.schedule.newFlow.repeat.weekly") },
              { id: "daily", label: t("console.ops.schedule.newFlow.repeat.daily") },
              { id: "monthly", label: t("console.ops.schedule.newFlow.repeat.monthly") },
            ],
          },
          {
            name: "interval",
            label: t("console.ops.schedule.newFlow.every"),
            kind: "number",
            min: 1,
            max: 52,
            description: t("console.ops.schedule.newFlow.everyHint"),
            hidden: (v) => v.repeat === "none",
          },
          {
            name: "endMode",
            label: t("console.ops.schedule.newFlow.ends"),
            kind: "select",
            options: [
              { id: "season", label: t("console.ops.schedule.newFlow.end.season") },
              { id: "until", label: t("console.ops.schedule.newFlow.end.until") },
              { id: "count", label: t("console.ops.schedule.newFlow.end.count") },
            ],
            hidden: (v) => v.repeat === "none",
          },
          {
            name: "until",
            label: t("console.ops.schedule.newFlow.lastDate"),
            kind: "date",
            hidden: (v) => v.repeat === "none" || v.endMode !== "until",
            required: true,
          },
          {
            name: "count",
            label: t("console.ops.schedule.map.sessions"),
            kind: "number",
            min: 1,
            max: 260,
            hidden: (v) => v.repeat === "none" || v.endMode !== "count",
            required: true,
          },
          {
            name: "skipBreaks",
            help: fieldHelp("newSession", "skipBreaks"),
            label: t("console.ops.schedule.newFlow.skipBreaks"),
            kind: "switch",
            hidden: (v) => v.repeat === "none",
          },
        ],
        render: (p) => <WeekdayPicker {...p} />,
        validate: (v): Record<string, string> => {
          const e: Record<string, string> = {};
          if (v.repeat === "weekly" && v.weekdays.length === 0)
            e.weekdays = t("console.ops.schedule.newFlow.pickDay");
          if (v.endMode === "until" && v.until && v.until < v.date)
            e.until = t("console.ops.schedule.newFlow.untilAfter");
          return e;
        },
        summarize: (v) =>
          v.repeat === "weekly"
            ? [
                {
                  label: t("console.ops.schedule.newFlow.on"),
                  value: v.weekdays.map((d) => t(DAY_NAMES[d])).join(", "),
                },
              ]
            : [],
      },
      {
        id: "rsvp",
        title: t("console.ops.schedule.newFlow.rsvp"),
        description: t("console.ops.schedule.newFlow.rsvpHint"),
        fields: () => [
          {
            name: "rsvpRequired",
            help: fieldHelp("newSession", "rsvpRequired"),
            label: t("console.ops.schedule.newFlow.rsvpRequired"),
            kind: "switch",
            wide: true,
          },
          {
            name: "opensDaysBefore",
            help: fieldHelp("newSession", "opensDaysBefore"),
            label: t("console.ops.schedule.newFlow.opensDaysBefore"),
            kind: "number",
            min: 0,
            max: 60,
            hidden: (v) => !v.rsvpRequired,
          },
          {
            name: "closesHoursBefore",
            help: fieldHelp("newSession", "closesHoursBefore"),
            label: t("console.ops.schedule.newFlow.closesHoursBefore"),
            kind: "number",
            min: 0,
            max: 72,
            hidden: (v) => !v.rsvpRequired,
          },
          {
            name: "reminder",
            label: t("console.ops.schedule.newFlow.reminder"),
            kind: "select",
            hidden: (v) => !v.rsvpRequired,
            options: [
              { id: "48", label: t("console.ops.schedule.newFlow.hoursBefore", { count: 48 }) },
              { id: "24", label: t("console.ops.schedule.newFlow.hoursBefore", { count: 24 }) },
              { id: "4", label: t("console.ops.schedule.newFlow.hoursBefore", { count: 4 }) },
              { id: "none", label: t("console.ops.schedule.newFlow.noReminder") },
            ],
          },
        ],
      },
      {
        id: "check",
        title: t("console.ops.schedule.newFlow.check"),
        description: t("console.ops.schedule.newFlow.checkHint"),
        render: (p) => <DraftCheck {...p} />,
        validate: (v): Record<string, string> => (v.blocked ? { blocked: v.blocked } : {}),
      },
    ],
  });
}

export function NewSessionRoute() {
  const t = useT();
  const [search] = useSearchParams();
  // A one-day board gives the flow its lists (teams, resources, coaches, season).
  const [range] = useState(() => ({
    from: new Date().toISOString(),
    to: new Date(Date.now() + 86_400_000).toISOString(),
  }));
  const board = useBoard(range);
  const staff = useAdminStaff();
  const command = useScheduleCommand<SessionCreateResult>();
  const settings = useEffectiveSettings("user");
  const length = settings.data?.entries.find(
    (e) => e.key === "coach.session.defaultMinutes",
  )?.value;
  const defaultMinutes = typeof length === "number" ? length : 90;
  const flow = useMemo(() => buildNewSessionFlow(t, defaultMinutes), [t, defaultMinutes]);
  // Without the board the flow has no lists to offer; say why instead of loading forever.
  if (board.isError) return <ErrorNote error={board.error} onRetry={() => void board.refetch()} />;
  // The staff list only widens the Coach step; without it (no permission) the teams' coaches still show.
  const data: FlowData | undefined = board.data
    ? {
        board: board.data,
        staff: (staff.data ?? []).map((r) => ({ id: r.staff.id, name: r.staff.displayName })),
        prefill: {
          start: search.get("start"),
          end: search.get("end"),
          resource: search.get("resource"),
          team: search.get("team"),
          kind: search.get("kind"),
        },
      }
    : undefined;

  return (
    <CreateFlow
      data={data}
      // A friendly's draft is kept apart from a training draft.
      draftScope={[search.get("kind"), search.get("start")].filter(Boolean).join(" ") || undefined}
      flow={flow}
      onSubmit={async (v) => {
        const draft = toDraft(v, board.data ? defaultTitle(t, v, board.data) : "");
        if (!draft) throw new Error(t("console.ops.schedule.newFlow.missingDraft"));
        const res = await command.mutateAsync({
          url: "schedule/sessions",
          method: "post",
          values: { ...draft, acknowledgeWarnings: true },
          meta: { idempotencyKey: v.idempotencyKey },
          successNotification: false,
          errorNotification: false,
        });
        const r = res.data as unknown as SessionCreateResult;
        notify.success(
          `${t("console.ops.schedule.newFlow.created", { count: r.eventIds.length })}${r.skipped ? ` · ${t("console.ops.schedule.newFlow.skippedForBreaks", { count: r.skipped })}` : ""}`,
        );
      }}
    />
  );
}
