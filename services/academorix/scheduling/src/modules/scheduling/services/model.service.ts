import {
  DEFAULT_RATIO_RULES,
  describeRecurrence,
  describeResource,
  safetyRatioGuard,
  ratioCheck,
  shortRecurrenceLabel,
  summarizeRsvps,
  type CalendarBreak,
  type ConflictContext,
  type FreeBusyBlock,
  type Id,
  type ScheduleSlot,
  type SchedulingResource,
  type SessionSeries,
} from "@academorix/domain";
import type { EntityManager } from "@mikro-orm/postgresql";

import type { AuthData } from "#lib/auth-data";
import {
  BusyRow,
  EventRow,
  FacilitySlotRow,
  PersonLinkRow,
  RatioRulesRow,
  ResourceRow,
  RosterRow,
  RsvpRow,
  SeriesRow,
  TeamRow,
  type Event,
  type Resource,
  type Series,
  type Team,
} from "../../../database/entities/entities";
import { DEFAULT_CALENDAR_TIME_ZONE } from "../functions/settings-definitions.function";
import { readCalendarSettings } from "../listeners/settings-read.listener";
import type {
  ConflictWire,
  ResourceWire,
  RsvpWire,
  ScheduledEventWire,
  SeasonCalendarWire,
  TeamRefWire,
  CoachWire,
} from "../functions/wire.function";

export const MINUTE = 60_000;
export const DAY = 86_400_000;
export const DEFAULT_TIME_ZONE = DEFAULT_CALENDAR_TIME_ZONE;

// --- row → domain / wire ---------------------------------------------------------------------

export function resourceOf(r: Resource): SchedulingResource {
  return {
    id: r.id as Id<"resource">,
    kind: r.kind as SchedulingResource["kind"],
    name: r.name,
    branchScopeId: r.scopeId as Id<"scope">,
    parentId: (r.parentId ?? null) as Id<"resource"> | null,
    capacity: r.capacity ?? null,
    shared: r.shared,
    staffId: (r.staffId ?? null) as Id<"staff"> | null,
    sportKeys: [...r.sportKeys] as SchedulingResource["sportKeys"],
    order: r.sortOrder,
    location: r.location ?? null,
  };
}

export function resourceWire(r: SchedulingResource): ResourceWire {
  return {
    id: r.id,
    kind: r.kind,
    name: r.name,
    branchScopeId: r.branchScopeId,
    parentId: r.parentId,
    capacity: r.capacity,
    shared: r.shared,
    staffId: r.staffId,
    sportKeys: [...r.sportKeys],
    order: r.order,
    location: r.location ?? null,
  };
}

export function seriesOf(s: Series): SessionSeries {
  return {
    id: s.id as Id<"series">,
    teamId: s.teamId as Id<"team">,
    kind: s.kind as SessionSeries["kind"],
    title: s.title,
    timeZone: s.timeZone,
    startLocal: s.startLocal,
    durationMinutes: s.durationMinutes,
    rrule: s.rrule,
    resourceIds: [...s.resourceIds] as Id<"resource">[],
    coachStaffIds: [...s.coachStaffIds] as Id<"staff">[],
    skipBreaks: s.skipBreaks,
    exceptions: { ...s.exceptions },
    rsvp: s.rsvp,
    version: s.version,
  };
}

export function slotOf(e: Event): ScheduleSlot {
  return {
    id: e.id,
    title: e.title,
    teamId: e.teamId as Id<"team">,
    start: e.startsAt.toISOString(),
    end: e.endsAt.toISOString(),
    resourceIds: [...e.resourceIds] as Id<"resource">[],
    coachStaffIds: [...e.coachStaffIds] as Id<"staff">[],
    status: e.status as ScheduleSlot["status"],
  };
}

export function eventWire(e: Event): ScheduledEventWire {
  return {
    id: e.id,
    kind: e.kind,
    status: e.status,
    teamId: e.teamId,
    branchScopeId: e.branchScopeId ?? e.scopeId,
    sportKey: e.sportKey,
    title: e.title,
    startsAt: e.startsAt.toISOString(),
    endsAt: e.endsAt.toISOString(),
    meetAt: e.meetAt?.toISOString() ?? null,
    venue: e.venue,
    opponent: null,
    homeAway: null,
    notes: e.notes ?? null,
    cancelReason: e.cancelReason ?? null,
    result: null,
    sessionPlanId: e.sessionPlanId ?? null,
    lineupId: e.lineupId ?? null,
  };
}

export function rsvpWire(r: {
  eventId: string;
  athleteId: string;
  status: string;
  note?: string | null;
  respondedBy?: string | null;
  respondedAt?: Date | null;
  version: number;
}): RsvpWire {
  return {
    eventId: r.eventId,
    athleteId: r.athleteId,
    status: r.status,
    note: r.note ?? null,
    respondedBy: r.respondedBy ?? null,
    respondedAt: r.respondedAt?.toISOString() ?? null,
    version: r.version,
  };
}

export const teamRef = (t: Team): TeamRefWire => ({
  id: t.id,
  name: t.name,
  sportKey: t.sportKey,
  ageGroup: t.ageGroup ?? "",
  level: t.level ?? "",
});

/** A team's coaches as the apps' `Staff & { role }` (head coach first). */
export const teamCoaches = (t: Team | undefined): CoachWire[] =>
  (t?.coaches ?? []).map((c) => ({
    id: c.staffId,
    userId: c.userId ?? "",
    displayName: c.name,
    title:
      c.role === "head_coach" ? "head_coach" : c.role === "assistant" ? "assistant_coach" : "coach",
    avatarUrl: null,
    sports: [t!.sportKey],
    role: c.role === "head_coach" ? "head_coach" : "assistant",
  }));

export const conflictWire = (c: {
  kind: string;
  severity: string;
  message: string;
  withSlotId?: string;
  resourceId?: string;
  staffId?: string;
  athleteIds?: readonly string[];
}): ConflictWire => ({
  kind: c.kind,
  severity: c.severity,
  message: c.message,
  ...(c.withSlotId ? { withSlotId: c.withSlotId } : {}),
  ...(c.resourceId ? { resourceId: c.resourceId } : {}),
  ...(c.staffId ? { staffId: c.staffId } : {}),
  ...(c.athleteIds ? { athleteIds: [...c.athleteIds] } : {}),
});

export function seriesRef(s: Series | SessionSeries | undefined, key: string | null | undefined) {
  if (!s || !key) return null;
  return {
    id: s.id,
    key,
    label: shortRecurrenceLabel(s.rrule) ?? "Repeats",
    description: describeRecurrence(s.rrule) ?? "Repeats",
    isException: Boolean(s.exceptions[key]),
  };
}

export function venueLabel(
  ids: readonly string[],
  resources: readonly SchedulingResource[],
  fallback: string,
): string {
  const spaces = ids
    .map((id) => resources.find((r) => r.id === id))
    .filter((r): r is SchedulingResource => !!r && r.kind !== "coach");
  return spaces.length ? spaces.map((r) => describeResource(r, resources)).join(" + ") : fallback;
}

// --- tenant calendar ----------------------------------------------------------------------------

export interface TenantCalendar {
  timeZone: string;
  season: SeasonCalendarWire | null;
  breaks: CalendarBreak[];
}

export async function loadCalendar(tenantId: string): Promise<TenantCalendar> {
  const c = await readCalendarSettings(tenantId);
  const timeZone = c.timeZone;
  const breaks = c.breaks as CalendarBreak[];
  return {
    timeZone,
    breaks,
    season: c.season
      ? {
          seasonId: c.season.seasonId ?? "",
          name: c.season.name,
          startsOn: c.season.startsOn,
          endsOn: c.season.endsOn,
          timeZone,
          breaks,
        }
      : null,
  };
}

// --- relationships (own-children, self, staff) --------------------------------------------------

export interface CallerLinks {
  childIds: string[];
  athleteId: string | null;
  staffIds: string[];
}

export async function callerLinks(em: EntityManager, a: AuthData): Promise<CallerLinks> {
  const rows = await em.find(PersonLinkRow, { userId: a.userID as never });
  return {
    childIds: rows.filter((r) => r.relation === "guardian").map((r) => r.targetId),
    athleteId: rows.find((r) => r.relation === "self")?.targetId ?? null,
    staffIds: rows.filter((r) => r.relation === "staff").map((r) => r.targetId),
  };
}

// --- the conflict context -------------------------------------------------------------------------

export interface EngineContext {
  ctx: ConflictContext;
  resources: SchedulingResource[];
  calendar: TenantCalendar;
  teams: Map<string, Team>;
  rosters: Record<string, Id<"athlete">[]>;
}

/**
 * Everything the conflict engine needs around [from, to): every live session of the tenant
 * (not only the caller's — a clash with a session they can't see still blocks), facility
 * bookings + blocks, synced free/busy, rosters and safety's ratio rules. Runs inside
 * `withTenant`; messages are safe for any console role.
 */
export async function loadEngine(
  em: EntityManager,
  tenantId: string,
  from: Date,
  to: Date,
  opts: { now?: Date | null; extraSlots?: readonly ScheduleSlot[] } = {},
): Promise<EngineContext> {
  const lo = new Date(from.getTime() - DAY);
  const hi = new Date(to.getTime() + DAY);
  const [resRows, calendar, teamRows, events, facility, busy, ratio] = await Promise.all([
    em.find(ResourceRow, { archivedAt: null }, { orderBy: { sortOrder: "asc" } }),
    loadCalendar(tenantId),
    em.find(TeamRow, {}),
    em.find(EventRow, { status: { $ne: "cancelled" }, startsAt: { $lt: hi }, endsAt: { $gt: lo } }),
    em.find(FacilitySlotRow, { live: true, startsAt: { $lt: hi }, endsAt: { $gt: lo } }),
    em.find(BusyRow, { startsAt: { $lt: hi }, endsAt: { $gt: lo } }),
    em.findOne(RatioRulesRow, { tenantId: tenantId as never }),
  ]);
  const resources = resRows.map(resourceOf);
  const teams = new Map(teamRows.map((t) => [t.id as string, t]));
  const rosterRows = await em.find(RosterRow, {});
  const rosters: Record<string, Id<"athlete">[]> = {};
  const births: Record<string, { dateOfBirth: string }[]> = {};
  for (const r of rosterRows) {
    (rosters[r.teamId] ??= []).push(r.athleteId as Id<"athlete">);
    if (r.dateOfBirth) (births[r.teamId] ??= []).push({ dateOfBirth: r.dateOfBirth });
  }
  const facilitySlots: ScheduleSlot[] = facility.map((f) => ({
    id: f.id,
    title: f.title,
    teamId: `tea_${f.kind === "block" ? "fbl" : "fbk"}_${f.id.slice(4)}` as Id<"team">,
    start: f.startsAt.toISOString(),
    end: f.endsAt.toISOString(),
    resourceIds: [f.resourceId as Id<"resource">],
    coachStaffIds: [],
    status: "scheduled",
  }));
  for (const f of facility)
    if (f.kind === "booking")
      rosters[`tea_fbk_${f.id.slice(4)}`] = Array.from(
        { length: f.headcount },
        (_, i) => `ath_fbk_${f.id.slice(4)}_${i}` as Id<"athlete">,
      );
  const rules = ratio?.rules ?? DEFAULT_RATIO_RULES;
  const guard = safetyRatioGuard({
    rules: () => rules,
    ageGroupOf: (teamId) => teams.get(teamId)?.ageGroup ?? null,
    athletesOf: (teamId) => births[teamId] ?? [],
  });
  const busyBlocks: FreeBusyBlock[] = busy.map((b) => ({
    staffId: b.staffId as Id<"staff">,
    provider: b.provider as FreeBusyBlock["provider"],
    start: b.startsAt.toISOString(),
    end: b.endsAt.toISOString(),
  }));
  const ctx: ConflictContext = {
    slots: [...events.map(slotOf), ...facilitySlots, ...(opts.extraSlots ?? [])],
    resources,
    rosters,
    timeZone: calendar.timeZone,
    season: calendar.season,
    breaks: calendar.breaks,
    busy: busyBlocks,
    ...(opts.now ? { now: opts.now } : {}),
    checks: [ratioCheck(guard)],
  };
  return { ctx, resources, calendar, teams, rosters };
}

// --- rsvps ------------------------------------------------------------------------------------------

export async function rsvpSummaries(
  em: EntityManager,
  eventIds: readonly string[],
): Promise<Map<string, ReturnType<typeof summarizeRsvps>>> {
  const out = new Map<string, ReturnType<typeof summarizeRsvps>>();
  if (!eventIds.length) return out;
  const rows = await em.find(RsvpRow, { eventId: { $in: eventIds as never[] } });
  const by = new Map<string, { status: string }[]>();
  for (const r of rows) by.set(r.eventId, [...(by.get(r.eventId) ?? []), r]);
  for (const id of eventIds)
    out.set(id, summarizeRsvps((by.get(id) ?? []) as { status: "pending" }[]));
  return out;
}

export async function seriesById(
  em: EntityManager,
  ids: readonly (string | null | undefined)[],
): Promise<Map<string, Series>> {
  const unique = [...new Set(ids.filter((x): x is string => !!x))];
  if (!unique.length) return new Map();
  const rows = await em.find(SeriesRow, { id: { $in: unique as never[] } });
  return new Map(rows.map((s) => [s.id as string, s]));
}
