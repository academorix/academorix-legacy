import {
  addLocalMinutes,
  applySeriesEdit,
  buildRRule,
  describeRecurrence,
  detectConflicts,
  expandSeries,
  isLocalDateTime,
  localMinutesBetween,
  previewMove,
  shortRecurrenceLabel,
  summarizeConflicts,
  utcToLocal,
  validateSeries,
  zonedWallToUtc,
  type Conflict,
  type EditScope,
  type Id,
  type Occurrence,
  type SessionSeries,
} from "@academorix/domain";
import { newPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { coded } from "#lib/errors";

import {
  EventRow,
  RosterRow,
  RsvpRow,
  SeriesRow,
  type Event,
  type Team,
} from "../../../database/entities/entities";
import {
  DAY,
  MINUTE,
  conflictWire,
  loadEngine,
  seriesOf,
  slotOf,
  venueLabel,
  type EngineContext,
} from "../services/model.service";
import type {
  DraftOccurrencePreviewWire,
  SessionDraftWire,
  SessionMovePreviewWire,
} from "./wire.function";

/*
 * The session write path, ported from the fixture adapter: draft previews, materialising a
 * series, moves / resizes / cancels with the three edit scopes. History is never rewritten —
 * only occurrences that start after `now` are touched.
 */

/** Serialises calendar writes within a tenant so two conflict checks can't both pass. */
export async function lockCalendar(em: EntityManager, tenantId: string): Promise<void> {
  await em.execute("select pg_advisory_xact_lock(hashtext(?))", [`scheduling:${tenantId}`]);
}

/** The window materialised ahead: the season's end, or 26 weeks. */
export function horizonEnd(eng: Pick<EngineContext, "calendar">, now: Date): Date {
  const cap = now.getTime() + 182 * DAY;
  const season = eng.calendar.season;
  const end = season
    ? zonedWallToUtc(`${season.endsOn}T23:59`, eng.calendar.timeZone).getTime()
    : cap;
  return new Date(Math.min(cap, end));
}

export interface NewEvent {
  team: Team;
  kind: string;
  title: string;
  start: Date;
  end: Date;
  resourceIds: readonly string[];
  coachStaffIds: readonly string[];
  seriesId: string | null;
  key: string | null;
  notes?: string | null;
  venue: string;
  fixtureId?: string | null;
  homeAway?: "home" | "away" | null;
}

/**
 * Inserts a session and a pending invitation for everyone on the team's roster. Every session
 * this service makes comes through here (a one-off, a series' occurrences, a series edit's new
 * occurrences, a fixture's match, the demo writer), so a session with no coach is refused here
 * (`scheduling_session_needs_a_coach`, ACA-2202). The history import writes past records itself
 * (`history-import.ts`).
 */
export async function addEvent(em: EntityManager, tenantId: string, n: NewEvent): Promise<Event> {
  requireACoach(n.coachStaffIds);
  const now = new Date();
  const e = em.create(EventRow, {
    id: newPublicId("event"),
    tenantId: tenantId as never,
    scopeId: n.team.scopeId,
    scopePath: n.team.scopePath,
    teamId: n.team.id as never,
    branchScopeId: n.team.branchScopeId ?? null,
    sportKey: n.team.sportKey,
    kind: n.kind,
    status: "scheduled",
    title: n.title,
    startsAt: n.start,
    endsAt: n.end,
    meetAt: null,
    sessionPlanId: null,
    lineupId: null,
    venue: n.venue,
    notes: n.notes ?? null,
    cancelReason: null,
    seriesId: (n.seriesId ?? null) as never,
    occurrenceKey: n.key,
    resourceIds: [...n.resourceIds],
    coachStaffIds: [...n.coachStaffIds],
    fixtureId: n.fixtureId ?? null,
    homeAway: n.homeAway ?? null,
    version: 1,
    lastChasedAt: null,
    createdAt: now,
    updatedAt: now,
  });
  const roster = await em.find(RosterRow, { teamId: n.team.id as never });
  for (const r of roster)
    em.create(RsvpRow, {
      eventId: e.id,
      athleteId: r.athleteId,
      tenantId: tenantId as never,
      scopeId: n.team.scopeId,
      scopePath: n.team.scopePath,
      status: "pending",
      note: null,
      respondedBy: null,
      respondedAt: null,
      version: 1,
    });
  return e;
}

function bump(e: Event) {
  e.version += 1;
  e.updatedAt = new Date();
}

// --- move preview -----------------------------------------------------------------------------

export interface MoveInput {
  eventId: string;
  start: string;
  end: string;
  resourceIds?: string[];
  coachStaffIds?: string[];
}

export function movePreview(
  e: Event,
  series: SessionSeries | null,
  input: MoveInput,
  eng: EngineContext,
  now: Date,
): SessionMovePreviewWire {
  if (Number.isNaN(Date.parse(input.start)) || Number.isNaN(Date.parse(input.end)))
    throw coded.invalidArgument(
      "scheduling_start_and_end_are_required",
      "start and end are required",
    );
  for (const r of input.resourceIds ?? [])
    if (!eng.resources.some((x) => x.id === r))
      throw coded.notFound("scheduling_resource_not_found", "resource not found");
  const extra: Conflict[] = [];
  if (e.status !== "scheduled")
    extra.push({ kind: "in_the_past", severity: "block", message: `This session is ${e.status}` });
  else if (e.startsAt.getTime() <= now.getTime())
    extra.push({
      kind: "in_the_past",
      severity: "block",
      message: "This session has started — past sessions aren't changed",
    });
  const p = previewMove(slotOf(e), input.start, input.end, eng.ctx, {
    ...(input.resourceIds ? { resourceIds: input.resourceIds as Id<"resource">[] } : {}),
    ...(input.coachStaffIds ? { coachStaffIds: input.coachStaffIds as Id<"staff">[] } : {}),
  });
  const summary = extra.length ? summarizeConflicts(p.candidate, [...extra, ...p.conflicts]) : p;
  return {
    eventId: e.id,
    start: summary.candidate.start,
    end: summary.candidate.end,
    resourceIds: [...summary.candidate.resourceIds],
    conflicts: summary.conflicts.map(conflictWire),
    blocked: summary.blocked,
    needsAcknowledgement: summary.needsAcknowledgement,
    reason: summary.reason,
    series: series
      ? {
          id: series.id,
          label: shortRecurrenceLabel(series.rrule) ?? "Repeats",
          scopes: ["this", "following", "all"],
          hasHistory: zonedWallToUtc(series.startLocal, series.timeZone).getTime() <= now.getTime(),
        }
      : null,
  };
}

// --- series rematerialisation -------------------------------------------------------------------

async function saveSeries(
  em: EntityManager,
  tenantId: string,
  s: SessionSeries,
  team: Team,
): Promise<void> {
  const row = await em.findOne(SeriesRow, { id: s.id as never });
  const now = new Date();
  if (row) {
    row.title = s.title;
    row.startLocal = s.startLocal;
    row.durationMinutes = s.durationMinutes;
    row.rrule = s.rrule;
    row.resourceIds = [...s.resourceIds];
    row.coachStaffIds = [...s.coachStaffIds];
    row.skipBreaks = s.skipBreaks;
    row.exceptions = { ...s.exceptions };
    row.rsvp = s.rsvp;
    row.version = s.version;
    row.updatedAt = now;
    return;
  }
  em.create(SeriesRow, {
    id: s.id as never,
    tenantId: tenantId as never,
    scopeId: team.scopeId,
    scopePath: team.scopePath,
    teamId: team.id as never,
    kind: s.kind,
    title: s.title,
    timeZone: s.timeZone,
    startLocal: s.startLocal,
    durationMinutes: s.durationMinutes,
    rrule: s.rrule,
    resourceIds: [...s.resourceIds],
    coachStaffIds: [...s.coachStaffIds],
    skipBreaks: s.skipBreaks,
    exceptions: { ...s.exceptions },
    rsvp: s.rsvp,
    version: s.version,
    createdAt: now,
    updatedAt: now,
  });
}

function applyOccurrence(e: Event, s: SessionSeries, o: Occurrence, eng: EngineContext) {
  e.startsAt = new Date(o.start);
  e.endsAt = new Date(o.end);
  e.title = s.title;
  e.seriesId = s.id as never;
  e.occurrenceKey = o.key;
  e.resourceIds = [...o.resourceIds];
  e.coachStaffIds = [...o.coachStaffIds];
  e.venue = venueLabel(o.resourceIds, eng.resources, e.venue);
  if (o.status === "scheduled") {
    e.status = "scheduled";
    e.cancelReason = null;
  } else {
    e.status = "cancelled";
    e.cancelReason = o.reason;
  }
  bump(e);
}

export interface ChangeSet {
  changed: Event[];
  created: Event[];
  cancelled: Event[];
}

/**
 * After a `following` / `all` edit: the old series' future sessions are matched to the
 * edited rule's occurrences (by series + key); matches move, new keys are created and
 * sessions left without an occurrence are cancelled with `removedReason`.
 */
async function rematerialize(
  em: EntityManager,
  tenantId: string,
  team: Team,
  before: SessionSeries,
  updated: SessionSeries,
  created: SessionSeries | null,
  delta: number,
  appliedScope: EditScope,
  removedReason: string,
  eng: EngineContext,
  now: Date,
  /**
   * The series an edit changes (the new half of a split, or the whole series): each of its
   * scheduled occurrences must keep a coach (ACA-2202). Null for a cancel, which never needs one.
   */
  edited: SessionSeries | null = null,
): Promise<ChangeSet> {
  const out: ChangeSet = { changed: [], created: [], cancelled: [] };
  const splitKey = created ? addLocalMinutes(created.startLocal, -delta) : null;
  const future = await em.find(EventRow, {
    seriesId: before.id as never,
    startsAt: { $gt: now },
  });
  const pending = new Map<string, Event>();
  for (const e of future) {
    if (!e.occurrenceKey) continue;
    let sid: string = before.id;
    let key = e.occurrenceKey;
    if (created && splitKey && key >= splitKey) {
      sid = created.id;
      key = addLocalMinutes(key, delta);
    } else if (!created && appliedScope === "all") key = addLocalMinutes(key, delta);
    pending.set(`${sid}|${key}`, e);
  }
  // Keys are unique per series: park moved rows' keys before reassigning them.
  for (const e of pending.values()) e.occurrenceKey = `~${e.id}`;
  await em.flush();
  const range = {
    from: now.toISOString(),
    to: horizonEnd(eng, now).toISOString(),
    calendar: eng.calendar.season ? { ...eng.calendar.season, breaks: eng.calendar.breaks } : null,
  };
  for (const s of created ? [updated, created] : [updated]) {
    await saveSeries(em, tenantId, s, team);
    for (const o of expandSeries(s, range)) {
      if (Date.parse(o.start) <= now.getTime()) continue;
      if (edited && s.id === edited.id && o.status === "scheduled") requireACoach(o.coachStaffIds);
      const k = `${s.id}|${o.key}`;
      const e = pending.get(k);
      pending.delete(k);
      if (e) {
        const wasCancelled = e.status === "cancelled";
        applyOccurrence(e, s, o, eng);
        // An occurrence cancelled earlier (scope "this") is not cancelled again by this edit.
        if (o.status === "scheduled") out.changed.push(e);
        else if (!wasCancelled) out.cancelled.push(e);
      } else if (o.status === "scheduled") {
        out.created.push(
          await addEvent(em, tenantId, {
            team,
            kind: s.kind,
            title: s.title,
            start: new Date(o.start),
            end: new Date(o.end),
            resourceIds: o.resourceIds,
            coachStaffIds: o.coachStaffIds,
            seriesId: s.id,
            key: o.key,
            venue: venueLabel(o.resourceIds, eng.resources, "To be confirmed"),
          }),
        );
      }
    }
  }
  for (const e of pending.values()) {
    // Keep a stable, unique key on the orphan (it no longer belongs to an occurrence).
    e.occurrenceKey = `~${e.id}`;
    if (e.status !== "cancelled") {
      e.status = "cancelled";
      e.cancelReason = removedReason;
      bump(e);
      out.cancelled.push(e);
    }
  }
  return out;
}

// --- move / cancel -------------------------------------------------------------------------------

export async function applyMove(
  em: EntityManager,
  tenantId: string,
  e: Event,
  team: Team,
  seriesRow: SessionSeries | null,
  p: SessionMovePreviewWire,
  input: MoveInput & { scope?: EditScope },
  eng: EngineContext,
  now: Date,
): Promise<{ appliedScope: EditScope } & ChangeSet> {
  const durationMinutes = Math.round((Date.parse(p.end) - Date.parse(p.start)) / MINUTE);
  const scope = input.scope ?? "this";
  const direct = (): { appliedScope: EditScope } & ChangeSet => {
    // A moved session keeps (or is given) a coach, also one saved before the rule (ACA-2202).
    requireACoach(input.coachStaffIds ?? e.coachStaffIds);
    e.startsAt = new Date(p.start);
    e.endsAt = new Date(p.end);
    e.resourceIds = [...p.resourceIds];
    if (input.coachStaffIds) e.coachStaffIds = [...input.coachStaffIds];
    e.venue = venueLabel(p.resourceIds, eng.resources, e.venue);
    bump(e);
    return { appliedScope: "this", changed: [e], created: [], cancelled: [] };
  };
  if (!seriesRow || !e.occurrenceKey) return direct();
  const startLocal = utcToLocal(p.start, seriesRow.timeZone);
  const r = applySeriesEdit(
    seriesRow,
    e.occurrenceKey,
    scope,
    {
      startLocal,
      durationMinutes,
      ...(input.resourceIds ? { resourceIds: input.resourceIds as Id<"resource">[] } : {}),
      ...(input.coachStaffIds ? { coachStaffIds: input.coachStaffIds as Id<"staff">[] } : {}),
    },
    { now, newSeriesId: newPublicId("series") },
  );
  if (!r.ok) throw coded.failedPrecondition("scheduling_failed_precondition", r.reason);
  if (r.appliedScope === "this") {
    await saveSeries(em, tenantId, r.updated, team);
    return direct();
  }
  const delta = localMinutesBetween(e.occurrenceKey, startLocal);
  const res = await rematerialize(
    em,
    tenantId,
    team,
    seriesRow,
    r.updated,
    r.created,
    delta,
    r.appliedScope,
    "Removed from the series",
    eng,
    now,
    r.created ?? r.updated,
  );
  return { appliedScope: r.appliedScope, ...res };
}

export async function applyCancel(
  em: EntityManager,
  tenantId: string,
  e: Event,
  team: Team,
  seriesRow: SessionSeries | null,
  scope: EditScope,
  reason: string,
  eng: EngineContext,
  now: Date,
): Promise<{ appliedScope: EditScope } & ChangeSet> {
  const cancelOne = () => {
    e.status = "cancelled";
    e.cancelReason = reason;
    bump(e);
  };
  if (!seriesRow || !e.occurrenceKey || scope === "this") {
    if (seriesRow && e.occurrenceKey) {
      const r = applySeriesEdit(
        seriesRow,
        e.occurrenceKey,
        "this",
        { cancel: { reason } },
        { now, newSeriesId: newPublicId("series") },
      );
      if (r.ok) await saveSeries(em, tenantId, r.updated, team);
    }
    cancelOne();
    return { appliedScope: "this", changed: [], created: [], cancelled: [e] };
  }
  const r = applySeriesEdit(
    seriesRow,
    e.occurrenceKey,
    scope,
    { cancel: { reason } },
    { now, newSeriesId: newPublicId("series") },
  );
  if (!r.ok) {
    // The first occurrence: "following" is the whole remaining series.
    const future = await em.find(EventRow, {
      seriesId: seriesRow.id as never,
      startsAt: { $gte: e.startsAt },
      status: "scheduled",
    });
    for (const x of future) {
      x.status = "cancelled";
      x.cancelReason = reason;
      bump(x);
    }
    return { appliedScope: scope, changed: [], created: [], cancelled: future };
  }
  const res = await rematerialize(
    em,
    tenantId,
    team,
    seriesRow,
    r.updated,
    r.created,
    0,
    r.appliedScope,
    reason,
    eng,
    now,
  );
  return { appliedScope: r.appliedScope, ...res };
}

// --- drafts ---------------------------------------------------------------------------------------

export interface DraftResult {
  invalid: string | null;
  recurrenceText: string | null;
  occurrences: DraftOccurrencePreviewWire[];
  series: SessionSeries | null;
}

export function draftSeries(
  d: SessionDraftWire,
  timeZone: string,
  seasonEnd: string | null,
): SessionSeries | null {
  if (!d.recurrence) return null;
  const rec = {
    ...d.recurrence,
    until: d.recurrence.until ?? (d.recurrence.count === null ? seasonEnd : null),
  };
  return {
    id: "ser_draft" as Id<"series">,
    teamId: d.teamId as Id<"team">,
    kind: d.kind,
    title: d.title.trim(),
    timeZone,
    startLocal: d.startLocal,
    durationMinutes: d.durationMinutes,
    rrule: buildRRule(rec),
    resourceIds: d.resourceIds as Id<"resource">[],
    coachStaffIds: d.coachStaffIds as Id<"staff">[],
    skipBreaks: d.skipBreaks,
    exceptions: {},
    rsvp: d.rsvp,
    version: 1,
  };
}

export function draftPreview(
  d: SessionDraftWire,
  team: Team | undefined,
  eng: EngineContext,
  now: Date,
): DraftResult {
  const tz = eng.calendar.timeZone;
  const invalid = (() => {
    if (!team || team.status !== "active") return "Pick an active team";
    if (!d.title.trim()) return "A session needs a title";
    if (!isLocalDateTime(d.startLocal)) return "Pick a start date and time";
    if (d.resourceIds.some((r) => !eng.resources.some((x) => x.id === r)))
      return "Unknown venue or resource";
    if (d.recurrence?.frequency === "weekly" && d.recurrence.weekdays.length === 0)
      return "Pick at least one day";
    const s = draftSeries(d, tz, eng.calendar.season?.endsOn ?? null);
    if (s) return validateSeries(s);
    if (d.durationMinutes < 5 || d.durationMinutes > 720)
      return "Sessions last between 5 minutes and 12 hours";
    return null;
  })();
  if (invalid || !team) return { invalid, recurrenceText: null, occurrences: [], series: null };
  const s = draftSeries(d, tz, eng.calendar.season?.endsOn ?? null);
  const calendar = eng.calendar.season
    ? { ...eng.calendar.season, breaks: eng.calendar.breaks }
    : null;
  const occ = s
    ? expandSeries(s, {
        from: zonedWallToUtc(d.startLocal, tz).toISOString(),
        to: horizonEnd(eng, now).toISOString(),
        calendar,
      }).slice(0, 200)
    : [
        (() => {
          const start = zonedWallToUtc(d.startLocal, tz);
          return {
            startLocal: d.startLocal,
            start: start.toISOString(),
            end: new Date(start.getTime() + d.durationMinutes * MINUTE).toISOString(),
            status: "scheduled" as const,
            reason: null,
          };
        })(),
      ];
  const occurrences: DraftOccurrencePreviewWire[] = occ
    .filter((o) => o.status !== "cancelled")
    .map((o) => ({
      startLocal: o.startLocal,
      start: o.start,
      end: o.end,
      status: o.status === "skipped" ? "skipped" : "scheduled",
      reason: o.reason,
      conflicts:
        o.status === "scheduled"
          ? detectConflicts(
              {
                id: `draft@${o.startLocal}`,
                title: d.title,
                teamId: d.teamId as Id<"team">,
                start: o.start,
                end: o.end,
                resourceIds: d.resourceIds as Id<"resource">[],
                coachStaffIds: d.coachStaffIds as Id<"staff">[],
              },
              eng.ctx,
            ).map(conflictWire)
          : [],
    }));
  return {
    invalid: null,
    recurrenceText: s ? describeRecurrence(s.rrule) : null,
    occurrences,
    series: s,
  };
}

/** The engine around a draft's first ~26 weeks. */
export async function draftEngine(em: EntityManager, tenantId: string, now: Date) {
  return loadEngine(em, tenantId, now, new Date(now.getTime() + 190 * DAY), { now });
}

export { seriesOf };

// --- session coaches (ACA-2202) -------------------------------------------------------------------

/** No session is saved without a coach: on duty means assigned to the session (ACA-2202). */
export const NO_COACH_MESSAGE = "Assign at least one coach to the session";

export function requireACoach(coachStaffIds: readonly string[] | undefined): void {
  if (!coachStaffIds?.length)
    throw coded.invalidArgument("scheduling_session_needs_a_coach", NO_COACH_MESSAGE);
}

/** A session's coach list after the team's coaches went from `before` to `after`. */
export function followedCoaches(
  current: readonly string[],
  before: readonly string[],
  after: readonly string[],
): string[] {
  const removed = new Set(before.filter((id) => !after.includes(id)));
  const added = after.filter((id) => !before.includes(id));
  const kept = current.filter((id) => !removed.has(id));
  const next = [...kept, ...added.filter((id) => !kept.includes(id))];
  // Never leave a session with nobody on it while the team has coaches.
  return next.length ? next : [...after];
}

/**
 * A change to a team's coaches reaches the team's FUTURE sessions (and the series that make
 * more of them): a coach who left is taken off, a new coach is put on (ACA-2202). Sessions that
 * have started are history and keep their coaches; a late cover is `assignSessionCoach`.
 * Returns the sessions it changed.
 */
export async function followTeamCoaches(
  em: EntityManager,
  teamId: string,
  before: readonly string[],
  after: readonly string[],
  now: Date,
): Promise<Event[]> {
  const same = before.length === after.length && before.every((id) => after.includes(id));
  if (same) return [];
  const changed: Event[] = [];
  const future = await em.find(EventRow, {
    teamId: teamId as never,
    status: "scheduled",
    startsAt: { $gt: now },
  });
  for (const e of future) {
    const next = followedCoaches(e.coachStaffIds, before, after);
    if (next.length === e.coachStaffIds.length && next.every((id, i) => e.coachStaffIds[i] === id))
      continue;
    e.coachStaffIds = next;
    bump(e);
    changed.push(e);
  }
  for (const s of await em.find(SeriesRow, { teamId: teamId as never })) {
    const next = followedCoaches(s.coachStaffIds, before, after);
    if (next.length === s.coachStaffIds.length && next.every((id, i) => s.coachStaffIds[i] === id))
      continue;
    s.coachStaffIds = next;
    s.version += 1;
    s.updatedAt = now;
  }
  return changed;
}
