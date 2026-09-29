/**
 * The fixture adapter's Scheduling module: resources, recurring series,
 * the conflict engine on every move, ICS feeds and simulated staff calendar
 * sync. It enforces what the Encore `scheduling` service will — manage-role
 * gates, history never rewritten, idempotent writes, free/busy only — using the
 * pure rules in `@academorix/domain`.
 *
 * Fixture data (resources, the season calendar, links, busy blocks) is seeded
 * from the shared world so ids stay stable. Feed tokens are generated at run
 * time; no token value is stored in this file.
 */
import {
  addLocalMinutes,
  applySeriesEdit,
  buildIcs,
  buildRRule,
  CALENDAR_PROVIDERS,
  describeRecurrence,
  describeResource,
  detectConflicts,
  expandSeries,
  feedEvents,
  feedIsActive,
  feedLabel,
  feedUrl,
  googleSubscribeUrl,
  isLocalDateTime,
  localDateOf,
  localMinutesBetween,
  maskAccount,
  mergeBusy,
  previewMove,
  PROVIDER_LABEL,
  ratioCheck,
  resourcesOverlap,
  shortRecurrenceLabel,
  sport,
  summarizeConflicts,
  tokenHint,
  utcToLocal,
  validateSeries,
  webcalUrl,
  zonedWallToUtc,
  DEFAULT_RSVP_SETTINGS,
  type CalendarBreak,
  type CalendarFeed,
  type CalendarLink,
  type Conflict,
  type ConflictContext,
  type EditScope,
  type FeedOwner,
  type FreeBusyBlock,
  type Id,
  type LocalDateTime,
  type Occurrence,
  type RatioGuard,
  type RsvpSummary,
  type ScheduledEvent,
  type ScheduleSlot,
  type SchedulingResource,
  type SeasonCalendar,
  type SessionSeries,
  type Team,
  type User,
} from "@academorix/domain";

import { CONSOLE_ROLES, type AcademorixClient, type EventSummary } from "../client";
import { isTeamScopedConsoleRole } from "@academorix/iam";
import { ApiError } from "../errors";
import { newIdempotencyKey } from "../idempotency";
import {
  SCHEDULE_ADMIN_ROLES,
  type BoardSession,
  type CalendarFeedView,
  type CalendarSyncState,
  type DraftOccurrencePreview,
  type FeedOwnerOption,
  type ScheduleBoard,
  type SessionDraft,
  type SessionMovePreview,
  type SessionMoveResult,
} from "../scheduling";
import { rsvpKey, type World } from "./world";

export interface SchedulingModuleContext {
  world: World;
  now: () => Date;
  currentUser: () => User;
  run: <T>(fn: () => T) => Promise<T>;
  idempotent: <T>(method: string, key: string, fn: () => T) => Promise<T>;
  teamOr404: (id: string) => Team;
  branchName: (scopeId: string) => string;
  rosterIds: (teamId: string) => string[];
  rsvpSummary: (e: ScheduledEvent) => RsvpSummary;
  childIds: (u: User) => Set<string>;
  coachedTeamIds: (u: User) => Set<string>;
  selfAthleteId: (u: User) => string | null;
  /** Safety's ratio rules as a `RatioGuard` (`safetyRatioGuard` over `checkRatio`). */
  ratioGuard: RatioGuard;
  /**
   * Facilities' bookings + blocks as slots (and booking headcounts as rosters), so a
   * session can't be placed on a hired, held or closed space. Late-bound.
   */
  externalSlots?: () => {
    slots: readonly ScheduleSlot[];
    rosters: Readonly<Record<string, readonly Id<"athlete">[]>>;
  };
}

type SchedulingMethods = Pick<
  AcademorixClient,
  | "scheduleBoard"
  | "previewSessionMove"
  | "moveSession"
  | "cancelSession"
  | "previewSessionDraft"
  | "createSessions"
  | "calendarFeeds"
  | "createCalendarFeed"
  | "revokeCalendarFeed"
  | "calendarFeedIcs"
  | "calendarSync"
  | "connectCalendar"
  | "disconnectCalendar"
  | "setCalendarSyncPrefs"
>;

interface EventMeta {
  seriesId: Id<"series"> | null;
  key: LocalDateTime | null;
  resourceIds: readonly Id<"resource">[];
  coachStaffIds: readonly Id<"staff">[];
  version: number;
  updatedAt: string;
}

const MINUTE = 60_000;
const DAY = 86_400_000;
const FEED_BASE = "https://cal.academorix.app";
const DEFAULT_TZ = "Asia/Dubai";

/** FNV-1a — the fixture's stand-in for the server's token hash (never the token itself). */
function hashToken(token: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < token.length; i++) {
    h ^= token.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

function newFeedToken(): string {
  return `${newIdempotencyKey()}${newIdempotencyKey()}`.replace(/[^a-zA-Z0-9]/g, "").slice(0, 40);
}

export function schedulingModule(ctx: SchedulingModuleContext) {
  const { world, now, currentUser, run, idempotent } = ctx;
  const ratio = ctx.ratioGuard;

  const tzOfBranch = (scopeId: string): string => {
    const b = world.branches.find((x) => x.scopeId === scopeId);
    return world.regions.find((r) => r.id === b?.regionId)?.timezone ?? DEFAULT_TZ;
  };
  const academyTz = world.branches[0] ? tzOfBranch(world.branches[0].scopeId) : DEFAULT_TZ;

  // --- resources ---------------------------------------------------------------------
  const resources: SchedulingResource[] = [];
  const addRes = (
    r: Omit<SchedulingResource, "order" | "staffId" | "shared" | "parentId" | "capacity"> &
      Partial<SchedulingResource>,
  ) =>
    resources.push({
      parentId: null,
      capacity: null,
      shared: false,
      staffId: null,
      order: resources.length,
      ...r,
    });
  for (const b of world.branches) {
    const venueName = b.name;
    const venueId = `res_${b.scopeId.slice(4)}` as Id<"resource">;
    addRes({
      id: venueId,
      kind: "venue",
      name: venueName,
      branchScopeId: b.scopeId,
      sportKeys: b.sports,
      location: b.location ?? null,
    });
    if (b.sports.includes("swimming")) {
      addRes({
        id: `res_${b.scopeId.slice(4)}_pool` as Id<"resource">,
        kind: "pool",
        name: "25m Pool",
        branchScopeId: b.scopeId,
        parentId: venueId,
        capacity: 30,
        shared: true,
        sportKeys: ["swimming"],
      });
      for (let i = 1; i <= 4; i++)
        addRes({
          id: `res_${b.scopeId.slice(4)}_lane${i}` as Id<"resource">,
          kind: "lane",
          name: `Lane ${i}`,
          branchScopeId: b.scopeId,
          parentId: `res_${b.scopeId.slice(4)}_pool` as Id<"resource">,
          capacity: 6,
          sportKeys: ["swimming"],
        });
    }
    if (b.sports.includes("football"))
      for (let i = 1; i <= 3; i++)
        addRes({
          id: `res_${b.scopeId.slice(4)}_pitch${i}` as Id<"resource">,
          kind: "pitch",
          name: `Pitch ${i}`,
          branchScopeId: b.scopeId,
          parentId: venueId,
          capacity: 24,
          sportKeys: ["football"],
        });
    const courtSports = b.sports.filter((s) => sport(s).terminology.venue === "Court");
    if (courtSports.length)
      for (let i = 1; i <= 3; i++)
        addRes({
          id: `res_${b.scopeId.slice(4)}_court${i}` as Id<"resource">,
          kind: "court",
          name: `Court ${i}`,
          branchScopeId: b.scopeId,
          parentId: venueId,
          capacity: 8,
          sportKeys: courtSports,
        });
  }
  const coachBranch = (staffId: string): Id<"scope"> => {
    const a = world.assignments.find((x) => x.staffId === staffId && x.endedOn === null);
    const t = a ? world.teams.find((x) => x.id === a.teamId) : undefined;
    return (t?.branchScopeId ?? world.branches[0]?.scopeId ?? "scp_unknown") as Id<"scope">;
  };
  for (const s of world.staff)
    addRes({
      id: `res_${s.id}` as Id<"resource">,
      kind: "coach",
      name: s.displayName,
      branchScopeId: coachBranch(s.id),
      staffId: s.id,
      sportKeys: s.sports,
    });

  const resourceOr404 = (id: string) => {
    const r = resources.find((x) => x.id === id);
    if (!r) throw new ApiError("not_found", "Resource not found");
    return r;
  };
  const venueLabel = (ids: readonly Id<"resource">[], fallback: string) => {
    const spaces = ids
      .map((id) => resources.find((r) => r.id === id))
      .filter((r): r is SchedulingResource => !!r && r.kind !== "coach");
    return spaces.length ? spaces.map((r) => describeResource(r, resources)).join(" + ") : fallback;
  };
  const resourcesForVenue = (e: ScheduledEvent): Id<"resource">[] => {
    const [place, spot] = e.venue.split(" · ");
    const inBranch = resources.filter(
      (r) => r.branchScopeId === e.branchScopeId && r.kind !== "coach",
    );
    const hit =
      inBranch.find((r) => r.name === spot) ??
      (spot ? undefined : inBranch.find((r) => r.name === place));
    return hit ? [hit.id] : [];
  };
  const teamCoaches = (teamId: string): Id<"staff">[] =>
    world.assignments
      .filter((a) => a.teamId === teamId && a.endedOn === null)
      .sort((a, b) => (a.role === b.role ? 0 : a.role === "head_coach" ? -1 : 1))
      .map((a) => a.staffId);

  // --- season calendar ---------------------------------------------------------------
  const dayOffset = (d: number) => localDateOf(new Date(world.now.getTime() + d * DAY), academyTz);
  const active = world.seasons.find((s) => s.status === "active") ?? world.seasons[0];
  const breaks: CalendarBreak[] = [
    {
      id: "brk_midterm" as Id<"calendarBreak">,
      kind: "term_break",
      name: "Mid-term break",
      startsOn: dayOffset(15),
      endsOn: dayOffset(19),
      closed: false,
    },
    {
      id: "brk_holiday" as Id<"calendarBreak">,
      kind: "public_holiday",
      name: "Public holiday",
      startsOn: dayOffset(23),
      endsOn: dayOffset(23),
      closed: true,
    },
  ];
  const calendar: SeasonCalendar | null = active
    ? {
        seasonId: active.id,
        name: active.name,
        startsOn: active.startsOn,
        endsOn: active.endsOn,
        timeZone: academyTz,
        breaks,
      }
    : null;
  const horizonEnd = () => {
    const cap = now().getTime() + 182 * DAY;
    const end = calendar ? zonedWallToUtc(`${calendar.endsOn}T23:59`, academyTz).getTime() : cap;
    return new Date(Math.min(cap, end));
  };

  // --- series + event metadata (seeded from the world's weekly plan) --------------------
  const series = new Map<string, SessionSeries>();
  const meta = new Map<string, EventMeta>();
  const seedStamp = world.now.toISOString();
  for (const e of world.events)
    meta.set(e.id, {
      seriesId: null,
      key: null,
      resourceIds: resourcesForVenue(e),
      coachStaffIds: teamCoaches(e.teamId),
      version: 1,
      updatedAt: seedStamp,
    });
  {
    const groups = new Map<string, ScheduledEvent[]>();
    for (const e of world.events) {
      if (e.kind !== "training" || e.title.startsWith("Extra ")) continue;
      const tz = tzOfBranch(e.branchScopeId);
      const dur = Math.round((Date.parse(e.endsAt) - Date.parse(e.startsAt)) / MINUTE);
      const k = `${e.teamId}|${utcToLocal(e.startsAt, tz).slice(11)}|${dur}`;
      groups.set(k, [...(groups.get(k) ?? []), e]);
    }
    const codes = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"] as const;
    let n = 0;
    for (const [k, evs] of groups) {
      if (evs.length < 2) continue;
      const [teamId, , dur] = k.split("|") as [Id<"team">, string, string];
      const first = evs[0]!;
      const tz = tzOfBranch(first.branchScopeId);
      const days = [
        ...new Set(
          evs.map((e) =>
            new Date(`${utcToLocal(e.startsAt, tz).slice(0, 10)}T12:00:00Z`).getUTCDay(),
          ),
        ),
      ].sort();
      const id = `ser_${teamId.slice(4)}_${++n}` as Id<"series">;
      const s: SessionSeries = {
        id,
        teamId,
        kind: "training",
        title: first.title,
        timeZone: tz,
        startLocal: utcToLocal(first.startsAt, tz),
        durationMinutes: Number(dur),
        rrule: buildRRule({
          frequency: "weekly",
          interval: 1,
          weekdays: days.map((d) => codes[d]!),
          until: calendar?.endsOn ?? null,
          count: null,
        }),
        resourceIds: meta.get(first.id)!.resourceIds,
        coachStaffIds: teamCoaches(teamId),
        skipBreaks: false,
        exceptions: {},
        rsvp: DEFAULT_RSVP_SETTINGS,
        version: 1,
      };
      for (const e of evs) {
        const key = utcToLocal(e.startsAt, tz);
        const m = meta.get(e.id)!;
        m.seriesId = id;
        m.key = key;
        if (e.status === "cancelled")
          s.exceptions = { ...s.exceptions, [key]: { kind: "cancelled", reason: e.cancelReason } };
      }
      series.set(id, s);
    }
  }

  let eventSeq = world.events.length;
  const newEventId = () => `evt_s${String(++eventSeq).padStart(4, "0")}` as Id<"event">;
  let seriesSeq = series.size;
  const newSeriesId = () => `ser_new_${++seriesSeq}` as Id<"series">;

  function addEvent(input: {
    team: Team;
    kind: ScheduledEvent["kind"];
    title: string;
    start: Date;
    end: Date;
    resourceIds: readonly Id<"resource">[];
    coachStaffIds: readonly Id<"staff">[];
    seriesId: Id<"series"> | null;
    key: LocalDateTime | null;
    notes?: string | null;
  }): ScheduledEvent {
    const e: ScheduledEvent = {
      id: newEventId(),
      kind: input.kind,
      status: "scheduled",
      teamId: input.team.id,
      branchScopeId: input.team.branchScopeId,
      sportKey: input.team.sportKey,
      title: input.title,
      startsAt: input.start.toISOString(),
      endsAt: input.end.toISOString(),
      meetAt: null,
      venue: venueLabel(input.resourceIds, "To be confirmed"),
      opponent: null,
      homeAway: null,
      notes: input.notes ?? null,
      cancelReason: null,
      result: null,
    };
    world.events.push(e);
    world.events.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    meta.set(e.id, {
      seriesId: input.seriesId,
      key: input.key,
      resourceIds: input.resourceIds,
      coachStaffIds: input.coachStaffIds,
      version: 1,
      updatedAt: now().toISOString(),
    });
    for (const athleteId of ctx.rosterIds(input.team.id))
      world.rsvps.set(rsvpKey(e.id, athleteId), {
        eventId: e.id,
        athleteId: athleteId as Id<"athlete">,
        status: "pending",
        note: null,
        respondedBy: null,
        respondedAt: null,
      });
    return e;
  }

  // A seeded clash so the board and the coach banner have something to show: an
  // extra U12 session booked onto the pitch (and assistant coach) of a U10 training.
  {
    const u10 = world.events.find(
      (e) =>
        e.teamId === "tea_u10" &&
        e.kind === "training" &&
        e.status === "scheduled" &&
        Date.parse(e.startsAt) > world.now.getTime() + 2 * DAY,
    );
    const u12 = world.teams.find((t) => t.id === "tea_u12g");
    if (u10 && u12) {
      const m = meta.get(u10.id)!;
      addEvent({
        team: u12,
        kind: "training",
        title: "U12 Girls finishing clinic",
        start: new Date(Date.parse(u10.startsAt) + 30 * MINUTE),
        end: new Date(Date.parse(u10.endsAt) + 30 * MINUTE),
        resourceIds: m.resourceIds,
        coachStaffIds: teamCoaches(u12.id)
          .filter((s) => m.coachStaffIds.includes(s))
          .slice(0, 1),
        seriesId: null,
        key: null,
      });
    }
  }

  // --- staff calendar links + free/busy (times only) ------------------------------------
  const links: CalendarLink[] = [];
  const linkSeed: [string, "google" | "microsoft"][] = [
    ["stf_omar", "google"],
    ["stf_lina", "microsoft"],
  ];
  let linkSeq = 0;
  for (const [staffId, provider] of linkSeed) {
    const s = world.staff.find((x) => x.id === staffId);
    if (!s) continue;
    const u = world.users.find((x) => x.id === s.userId);
    links.push({
      id: `ccl_${++linkSeq}` as Id<"calendarLink">,
      staffId: s.id,
      provider,
      status: "connected",
      accountHint: maskAccount(u?.email ?? "coach@example.com"),
      connectedAt: new Date(world.now.getTime() - 20 * DAY).toISOString(),
      lastSyncedAt: new Date(world.now.getTime() - 12 * MINUTE).toISOString(),
      pushSessions: true,
      readFreeBusy: true,
      channelExpiresAt: new Date(world.now.getTime() + 5 * DAY).toISOString(),
      error: null,
    });
  }
  const busyAt = (
    staffId: string,
    dayOff: number,
    hh: number,
    mm: number,
    minutes: number,
  ): FreeBusyBlock => {
    const start = zonedWallToUtc(
      `${dayOffset(dayOff)}T${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`,
      academyTz,
    );
    return {
      staffId: staffId as Id<"staff">,
      provider: staffId === "stf_lina" ? "microsoft" : "google",
      start: start.toISOString(),
      end: new Date(start.getTime() + minutes * MINUTE).toISOString(),
    };
  };
  let busy: FreeBusyBlock[] = [];
  for (let d = -3; d <= 21; d++) {
    busy.push(busyAt("stf_omar", d, 9, 0, 120));
    if (d % 2 === 0) busy.push(busyAt("stf_lina", d, 12, 30, 90));
  }
  {
    // Omar's synced calendar says busy over the start of his next U10 session.
    const next = world.events.find(
      (e) =>
        e.teamId === "tea_u10" &&
        e.status === "scheduled" &&
        Date.parse(e.startsAt) > world.now.getTime() + DAY,
    );
    if (next)
      busy.push({
        staffId: "stf_omar" as Id<"staff">,
        provider: "google",
        start: new Date(Date.parse(next.startsAt) - 30 * MINUTE).toISOString(),
        end: new Date(Date.parse(next.startsAt) + 30 * MINUTE).toISOString(),
      });
  }
  busy = mergeBusy(busy);
  const overlayPrefs = new Map<string, boolean>();

  // --- feeds -------------------------------------------------------------------------
  const feeds: CalendarFeed[] = [];
  const feedHashes = new Map<string, string>();
  let feedSeq = 0;

  // --- access ------------------------------------------------------------------------
  const staffOf = (u: User) => world.staff.find((s) => s.userId === u.id) ?? null;
  const consoleRole = (u: User) => world.consoleRoles.get(u.id) ?? null;
  const isConsole = (u: User) =>
    (CONSOLE_ROLES as readonly string[]).includes(consoleRole(u) ?? "");
  const canManage = (u: User) =>
    (SCHEDULE_ADMIN_ROLES as readonly string[]).includes(consoleRole(u) ?? "");
  const requireConsole = (u: User) => {
    if (!isConsole(u))
      throw new ApiError("permission_denied", "This account has no console access");
  };
  const requireManage = (u: User) => {
    requireConsole(u);
    if (!canManage(u))
      throw new ApiError(
        "permission_denied",
        "Only owners, admins and branch managers change the schedule",
      );
  };

  // --- conflict context ------------------------------------------------------------------
  const slotOf = (e: ScheduledEvent): ScheduleSlot => {
    const m = meta.get(e.id);
    return {
      id: e.id,
      title: e.title,
      teamId: e.teamId,
      start: e.startsAt,
      end: e.endsAt,
      resourceIds: m?.resourceIds ?? [],
      coachStaffIds: m?.coachStaffIds ?? [],
      status: e.status,
    };
  };
  const rosters = (): Record<string, Id<"athlete">[]> =>
    Object.fromEntries(world.teams.map((t) => [t.id, ctx.rosterIds(t.id) as Id<"athlete">[]]));
  const staffNames = () =>
    Object.fromEntries(world.staff.map((s) => [s.id, `Coach ${s.displayName.split(" ")[0]}`]));
  const busyVisible = () =>
    busy.filter((b) =>
      links.some((l) => l.staffId === b.staffId && l.status === "connected" && l.readFreeBusy),
    );
  const conflictCtx = (
    withNow: boolean,
    extraSlots: readonly ScheduleSlot[] = [],
  ): ConflictContext => ({
    slots: [...world.events.map(slotOf), ...(ctx.externalSlots?.().slots ?? []), ...extraSlots],
    resources,
    rosters: { ...rosters(), ...ctx.externalSlots?.().rosters },
    staffNames: staffNames(),
    timeZone: academyTz,
    season: calendar,
    breaks: calendar?.breaks ?? [],
    busy: busyVisible(),
    ...(withNow ? { now: now() } : {}),
    checks: [ratioCheck(ratio)],
  });

  const eventOr404 = (id: string) => {
    const e = world.events.find((x) => x.id === id);
    if (!e) throw new ApiError("not_found", "Session not found");
    return e;
  };
  const seriesRef = (e: ScheduledEvent) => {
    const m = meta.get(e.id);
    const s = m?.seriesId ? series.get(m.seriesId) : undefined;
    if (!s || !m?.key) return null;
    return {
      id: s.id,
      key: m.key,
      label: shortRecurrenceLabel(s.rrule) ?? "Repeats",
      description: describeRecurrence(s.rrule) ?? "Repeats",
      isException: Boolean(s.exceptions[m.key]),
    };
  };

  function boardSession(e: ScheduledEvent, u: User, cctx: ConflictContext): BoardSession {
    const m = meta.get(e.id)!;
    const team = ctx.teamOr404(e.teamId);
    const live = e.status === "scheduled" && Date.parse(e.endsAt) > now().getTime();
    return {
      eventId: e.id,
      title: e.title,
      kind: e.kind,
      status: e.status,
      teamId: e.teamId,
      teamName: team.name,
      sportKey: e.sportKey,
      branchScopeId: e.branchScopeId,
      branchName: ctx.branchName(e.branchScopeId),
      start: e.startsAt,
      end: e.endsAt,
      venue: e.venue,
      resourceIds: m.resourceIds,
      coachStaffIds: m.coachStaffIds,
      rosterSize: ctx.rosterIds(e.teamId).length,
      rsvp: ctx.rsvpSummary(e),
      series: seriesRef(e),
      conflicts: live ? detectConflicts(slotOf(e), cctx) : [],
      canEdit: canManage(u) && e.status === "scheduled" && Date.parse(e.startsAt) > now().getTime(),
    };
  }

  // --- rematerialisation after a series edit ------------------------------------------------
  function rematerialize(
    before: SessionSeries,
    updated: SessionSeries,
    created: SessionSeries | null,
    delta: number,
    appliedScope: EditScope,
    removedReason: string,
  ): Pick<SessionMoveResult, "changed" | "created" | "cancelled"> {
    const t = now().getTime();
    const team = ctx.teamOr404(before.teamId);
    const changed: Id<"event">[] = [];
    const made: Id<"event">[] = [];
    const cancelled: Id<"event">[] = [];
    // Future events of the old series, keyed by the (series, key) they belong to after the edit.
    const splitKey = created ? addLocalMinutes(created.startLocal, -delta) : null;
    const pending = new Map<string, ScheduledEvent>();
    for (const e of world.events) {
      const m = meta.get(e.id);
      if (m?.seriesId !== before.id || !m.key || Date.parse(e.startsAt) <= t) continue;
      let sid: string = before.id;
      let key = m.key;
      if (created && splitKey && key >= splitKey) {
        sid = created.id;
        key = addLocalMinutes(key, delta);
      } else if (!created && appliedScope === "all") key = addLocalMinutes(key, delta);
      pending.set(`${sid}|${key}`, e);
    }
    const range = { from: now().toISOString(), to: horizonEnd().toISOString(), calendar };
    for (const s of created ? [updated, created] : [updated]) {
      series.set(s.id, s);
      for (const o of expandSeries(s, range)) {
        if (Date.parse(o.start) <= t) continue;
        const k = `${s.id}|${o.key}`;
        const e = pending.get(k);
        pending.delete(k);
        if (e) {
          applyOccurrence(e, s, o);
          (o.status === "scheduled" ? changed : cancelled).push(e.id);
        } else if (o.status === "scheduled") {
          const ne = addEvent({
            team,
            kind: s.kind,
            title: s.title,
            start: new Date(o.start),
            end: new Date(o.end),
            resourceIds: o.resourceIds,
            coachStaffIds: o.coachStaffIds,
            seriesId: s.id,
            key: o.key,
          });
          made.push(ne.id);
        }
      }
    }
    for (const e of pending.values()) {
      if (e.status !== "cancelled") {
        e.status = "cancelled";
        e.cancelReason = removedReason;
        bump(e.id);
        cancelled.push(e.id);
      }
    }
    return { changed, created: made, cancelled };
  }

  function bump(eventId: string) {
    const m = meta.get(eventId);
    if (m) {
      m.version++;
      m.updatedAt = now().toISOString();
    }
  }

  function applyOccurrence(e: ScheduledEvent, s: SessionSeries, o: Occurrence) {
    const m = meta.get(e.id)!;
    e.startsAt = o.start;
    e.endsAt = o.end;
    e.title = s.title;
    m.seriesId = s.id;
    m.key = o.key;
    m.resourceIds = o.resourceIds;
    m.coachStaffIds = o.coachStaffIds;
    e.venue = venueLabel(o.resourceIds, e.venue);
    if (o.status === "scheduled") {
      e.status = "scheduled";
      e.cancelReason = null;
    } else {
      e.status = "cancelled";
      e.cancelReason = o.reason;
    }
    bump(e.id);
  }

  // --- previews ----------------------------------------------------------------------------
  function movePreview(input: {
    eventId: Id<"event">;
    start: string;
    end: string;
    resourceIds?: readonly Id<"resource">[];
    coachStaffIds?: readonly Id<"staff">[];
  }): SessionMovePreview {
    const e = eventOr404(input.eventId);
    for (const r of input.resourceIds ?? []) resourceOr404(r);
    if (Number.isNaN(Date.parse(input.start)) || Number.isNaN(Date.parse(input.end)))
      throw new ApiError("invalid_argument", "Start and end are required");
    const m = meta.get(e.id)!;
    const extra: Conflict[] = [];
    if (e.status !== "scheduled")
      extra.push({
        kind: "in_the_past",
        severity: "block",
        message: `This session is ${e.status}`,
      });
    else if (Date.parse(e.startsAt) <= now().getTime())
      extra.push({
        kind: "in_the_past",
        severity: "block",
        message: "This session has started — past sessions aren't changed",
      });
    const p = previewMove(slotOf(e), input.start, input.end, conflictCtx(true), {
      ...(input.resourceIds ? { resourceIds: input.resourceIds } : {}),
      ...(input.coachStaffIds ? { coachStaffIds: input.coachStaffIds } : {}),
    });
    const summary = extra.length ? summarizeConflicts(p.candidate, [...extra, ...p.conflicts]) : p;
    const s = m.seriesId ? series.get(m.seriesId) : undefined;
    return {
      eventId: e.id,
      start: summary.candidate.start,
      end: summary.candidate.end,
      resourceIds: summary.candidate.resourceIds,
      conflicts: summary.conflicts,
      blocked: summary.blocked,
      needsAcknowledgement: summary.needsAcknowledgement,
      reason: summary.reason,
      series: s
        ? {
            id: s.id,
            label: shortRecurrenceLabel(s.rrule) ?? "Repeats",
            scopes: ["this", "following", "all"],
            hasHistory: zonedWallToUtc(s.startLocal, s.timeZone).getTime() <= now().getTime(),
          }
        : null,
    };
  }

  function draftSeries(d: SessionDraft): SessionSeries | null {
    if (!d.recurrence) return null;
    const rec = {
      ...d.recurrence,
      until:
        d.recurrence.until ?? (d.recurrence.count === null ? (calendar?.endsOn ?? null) : null),
    };
    const team = ctx.teamOr404(d.teamId);
    return {
      id: "ser_draft" as Id<"series">,
      teamId: d.teamId,
      kind: d.kind,
      title: d.title.trim(),
      timeZone: tzOfBranch(team.branchScopeId),
      startLocal: d.startLocal,
      durationMinutes: d.durationMinutes,
      rrule: buildRRule(rec),
      resourceIds: d.resourceIds,
      coachStaffIds: d.coachStaffIds,
      skipBreaks: d.skipBreaks,
      exceptions: {},
      rsvp: d.rsvp,
      version: 1,
    };
  }

  function draftPreview(d: SessionDraft) {
    const team = world.teams.find((t) => t.id === d.teamId);
    const invalid = (() => {
      if (!team || team.status !== "active") return "Pick an active team";
      if (!d.title.trim()) return "A session needs a title";
      if (!isLocalDateTime(d.startLocal)) return "Pick a start date and time";
      if (d.resourceIds.some((r) => !resources.some((x) => x.id === r)))
        return "Unknown venue or resource";
      if (d.recurrence?.frequency === "weekly" && d.recurrence.weekdays.length === 0)
        return "Pick at least one day";
      const s = draftSeries(d);
      if (s) return validateSeries(s);
      if (d.durationMinutes < 5 || d.durationMinutes > 720)
        return "Sessions last between 5 minutes and 12 hours";
      return null;
    })();
    if (invalid || !team)
      return {
        invalid,
        recurrenceText: null,
        occurrences: [] as DraftOccurrencePreview[],
        series: null,
        team: null,
      };
    const tz = tzOfBranch(team.branchScopeId);
    const s = draftSeries(d);
    const occ: Pick<Occurrence, "startLocal" | "start" | "end" | "status" | "reason">[] = s
      ? expandSeries(s, {
          from: zonedWallToUtc(d.startLocal, tz).toISOString(),
          to: horizonEnd().toISOString(),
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
    const cctx = conflictCtx(true);
    const occurrences: DraftOccurrencePreview[] = occ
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
                  teamId: d.teamId,
                  start: o.start,
                  end: o.end,
                  resourceIds: d.resourceIds,
                  coachStaffIds: d.coachStaffIds,
                },
                cctx,
              )
            : [],
      }));
    return {
      invalid: null,
      recurrenceText: s ? describeRecurrence(s.rrule) : null,
      occurrences,
      series: s,
      team,
    };
  }

  // --- feeds helpers -------------------------------------------------------------------------
  const ownerKey = (o: FeedOwner) =>
    `${o.kind}:${o.kind === "family" ? o.userId : o.kind === "athlete" ? o.athleteId : o.kind === "coach" ? o.staffId : o.teamId}`;
  function ownerName(o: FeedOwner): string {
    switch (o.kind) {
      case "family": {
        const u = world.users.find((x) => x.id === o.userId);
        return u ? `${u.lastName} family` : "Family";
      }
      case "athlete":
        return world.athletes.find((a) => a.id === o.athleteId)?.firstName ?? "Athlete";
      case "coach":
        return world.staff.find((s) => s.id === o.staffId)?.displayName ?? "Coach";
      case "team":
        return world.teams.find((t) => t.id === o.teamId)?.name ?? "Team";
    }
  }
  function feedOptions(u: User): FeedOwner[] {
    const out: FeedOwner[] = [];
    const kids = [...ctx.childIds(u)];
    if (kids.length) {
      out.push({ kind: "family", userId: u.id });
      for (const k of kids) out.push({ kind: "athlete", athleteId: k as Id<"athlete"> });
    }
    const self = ctx.selfAthleteId(u);
    if (self && !kids.includes(self))
      out.push({ kind: "athlete", athleteId: self as Id<"athlete"> });
    const s = staffOf(u);
    if (s) out.push({ kind: "coach", staffId: s.id });
    const teamIds = isConsole(u)
      ? world.teams.filter((t) => t.status === "active").map((t) => t.id)
      : [...ctx.coachedTeamIds(u)];
    for (const t of teamIds) out.push({ kind: "team", teamId: t as Id<"team"> });
    return out;
  }
  const mayUse = (u: User, o: FeedOwner) => feedOptions(u).some((x) => ownerKey(x) === ownerKey(o));
  const feedView = (f: CalendarFeed): CalendarFeedView => ({
    ...f,
    ownerName: ownerName(f.owner),
    active: feedIsActive(f),
  });

  function feedSessions(f: CalendarFeed) {
    const from = now().getTime() - 30 * DAY;
    const to = now().getTime() + 180 * DAY;
    const inWindow = world.events.filter(
      (e) => Date.parse(e.endsAt) >= from && Date.parse(e.startsAt) <= to,
    );
    const athleteTeams = (athleteId: string) =>
      new Set(
        world.enrollments
          .filter((x) => x.athleteId === athleteId && x.endedOn === null)
          .map((x) => x.teamId as string),
      );
    const firstName = (athleteId: string) =>
      world.athletes.find((a) => a.id === athleteId)?.firstName ?? "";
    let picked: { e: ScheduledEvent; names: string[] }[] = [];
    const o = f.owner;
    if (o.kind === "team")
      picked = inWindow.filter((e) => e.teamId === o.teamId).map((e) => ({ e, names: [] }));
    else if (o.kind === "coach")
      picked = inWindow
        .filter((e) => meta.get(e.id)?.coachStaffIds.includes(o.staffId))
        .map((e) => ({ e, names: [] }));
    else {
      const kids =
        o.kind === "athlete"
          ? [o.athleteId as string]
          : [...ctx.childIds(world.users.find((x) => x.id === o.userId)!)];
      const byTeam = new Map<string, string[]>();
      for (const k of kids)
        for (const t of athleteTeams(k)) byTeam.set(t, [...(byTeam.get(t) ?? []), firstName(k)]);
      picked = inWindow
        .filter((e) => byTeam.has(e.teamId))
        .map((e) => ({ e, names: byTeam.get(e.teamId)! }));
    }
    return picked.map(({ e, names }) => {
      const m = meta.get(e.id);
      const team = ctx.teamOr404(e.teamId);
      const t = sport(team.sportKey).terminology;
      return {
        id: e.id,
        start: e.startsAt,
        end: e.endsAt,
        status: e.status,
        kindLabel:
          e.kind === "match"
            ? t.event
            : e.kind === "training"
              ? t.training
              : e.kind === "trial"
                ? "Trial"
                : "Private session",
        teamName: team.name,
        venue: e.venue,
        version: m?.version ?? 1,
        updatedAt: m?.updatedAt ?? seedStamp,
        firstNames: names,
      };
    });
  }

  // --- sync state ----------------------------------------------------------------------------
  function syncState(u: User): CalendarSyncState {
    const s = staffOf(u);
    const visible = isConsole(u) ? links : links.filter((l) => l.staffId === s?.id);
    return {
      links: visible.map((l) => ({
        ...l,
        staffName: world.staff.find((x) => x.id === l.staffId)?.displayName ?? "Coach",
      })),
      overlayEnabled: overlayPrefs.get(u.id) ?? true,
      canConnect: Boolean(s),
      providers: CALENDAR_PROVIDERS.map((p) => ({
        provider: p,
        label: PROVIDER_LABEL[p],
        available: true,
      })),
    };
  }

  // --- annotations for EventSummary ------------------------------------------------------------
  /** Recurrence label for everyone; conflicts for staff only (never families). */
  function annotate(
    e: ScheduledEvent,
    u: User | null,
  ): Pick<EventSummary, "recurrence" | "conflicts"> {
    const ref = seriesRef(e);
    const out: Pick<EventSummary, "recurrence" | "conflicts"> = {
      recurrence: ref ? { seriesId: ref.id, label: ref.label } : null,
    };
    if (
      u &&
      (staffOf(u) || isConsole(u)) &&
      e.status === "scheduled" &&
      Date.parse(e.endsAt) > now().getTime()
    )
      out.conflicts = detectConflicts(slotOf(e), conflictCtx(false));
    return out;
  }

  const methods: SchedulingMethods = {
    scheduleBoard: (q) =>
      run((): ScheduleBoard => {
        const u = currentUser();
        // A coach reads the board for their own teams only (as the backend does); everyone
        // else needs the whole-academy console.
        const mine = isTeamScopedConsoleRole(consoleRole(u)) ? ctx.coachedTeamIds(u) : null;
        if (!mine) requireConsole(u);
        const from = Date.parse(q.from);
        const to = Date.parse(q.to);
        if (Number.isNaN(from) || Number.isNaN(to) || to <= from)
          throw new ApiError("invalid_argument", "A valid date range is required");
        if (to - from > 62 * DAY)
          throw new ApiError("invalid_argument", "Ask for at most 62 days at a time");
        const cctx = conflictCtx(false);
        const sessions = world.events
          .filter((e) => Date.parse(e.endsAt) > from && Date.parse(e.startsAt) < to)
          .filter((e) => !q.branchScopeId || e.branchScopeId === q.branchScopeId)
          .filter((e) => !q.teamId || e.teamId === q.teamId)
          .filter((e) => !mine || (e.teamId !== null && mine.has(e.teamId)))
          .filter((e) => !q.coachStaffId || meta.get(e.id)?.coachStaffIds.includes(q.coachStaffId))
          .filter(
            (e) =>
              !q.resourceId ||
              meta
                .get(e.id)
                ?.resourceIds.some((r) => resourcesOverlap(r, q.resourceId!, resources)),
          )
          .map((e) => boardSession(e, u, cctx));
        const syncing = new Set(
          links
            .filter((l) => l.status === "connected" && l.readFreeBusy)
            .map((l) => l.staffId as string),
        );
        return {
          from: new Date(from).toISOString(),
          to: new Date(to).toISOString(),
          timeZone: academyTz,
          sessions,
          resources: resources.filter(
            (r) => !q.branchScopeId || r.branchScopeId === q.branchScopeId,
          ),
          coaches: world.staff.map((s) => ({
            staffId: s.id,
            name: s.displayName,
            sports: s.sports,
            resourceId: resources.find((r) => r.staffId === s.id)?.id ?? null,
            syncsFreeBusy: syncing.has(s.id),
          })),
          teams: world.teams
            .filter((t) => t.status === "active" && (!mine || mine.has(t.id)))
            .map((t) => ({
              id: t.id,
              name: t.name,
              sportKey: t.sportKey,
              branchScopeId: t.branchScopeId,
              rosterSize: ctx.rosterIds(t.id).length,
              coachStaffIds: teamCoaches(t.id),
            })),
          branches: world.branches.map((b) => ({
            scopeId: b.scopeId,
            name: b.name,
            location: b.location ?? null,
          })),
          busy:
            q.includeBusy && (overlayPrefs.get(u.id) ?? true)
              ? busyVisible().filter(
                  (b) =>
                    Date.parse(b.end) > from &&
                    Date.parse(b.start) < to &&
                    (!q.coachStaffId || b.staffId === q.coachStaffId),
                )
              : [],
          season: calendar,
          canManage: canManage(u),
        };
      }),

    previewSessionMove: (input) =>
      run(() => {
        requireConsole(currentUser());
        return movePreview(input);
      }),

    async moveSession(input) {
      requireManage(currentUser());
      return idempotent("moveSession", input.idempotencyKey, (): SessionMoveResult => {
        const p = movePreview(input);
        if (p.blocked)
          throw new ApiError("failed_precondition", p.reason ?? "That time isn't available");
        if (p.needsAcknowledgement && !input.acknowledgeWarnings)
          throw new ApiError("failed_precondition", `Confirm to continue: ${p.reason}`);
        const e = eventOr404(input.eventId);
        const m = meta.get(e.id)!;
        const s = m.seriesId ? series.get(m.seriesId) : undefined;
        const durationMinutes = Math.round((Date.parse(p.end) - Date.parse(p.start)) / MINUTE);
        const scope = input.scope ?? "this";
        const applyDirect = () => {
          e.startsAt = p.start;
          e.endsAt = p.end;
          m.resourceIds = p.resourceIds;
          if (input.coachStaffIds) m.coachStaffIds = input.coachStaffIds;
          e.venue = venueLabel(p.resourceIds, e.venue);
          bump(e.id);
          world.events.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
        };
        if (!s || !m.key) {
          applyDirect();
          return { appliedScope: "this", changed: [e.id], created: [], cancelled: [] };
        }
        const startLocal = utcToLocal(p.start, s.timeZone);
        const change = {
          startLocal,
          durationMinutes,
          ...(input.resourceIds ? { resourceIds: input.resourceIds } : {}),
          ...(input.coachStaffIds ? { coachStaffIds: input.coachStaffIds } : {}),
        };
        const r = applySeriesEdit(s, m.key, scope, change, {
          now: now(),
          newSeriesId: newSeriesId(),
        });
        if (!r.ok) throw new ApiError("failed_precondition", r.reason);
        if (r.appliedScope === "this") {
          series.set(r.updated.id, r.updated);
          applyDirect();
          return { appliedScope: "this", changed: [e.id], created: [], cancelled: [] };
        }
        const delta = localMinutesBetween(m.key, startLocal);
        const res = rematerialize(
          s,
          r.updated,
          r.created,
          delta,
          r.appliedScope,
          "Removed from the series",
        );
        return { appliedScope: r.appliedScope, ...res };
      });
    },

    async cancelSession(input) {
      requireManage(currentUser());
      return idempotent("cancelSession", input.idempotencyKey, (): SessionMoveResult => {
        const reason = input.reason.trim();
        if (!reason) throw new ApiError("invalid_argument", "Give families a reason");
        const e = eventOr404(input.eventId);
        if (e.status !== "scheduled")
          throw new ApiError("failed_precondition", `This session is already ${e.status}`);
        if (Date.parse(e.startsAt) <= now().getTime())
          throw new ApiError("failed_precondition", "Past sessions aren't changed");
        const m = meta.get(e.id)!;
        const s = m.seriesId ? series.get(m.seriesId) : undefined;
        const scope = input.scope ?? "this";
        const cancelOne = () => {
          e.status = "cancelled";
          e.cancelReason = reason;
          bump(e.id);
        };
        if (!s || !m.key || scope === "this") {
          if (s && m.key) {
            const r = applySeriesEdit(
              s,
              m.key,
              "this",
              { cancel: { reason } },
              { now: now(), newSeriesId: newSeriesId() },
            );
            if (r.ok) series.set(r.updated.id, r.updated);
          }
          cancelOne();
          return { appliedScope: "this", changed: [], created: [], cancelled: [e.id] };
        }
        const r = applySeriesEdit(
          s,
          m.key,
          scope,
          { cancel: { reason } },
          { now: now(), newSeriesId: newSeriesId() },
        );
        if (!r.ok) {
          // First occurrence of the series: "following" = the whole remaining series.
          const future = world.events.filter(
            (x) =>
              meta.get(x.id)?.seriesId === s.id &&
              Date.parse(x.startsAt) >= Date.parse(e.startsAt) &&
              x.status === "scheduled",
          );
          for (const x of future) {
            x.status = "cancelled";
            x.cancelReason = reason;
            bump(x.id);
          }
          return {
            appliedScope: scope,
            changed: [],
            created: [],
            cancelled: future.map((x) => x.id),
          };
        }
        const res = rematerialize(s, r.updated, r.created, 0, r.appliedScope, reason);
        return { appliedScope: r.appliedScope, ...res };
      });
    },

    previewSessionDraft: (draft) =>
      run(() => {
        requireConsole(currentUser());
        const p = draftPreview(draft);
        const scheduled = p.occurrences.filter((o) => o.status === "scheduled");
        return {
          invalid: p.invalid,
          recurrenceText: p.recurrenceText,
          occurrences: p.occurrences,
          scheduled: scheduled.length,
          skipped: p.occurrences.length - scheduled.length,
          blocked: scheduled.filter((o) => o.conflicts.some((c) => c.severity === "block")).length,
          warned: scheduled.filter(
            (o) => o.conflicts.length > 0 && o.conflicts.every((c) => c.severity === "warn"),
          ).length,
        };
      }),

    async createSessions(input) {
      requireManage(currentUser());
      return idempotent("createSessions", input.idempotencyKey, () => {
        const p = draftPreview(input);
        if (p.invalid || !p.team)
          throw new ApiError("invalid_argument", p.invalid ?? "Invalid session");
        const scheduled = p.occurrences.filter((o) => o.status === "scheduled");
        if (scheduled.length === 0)
          throw new ApiError("failed_precondition", "No sessions fall inside the season");
        const blocked = scheduled.filter((o) => o.conflicts.some((c) => c.severity === "block"));
        if (blocked.length)
          throw new ApiError(
            "failed_precondition",
            `${blocked.length} session${blocked.length === 1 ? "" : "s"} can't be booked — ${blocked[0]!.conflicts[0]!.message}`,
          );
        if (!input.acknowledgeWarnings && scheduled.some((o) => o.conflicts.length))
          throw new ApiError(
            "failed_precondition",
            "Some sessions have warnings — review and confirm them",
          );
        let seriesId: Id<"series"> | null = null;
        if (p.series) {
          seriesId = newSeriesId();
          series.set(seriesId, { ...p.series, id: seriesId });
        }
        const eventIds = scheduled.map(
          (o) =>
            addEvent({
              team: p.team!,
              kind: input.kind,
              title: input.title.trim(),
              start: new Date(o.start),
              end: new Date(o.end),
              resourceIds: input.resourceIds,
              coachStaffIds: input.coachStaffIds,
              seriesId,
              key: seriesId ? o.startLocal : null,
              notes: input.notes ?? null,
            }).id,
        );
        return { seriesId, eventIds, skipped: p.occurrences.length - scheduled.length };
      });
    },

    calendarFeeds: () =>
      run(() => {
        const u = currentUser();
        const mine = feeds.filter((f) => f.createdBy === u.id);
        const options: FeedOwnerOption[] = feedOptions(u).map((o) => ({
          owner: o,
          label: feedLabel(o, ownerName(o)),
          feedId:
            mine.find((f) => feedIsActive(f) && ownerKey(f.owner) === ownerKey(o))?.id ?? null,
        }));
        return { feeds: mine.map(feedView), options };
      }),

    async createCalendarFeed(input) {
      const u = currentUser();
      if (!mayUse(u, input.owner))
        throw new ApiError("permission_denied", "You can't subscribe to that calendar");
      return idempotent("createCalendarFeed", input.idempotencyKey, () => {
        // One active feed per owner per person: a new link replaces (revokes) the old one.
        for (const f of feeds)
          if (
            f.createdBy === u.id &&
            feedIsActive(f) &&
            ownerKey(f.owner) === ownerKey(input.owner)
          )
            f.revokedAt = now().toISOString();
        const token = newFeedToken();
        const feed: CalendarFeed = {
          id: `cal_${String(++feedSeq).padStart(3, "0")}` as Id<"calendarFeed">,
          owner: input.owner,
          label: feedLabel(input.owner, ownerName(input.owner)),
          createdAt: now().toISOString(),
          createdBy: u.id,
          revokedAt: null,
          tokenHint: tokenHint(token),
          lastFetchedAt: null,
        };
        feeds.push(feed);
        feedHashes.set(feed.id, hashToken(token));
        const url = feedUrl(FEED_BASE, feed.id, token);
        return {
          feed: feedView(feed),
          url,
          webcalUrl: webcalUrl(url),
          googleUrl: googleSubscribeUrl(url),
        };
      });
    },

    async revokeCalendarFeed(input) {
      const u = currentUser();
      return idempotent("revokeCalendarFeed", input.idempotencyKey, () => {
        const f = feeds.find((x) => x.id === input.feedId && x.createdBy === u.id);
        if (!f) throw new ApiError("not_found", "Calendar link not found");
        if (feedIsActive(f)) f.revokedAt = now().toISOString();
        return feedView(f);
      });
    },

    calendarFeedIcs: (input) =>
      run(() => {
        const f = feeds.find((x) => x.id === input.feedId);
        // Same answer for unknown, revoked and wrong-token: nothing to probe.
        if (!f || !feedIsActive(f) || feedHashes.get(f.id) !== hashToken(input.token))
          throw new ApiError("not_found", "Calendar not found");
        f.lastFetchedAt = now().toISOString();
        return buildIcs({
          name: `${f.label} · Academorix`,
          timeZone: academyTz,
          events: feedEvents(feedSessions(f)),
          now: now(),
        });
      }),

    calendarSync: () => run(() => syncState(currentUser())),

    async connectCalendar(input) {
      const u = currentUser();
      const s = staffOf(u);
      if (!s)
        throw new ApiError(
          "permission_denied",
          "Only staff with a coaching profile connect a calendar",
        );
      if (!CALENDAR_PROVIDERS.includes(input.provider))
        throw new ApiError("invalid_argument", "Unknown calendar provider");
      return idempotent("connectCalendar", input.idempotencyKey, () => {
        const existing = links.find((l) => l.staffId === s.id && l.provider === input.provider);
        const stamp = now().toISOString();
        const fields = {
          status: "connected" as const,
          accountHint: maskAccount(u.email),
          connectedAt: stamp,
          lastSyncedAt: stamp,
          channelExpiresAt: new Date(now().getTime() + 7 * DAY).toISOString(),
          error: null,
        };
        if (existing) Object.assign(existing, fields);
        else
          links.push({
            id: `ccl_${++linkSeq}` as Id<"calendarLink">,
            staffId: s.id,
            provider: input.provider,
            pushSessions: true,
            readFreeBusy: true,
            ...fields,
          });
        return syncState(u);
      });
    },

    async disconnectCalendar(input) {
      const u = currentUser();
      return idempotent("disconnectCalendar", input.idempotencyKey, () => {
        const l = links.find((x) => x.id === input.linkId);
        const s = staffOf(u);
        if (!l || (l.staffId !== s?.id && !canManage(u)))
          throw new ApiError("not_found", "Calendar link not found");
        l.status = "disconnected";
        l.channelExpiresAt = null;
        // Busy blocks from a disconnected calendar are dropped, not kept.
        busy = busy.filter((b) => !(b.staffId === l.staffId && b.provider === l.provider));
        return syncState(u);
      });
    },

    async setCalendarSyncPrefs(input) {
      const u = currentUser();
      return idempotent("setCalendarSyncPrefs", input.idempotencyKey, () => {
        if (input.overlayEnabled !== undefined) overlayPrefs.set(u.id, input.overlayEnabled);
        if (input.linkId) {
          const l = links.find((x) => x.id === input.linkId);
          if (!l || l.staffId !== staffOf(u)?.id)
            throw new ApiError("not_found", "Calendar link not found");
          if (input.pushSessions !== undefined) l.pushSessions = input.pushSessions;
          if (input.readFreeBusy !== undefined) l.readFreeBusy = input.readFreeBusy;
        }
        return syncState(u);
      });
    },
  };

  return {
    methods,
    annotate,
    /** Test / seed access. */
    state: {
      resources,
      series,
      meta,
      links,
      feeds,
      calendar,
      get busy() {
        return busy;
      },
    },
  };
}
