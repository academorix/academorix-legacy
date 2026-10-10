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
import { Checkbox, CheckboxGroup, Description, Label } from "@heroui/react";
import { notify } from "@/components/platform/notify";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router";

import { CreateFlow } from "../flows/create-flow";
import { defineCreateFlow, type StepRenderProps } from "../flows/types";
import { isBranch } from "../tenancy/scope-picker";
import { ErrorNote, RowsSkeleton } from "../ui";
import { useBoard, useDraftPreview, useScheduleCommand } from "./data";
import { ConflictList } from "./move-dialog";
import { formatClockRange, formatDay } from "./time";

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
  prefill: {
    start: string | null;
    end: string | null;
    resource: string | null;
    team: string | null;
    /** `match` from Schedule › Matches ("Add friendly"). */
    kind: string | null;
  };
}

const KIND_OPTIONS: { id: EventKind; label: string }[] = [
  { id: "training", label: "Training" },
  { id: "match", label: "Match / fixture" },
  { id: "trial", label: "Trial" },
  { id: "private_session", label: "Private session" },
];
const DAY_NAMES: Record<WeekdayCode, string> = {
  MO: "Mon",
  TU: "Tue",
  WE: "Wed",
  TH: "Thu",
  FR: "Fri",
  SA: "Sat",
  SU: "Sun",
};
const TIMES = Array.from({ length: (22 - 6) * 4 + 1 }, (_, i) => {
  const m = 6 * 60 + i * 15;
  const t = `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  return { id: t, label: t };
});

function weekdayOf(date: string): WeekdayCode {
  const d = new Date(`${date}T12:00:00Z`).getUTCDay();
  return (["SU", "MO", "TU", "WE", "TH", "FR", "SA"] as const)[d]!;
}

export function toDraft(v: NewSessionValues): SessionDraft | null {
  if (!v.teamId || !v.date || !v.time) return null;
  return {
    teamId: v.teamId as Id<"team">,
    kind: v.kind,
    title: v.title.trim(),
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
  if (values.repeat !== "weekly") return null;
  return (
    <CheckboxGroup
      className="mt-2"
      value={values.weekdays}
      onChange={(v) => set("weekdays", v as WeekdayCode[])}
    >
      <Label>On</Label>
      <div className="flex flex-wrap gap-3">
        {WEEKDAY_CODES.map((d) => (
          <Checkbox key={d} value={d}>
            <Checkbox.Control>
              <Checkbox.Indicator />
            </Checkbox.Control>
            <Checkbox.Content>
              <Label>{DAY_NAMES[d]}</Label>
            </Checkbox.Content>
          </Checkbox>
        ))}
      </div>
      <Description>Term breaks and holidays come from the season calendar.</Description>
    </CheckboxGroup>
  );
}

function DraftCheck({ values, set, data }: StepRenderProps<NewSessionValues, FlowData>) {
  const draft = useMemo(() => toDraft(values), [values]);
  const preview = useDraftPreview(draft);
  const p = preview.data;
  useEffect(() => {
    if (!p) return;
    const msg =
      p.invalid ??
      (p.blocked
        ? `${p.blocked} session${p.blocked === 1 ? "" : "s"} can't be booked — change the time, venue or coach`
        : p.scheduled === 0
          ? "No sessions fall inside the season"
          : null);
    if (msg !== values.blocked) set("blocked", msg);
  }, [p, set, values.blocked]);
  const tz = data.board.timeZone;
  if (preview.isError)
    return <ErrorNote error={preview.error} onRetry={() => void preview.refetch()} />;
  if (!p) return <RowsSkeleton label="Checking every session" rows={4} />;
  if (p.invalid) return <p className="text-sm text-danger">{p.invalid}</p>;
  return (
    <div className="space-y-3">
      <p className="text-sm">
        {p.recurrenceText ? <>{p.recurrenceText}. </> : null}
        <strong className="type-data">{p.scheduled}</strong> session{p.scheduled === 1 ? "" : "s"}
        {p.skipped ? <>, {p.skipped} skipped (breaks / outside the season)</> : null}
        {p.blocked ? <span className="text-danger">, {p.blocked} blocked</span> : null}
        {p.warned ? <span className="text-warning">, {p.warned} with warnings</span> : null}.
      </p>
      <ol
        className="max-h-[46vh] divide-y divide-separator overflow-auto rounded-lg border border-separator"
        aria-label="Sessions to create"
      >
        {p.occurrences.map((o) => (
          <li key={o.startLocal} className="space-y-1.5 px-3 py-2 text-sm">
            <div className={o.status === "skipped" ? "text-muted line-through" : ""}>
              <span className="type-data">
                {formatDay(o.start, tz)} · {formatClockRange(o.start, o.end, tz)}
              </span>
              {o.status === "skipped" ? (
                <span className="ms-2 text-xs no-underline">Skipped — {o.reason}</span>
              ) : null}
            </div>
            <ConflictList conflicts={o.conflicts} />
          </li>
        ))}
      </ol>
    </div>
  );
}

export function buildNewSessionFlow() {
  return defineCreateFlow<NewSessionValues, FlowData>({
    id: "m5.new-session",
    resource: "events",
    tier: "focus",
    module: "M5",
    title: "New session",
    description: "One-off or repeating — checked against venues, coaches, the season and breaks.",
    submitLabel: "Create sessions",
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
          : 90;
      const res = prefill.resource
        ? board.resources.find((r) => r.id === prefill.resource)
        : undefined;
      const team = prefill.team ? board.teams.find((t) => t.id === prefill.team) : undefined;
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
        time: TIMES.some((t) => t.id === startLocal.slice(11)) ? startLocal.slice(11) : "17:00",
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
        title: "Team",
        fields: ({ board }, v) => [
          {
            name: "branchScopeId",
            label: "Branch",
            kind: "scope",
            wide: true,
            allow: isBranch,
            description: "Narrows the teams below.",
          },
          {
            name: "teamId",
            label: "Team",
            kind: "select",
            required: true,
            wide: true,
            options: board.teams
              .filter((t) => !v.branchScopeId || t.branchScopeId === v.branchScopeId)
              .map((t) => ({
                id: t.id,
                label: `${t.name} · ${board.branches.find((b) => b.scopeId === t.branchScopeId)?.name ?? ""} · ${t.rosterSize} athletes`,
              })),
          },
        ],
      },
      {
        id: "type",
        title: "Type",
        fields: () => [
          {
            name: "kind",
            label: "Session type",
            kind: "select",
            required: true,
            options: KIND_OPTIONS,
          },
          {
            name: "title",
            label: "Title",
            kind: "text",
            required: true,
            placeholder: "U10 technical training",
            description: "Families see this in the app and their calendar.",
          },
          {
            name: "notes",
            label: "Notes for families",
            kind: "textarea",
            wide: true,
            placeholder: "Bring shin pads and water",
          },
        ],
      },
      {
        id: "venue",
        title: "Venue",
        description:
          "Where it happens — a pitch, court, pool or lane. Booking a whole venue books everything in it.",
        fields: ({ board }, v) => {
          const team = board.teams.find((t) => t.id === v.teamId);
          return [
            {
              name: "resourceIds",
              label: "Venue / resource",
              kind: "multiselect",
              wide: true,
              description: "Leave empty for away fixtures.",
              options: board.resources
                .filter(
                  (r) => r.kind !== "coach" && (!team || r.branchScopeId === team.branchScopeId),
                )
                .map((r) => ({
                  id: r.id,
                  label: `${r.name}${r.capacity ? ` · holds ${r.capacity}` : ""}${r.kind === "venue" ? " · whole venue" : ""}`,
                })),
            },
          ];
        },
      },
      {
        id: "coach",
        title: "Coach",
        fields: ({ board }, v) => {
          const team = board.teams.find((t) => t.id === v.teamId);
          return [
            {
              name: "coachStaffIds",
              label: "Coaches",
              kind: "multiselect",
              wide: true,
              description:
                "Their synced calendars are checked for free/busy (never event details).",
              options: board.coaches
                .filter((c) => !team || c.sports.includes(team.sportKey))
                .map((c) => ({
                  id: c.staffId,
                  label: `${c.name}${c.syncsFreeBusy ? " · calendar synced" : ""}`,
                })),
            },
          ];
        },
      },
      {
        id: "when",
        title: "When & repeat",
        fields: () => [
          { name: "date", label: "First session", kind: "date", required: true },
          { name: "time", label: "Starts", kind: "select", required: true, options: TIMES },
          {
            name: "durationMinutes",
            label: "Length (minutes)",
            kind: "number",
            min: 15,
            max: 720,
            required: true,
          },
          {
            name: "repeat",
            label: "Repeats",
            kind: "select",
            required: true,
            options: [
              { id: "none", label: "Doesn't repeat" },
              { id: "weekly", label: "Weekly" },
              { id: "daily", label: "Daily" },
              { id: "monthly", label: "Monthly" },
            ],
          },
          {
            name: "interval",
            label: "Every",
            kind: "number",
            min: 1,
            max: 52,
            description: "1 = every week / day / month",
            hidden: (v) => v.repeat === "none",
          },
          {
            name: "endMode",
            label: "Ends",
            kind: "select",
            options: [
              { id: "season", label: "When the season ends" },
              { id: "until", label: "On a date" },
              { id: "count", label: "After a number of sessions" },
            ],
            hidden: (v) => v.repeat === "none",
          },
          {
            name: "until",
            label: "Last date",
            kind: "date",
            hidden: (v) => v.repeat === "none" || v.endMode !== "until",
            required: true,
          },
          {
            name: "count",
            label: "Sessions",
            kind: "number",
            min: 1,
            max: 260,
            hidden: (v) => v.repeat === "none" || v.endMode !== "count",
            required: true,
          },
          {
            name: "skipBreaks",
            label: "Skip term breaks and holidays",
            kind: "switch",
            hidden: (v) => v.repeat === "none",
          },
        ],
        render: (p) => <WeekdayPicker {...p} />,
        validate: (v): Record<string, string> => {
          const e: Record<string, string> = {};
          if (v.repeat === "weekly" && v.weekdays.length === 0)
            e.weekdays = "Pick at least one day";
          if (v.endMode === "until" && v.until && v.until < v.date)
            e.until = "The last date must be after the first session";
          return e;
        },
        summarize: (v) =>
          v.repeat === "weekly"
            ? [{ label: "On", value: v.weekdays.map((d) => DAY_NAMES[d]).join(", ") }]
            : [],
      },
      {
        id: "rsvp",
        title: "RSVP",
        description: "How families confirm. Invitations follow these settings for every session.",
        fields: () => [
          { name: "rsvpRequired", label: "Ask families to confirm", kind: "switch", wide: true },
          {
            name: "opensDaysBefore",
            label: "Invite (days before)",
            kind: "number",
            min: 0,
            max: 60,
            hidden: (v) => !v.rsvpRequired,
          },
          {
            name: "closesHoursBefore",
            label: "Replies close (hours before)",
            kind: "number",
            min: 0,
            max: 72,
            hidden: (v) => !v.rsvpRequired,
          },
          {
            name: "reminder",
            label: "Remind non-responders",
            kind: "select",
            hidden: (v) => !v.rsvpRequired,
            options: [
              { id: "48", label: "48 hours before" },
              { id: "24", label: "24 hours before" },
              { id: "4", label: "4 hours before" },
              { id: "none", label: "Don't remind" },
            ],
          },
        ],
      },
      {
        id: "check",
        title: "Check",
        description: "Every session, checked against venues, coaches, the season and breaks.",
        render: (p) => <DraftCheck {...p} />,
        validate: (v): Record<string, string> => (v.blocked ? { blocked: v.blocked } : {}),
      },
    ],
  });
}

export function NewSessionRoute() {
  const [search] = useSearchParams();
  // A one-day board gives the flow its lists (teams, resources, coaches, season).
  const [range] = useState(() => ({
    from: new Date().toISOString(),
    to: new Date(Date.now() + 86_400_000).toISOString(),
  }));
  const board = useBoard(range);
  const command = useScheduleCommand<SessionCreateResult>();
  const flow = useMemo(buildNewSessionFlow, []);
  // Without the board the flow has no lists to offer; say why instead of loading forever.
  if (board.isError) return <ErrorNote error={board.error} onRetry={() => void board.refetch()} />;
  const data: FlowData | undefined = board.data
    ? {
        board: board.data,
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
        const draft = toDraft(v);
        if (!draft) throw new Error("Pick a team, a date and a time");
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
          `${r.eventIds.length} session${r.eventIds.length === 1 ? "" : "s"} created${r.skipped ? ` · ${r.skipped} skipped for breaks` : ""}`,
        );
      }}
    />
  );
}
