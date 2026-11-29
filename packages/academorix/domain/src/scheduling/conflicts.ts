/**
 * The conflict engine: why a session can't (or shouldn't) happen where and when
 * it is placed. Pure — the console runs it live while dragging (`previewMove`),
 * the API runs it again before committing.
 *
 * Severity:
 * - `block` — the write is refused (double-booked space or coach, outside the
 *   season, a closed day, over a shared resource's capacity, into the past).
 * - `warn`  — allowed after the user acknowledges it (athletes also in another
 *   session, a term break, a coach's synced calendar says busy, a ratio warning).
 */
import type { Id, Iso, IsoDate } from "../core/ids";
import type { FreeBusyBlock } from "./availability";
import { busyOverlapping, isCalendarBusy } from "./availability";
import {
  breakOn,
  describeResource,
  resourcesOverlap,
  type CalendarBreak,
  type SchedulingResource,
} from "./resources";
import { formatRange, localDateOf } from "./timezone";

export type ConflictKind =
  | "invalid_time"
  | "in_the_past"
  | "venue_double_booked"
  | "coach_double_booked"
  | "athlete_double_booked"
  | "capacity"
  | "outside_season"
  | "term_break"
  | "coach_unavailable"
  | "ratio";

export type ConflictSeverity = "block" | "warn";

export interface Conflict {
  kind: ConflictKind;
  severity: ConflictSeverity;
  /** One sentence, safe to show to any console role. */
  message: string;
  /** The other session involved, if any. */
  withSlotId?: string;
  resourceId?: Id<"resource">;
  staffId?: Id<"staff">;
  /** Athletes involved (ids only — names are resolved by the screen for roles that may see them). */
  athleteIds?: readonly Id<"athlete">[];
}

/** Anything that occupies time on the calendar: a materialised event or a draft occurrence. */
export interface ScheduleSlot {
  id: string;
  title: string;
  teamId: Id<"team">;
  start: Iso;
  end: Iso;
  resourceIds: readonly Id<"resource">[];
  coachStaffIds: readonly Id<"staff">[];
  status?: "scheduled" | "cancelled" | "completed" | "skipped";
}

/** A pluggable rule (e.g. the safety module's coach-to-athlete ratio). */
export type ConflictCheck = (
  slot: ScheduleSlot,
  ctx: ConflictContext,
) => Conflict | readonly Conflict[] | null;

export interface ConflictContext {
  /** Everything else on the calendar (the slot itself is ignored by id). */
  slots: readonly ScheduleSlot[];
  resources: readonly SchedulingResource[];
  /** teamId → athlete ids on its active roster. */
  rosters: Readonly<Record<string, readonly Id<"athlete">[]>>;
  staffNames?: Readonly<Record<string, string>>;
  timeZone: string;
  season?: { name: string; startsOn: IsoDate; endsOn: IsoDate } | null;
  breaks?: readonly CalendarBreak[];
  /** Synced free/busy (never event titles). */
  busy?: readonly FreeBusyBlock[];
  now?: Date;
  checks?: readonly ConflictCheck[];
}

const overlaps = (a: { start: Iso; end: Iso }, b: { start: Iso; end: Iso }) =>
  a.start < b.end && b.start < a.end;

const isLive = (s: ScheduleSlot) => s.status !== "cancelled" && s.status !== "skipped";

const staffName = (ctx: ConflictContext, id: string) => ctx.staffNames?.[id] ?? "The coach";

/** Every conflict for `slot` against the context, blocking ones first. */
export function detectConflicts(slot: ScheduleSlot, ctx: ConflictContext): Conflict[] {
  const out: Conflict[] = [];
  const tz = ctx.timeZone;

  if (!(slot.start < slot.end)) {
    return [
      { kind: "invalid_time", severity: "block", message: "A session must end after it starts" },
    ];
  }
  if (ctx.now && new Date(slot.start) < ctx.now)
    out.push({
      kind: "in_the_past",
      severity: "block",
      message: "Sessions can't be placed in the past — history isn't rewritten",
    });

  const date = localDateOf(slot.start, tz);
  if (ctx.season && (date < ctx.season.startsOn || date > ctx.season.endsOn))
    out.push({
      kind: "outside_season",
      severity: "block",
      message: `${date} is outside ${ctx.season.name} (${ctx.season.startsOn} – ${ctx.season.endsOn})`,
    });
  const brk = ctx.breaks ? breakOn(date, ctx.breaks) : null;
  if (brk)
    out.push({
      kind: "term_break",
      severity: brk.closed ? "block" : "warn",
      message: brk.closed ? `The academy is closed — ${brk.name}` : `Falls in ${brk.name}`,
    });

  const others = ctx.slots.filter((s) => s.id !== slot.id && isLive(s) && overlaps(s, slot));
  const roster = ctx.rosters[slot.teamId] ?? [];

  // Space: exclusive resources double-book; shared ones fill up to capacity.
  for (const rid of slot.resourceIds) {
    const res = ctx.resources.find((r) => r.id === rid);
    if (!res || res.kind === "coach") continue;
    const label = describeResource(res, ctx.resources);
    const clashing = others.filter((o) =>
      o.resourceIds.some((x) => resourcesOverlap(x, rid, ctx.resources)),
    );
    if (res.shared) {
      const used = clashing.reduce((n, o) => n + (ctx.rosters[o.teamId]?.length ?? 0), 0);
      if (res.capacity !== null && used + roster.length > res.capacity)
        out.push({
          kind: "capacity",
          severity: "block",
          resourceId: rid,
          message: `${label} holds ${res.capacity}; ${used} already booked + ${roster.length} would be ${used + roster.length}`,
        });
    } else {
      for (const o of clashing)
        out.push({
          kind: "venue_double_booked",
          severity: "block",
          resourceId: rid,
          withSlotId: o.id,
          message: `${label} is booked ${formatRange(o.start, o.end, tz)} by ${o.title}`,
        });
      if (res.capacity !== null && roster.length > res.capacity)
        out.push({
          kind: "capacity",
          severity: "warn",
          resourceId: rid,
          message: `${label} holds ${res.capacity}; the roster has ${roster.length}`,
        });
    }
  }

  // Coaches can't be in two places.
  for (const sid of slot.coachStaffIds) {
    for (const o of others.filter((x) => x.coachStaffIds.includes(sid)))
      out.push({
        kind: "coach_double_booked",
        severity: "block",
        staffId: sid,
        withSlotId: o.id,
        message: `${staffName(ctx, sid)} is coaching ${o.title} ${formatRange(o.start, o.end, tz)}`,
      });
    const busy = ctx.busy ? busyOverlapping(sid, slot.start, slot.end, ctx.busy) : [];
    if (busy[0])
      out.push({
        kind: "coach_unavailable",
        severity: "warn",
        staffId: sid,
        message: isCalendarBusy(busy[0])
          ? `${staffName(ctx, sid)}'s calendar shows busy ${formatRange(busy[0].start, busy[0].end, tz)}`
          : `${staffName(ctx, sid)} is away ${formatRange(busy[0].start, busy[0].end, tz)}`,
      });
  }

  // Athletes in two teams at once.
  if (roster.length) {
    const mine = new Set(roster);
    for (const o of others) {
      if (o.teamId === slot.teamId) continue;
      const shared = (ctx.rosters[o.teamId] ?? []).filter((a) => mine.has(a));
      if (shared.length)
        out.push({
          kind: "athlete_double_booked",
          severity: "warn",
          withSlotId: o.id,
          athleteIds: shared,
          message: `${shared.length} athlete${shared.length === 1 ? " is" : "s are"} also in ${o.title} ${formatRange(o.start, o.end, tz)}`,
        });
    }
  }

  for (const check of ctx.checks ?? []) {
    const r = check(slot, ctx);
    if (r) out.push(...(Array.isArray(r) ? r : [r as Conflict]));
  }

  return out.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === "block" ? -1 : 1));
}

export interface MovePreview {
  /** The slot as it would be after the move. */
  candidate: ScheduleSlot;
  conflicts: Conflict[];
  /** Any `block` conflict — the move is refused. */
  blocked: boolean;
  /** Only warnings — the move needs an acknowledgement. */
  needsAcknowledgement: boolean;
  /** The first reason, for a drop-target tooltip. */
  reason: string | null;
}

export function summarizeConflicts(candidate: ScheduleSlot, conflicts: Conflict[]): MovePreview {
  const blocked = conflicts.some((c) => c.severity === "block");
  return {
    candidate,
    conflicts,
    blocked,
    needsAcknowledgement: !blocked && conflicts.length > 0,
    reason: conflicts[0]?.message ?? null,
  };
}

/**
 * What would happen if `slot` moved to [newStart, newEnd) (optionally onto other
 * resources / coaches). No writes.
 */
export function previewMove(
  slot: ScheduleSlot,
  newStart: Iso,
  newEnd: Iso,
  ctx: ConflictContext,
  change: { resourceIds?: readonly Id<"resource">[]; coachStaffIds?: readonly Id<"staff">[] } = {},
): MovePreview {
  const candidate: ScheduleSlot = {
    ...slot,
    start: new Date(newStart).toISOString(),
    end: new Date(newEnd).toISOString(),
    resourceIds: change.resourceIds ?? slot.resourceIds,
    coachStaffIds: change.coachStaffIds ?? slot.coachStaffIds,
  };
  return summarizeConflicts(candidate, detectConflicts(candidate, ctx));
}

/**
 * Conflicts for every live slot on a board, keyed by slot id — the coach banner
 * and the Agenda's warning badges. Sorted sweep, so dense weeks stay cheap.
 */
export function detectAllConflicts(
  slots: readonly ScheduleSlot[],
  ctx: Omit<ConflictContext, "slots" | "now">,
): Map<string, Conflict[]> {
  const live = slots.filter(isLive).sort((a, b) => a.start.localeCompare(b.start));
  const out = new Map<string, Conflict[]>();
  for (let i = 0; i < live.length; i++) {
    const s = live[i]!;
    const near: ScheduleSlot[] = [];
    for (let j = i - 1; j >= 0 && near.length < 200; j--)
      if (live[j]!.end > s.start) near.push(live[j]!);
    for (let j = i + 1; j < live.length && live[j]!.start < s.end; j++) near.push(live[j]!);
    const c = detectConflicts(s, { ...ctx, slots: near });
    if (c.length) out.set(s.id, c);
  }
  return out;
}

// --- ratio (owned by safety; consumed through this interface) -----------------------

/**
 * The safety module's supervision-ratio rule, as scheduling sees it. Safety owns
 * the rule data (`RatioRule`); scheduling only asks the question.
 */
export interface RatioGuard {
  evaluate(input: {
    teamId: Id<"team">;
    athleteCount: number;
    coachCount: number;
  }): { severity: ConflictSeverity; message: string } | null;
}

/** Adapts a {@link RatioGuard} into a pluggable conflict check. */
export function ratioCheck(guard: RatioGuard): ConflictCheck {
  return (slot, ctx) => {
    const r = guard.evaluate({
      teamId: slot.teamId,
      athleteCount: ctx.rosters[slot.teamId]?.length ?? 0,
      coachCount: slot.coachStaffIds.length,
    });
    return r ? { kind: "ratio", severity: r.severity, message: r.message } : null;
  };
}

/**
 * A simple max-athletes-per-coach guard — a test double. Production wiring uses safety's
 * `safetyRatioGuard` (its `RatioRule`s through `checkRatio`).
 */
export function simpleRatioGuard(maxPerCoach: number): RatioGuard {
  return {
    evaluate({ athleteCount, coachCount }) {
      if (athleteCount === 0) return null;
      if (coachCount === 0)
        return { severity: "block", message: "A session with athletes needs at least one coach" };
      const need = Math.ceil(athleteCount / maxPerCoach);
      return need > coachCount
        ? {
            severity: "warn",
            message: `${athleteCount} athletes need ${need} coaches at 1:${maxPerCoach} — ${coachCount} assigned`,
          }
        : null;
    },
  };
}
