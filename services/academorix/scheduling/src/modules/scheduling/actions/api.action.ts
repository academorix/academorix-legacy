import {
  canTransitionRsvp,
  detectConflicts,
  freeWindows,
  isWithin,
  MEDICAL_WINDOW,
  mergeBusy,
  resourcesOverlap,
  validateBreak,
  type EditScope,
  type FreeBusyBlock,
  type Id,
  type RsvpStatus,
} from "@academorix/domain";
import { fromPublicId, newPublicId, withScope, withTenant } from "@academorix/db";
import { api, type Header, type Query } from "encore.dev/api";
import { config, safety, settings, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { can, requirePermission, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { announce, recordChange } from "#lib/realtime/changes";
import { recordChanged } from "../../../../../../platform/live/src/infra/topics";
import { staffReadScope, type StaffReadScope } from "#lib/coach-scope";
import {
  admitSuspendedRegisterRead,
  SUSPENDED_REGISTER_READS_FLAG,
  suspendedError,
  suspendedRegisterRange,
  suspendedRegisterReader,
  suspendedRegisterSessionOpen,
} from "#lib/read-only";
import { allowedOn } from "#lib/relations";
import {
  blockedAudit,
  noAdultAudit,
  requireAdultInCharge,
  requireStaffCleared,
} from "#lib/staff-clearance";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { signEventPicture } from "./event-picture.action";
import { signSessionVenuePicture } from "./venue-picture.action";
import {
  BusyRow,
  EventRow,
  ResourceRow,
  RosterRow,
  RsvpRow,
  SeriesRow,
  TeamRow,
  type Event,
  type Team,
} from "../../../database/entities/entities";
import type { SessionChangedV1 } from "../../../infra/topics";
import { publishSessionChanges } from "../services/publish.service";
import {
  DAY,
  callerLinks,
  conflictWire,
  eventWire,
  loadCalendar,
  loadEngine,
  resourceOf,
  resourceWire,
  rsvpSummaries,
  rsvpWire,
  seriesById,
  seriesOf,
  seriesRef,
  slotOf,
  teamCoaches,
  teamRef,
  venueLabel,
  type CallerLinks,
} from "../services/model.service";
import {
  CALENDAR_KEYS,
  forgetCalendar,
  moveLegacyCalendar,
} from "../listeners/settings-read.listener";
import { getOrm } from "../../../database/orm";
import {
  addEvent,
  applyCancel,
  applyMove,
  draftEngine,
  draftPreview,
  lockCalendar,
  movePreview,
  requireACoach,
  type ChangeSet,
} from "../functions/sessions.function";
import type {
  CalendarBreakWire,
  EventDetailWire,
  EventSummaryWire,
  FreeBusyBlockWire,
  ResourceWire,
  RsvpWire,
  ScheduleBoardWire,
  SeasonCalendarWire,
  SessionCreateResultWire,
  SessionDraftPreviewWire,
  SessionDraftWire,
  SessionMovePreviewWire,
  SessionMoveResultWire,
} from "../functions/wire.function";
import { gate } from "../functions/gate.function";

// --- helpers ----------------------------------------------------------------------------------

const EDIT_SCOPES: readonly EditScope[] = ["this", "following", "all"];

function parseScope(s: string | undefined): EditScope {
  if (s === undefined) return "this";
  if (!(EDIT_SCOPES as readonly string[]).includes(s))
    throw coded.invalidArgument(
      "scheduling_scope_is_this_following_all",
      "scope is this | following | all",
    );
  return s as EditScope;
}

/** Console staff see sessions under their grants; families / athletes see their own teams'. */
/**
 * Where the caller's staff session reads reach: teams under a grant with `teams.view`
 * (unconditional) plus the team nodes they hold a coach grant on — never every granted path
 * (a coach who is also a parent holds a tenant-wide guardian grant). Narrowed by X-Scope-Path.
 */
function sessionReach(a: AuthData): StaffReadScope {
  return staffReadScope(a, "teams.view");
}

/** Staff on this session's team: under the (un-narrowed) staff reach. */
function staffOn(a: AuthData, scopePath: string): boolean {
  const r = staffReadScope({ ...a, activeScopePath: null }, "teams.view");
  return r.paths.some((p) => isWithin(scopePath, p));
}

/** Staff with calendar free/busy in the loaded window. */
function busyStaff(busy: readonly { staffId: string }[] | undefined): Set<string> {
  return new Set((busy ?? []).map((b) => b.staffId));
}

/** The board's coach lanes: every coach of a visible team (names from the team read model). */
function boardCoaches(
  teams: readonly Team[],
  resources: readonly { id: string; kind: string; staffId: string | null }[],
  syncing: ReadonlySet<string>,
) {
  const out = new Map<string, { staffId: string; name: string; sports: Set<string> }>();
  for (const t of teams)
    for (const c of t.coaches ?? []) {
      const prev = out.get(c.staffId);
      if (prev) prev.sports.add(t.sportKey);
      else out.set(c.staffId, { staffId: c.staffId, name: c.name, sports: new Set([t.sportKey]) });
    }
  return [...out.values()]
    .sort((x, y) => x.name.localeCompare(y.name))
    .map((c) => ({
      staffId: c.staffId,
      name: c.name,
      sports: [...c.sports].sort(),
      resourceId: resources.find((r) => r.staffId === c.staffId)?.id ?? null,
      syncsFreeBusy: syncing.has(c.staffId),
    }));
}

/** Branches of the visible teams, with a location when one of their spaces has one. */
function boardBranches(
  teams: readonly Team[],
  resources: readonly { branchScopeId: string; location?: { lat: number; lng: number } | null }[],
  only: string | undefined,
) {
  const out = new Map<string, { scopeId: string; name: string }>();
  for (const t of teams)
    if (t.branchScopeId && !out.has(t.branchScopeId))
      out.set(t.branchScopeId, { scopeId: t.branchScopeId, name: t.branchName });
  return [...out.values()]
    .filter((b) => !only || b.scopeId === only)
    .sort((x, y) => x.name.localeCompare(y.name))
    .map((b) => ({
      ...b,
      location:
        resources.find((r) => r.branchScopeId === b.scopeId && r.location)?.location ?? null,
    }));
}

/** A ScopeContext whose paths are the staff reach (for withScope). */
function reachContext(a: AuthData & { tenantID: string }, reach: StaffReadScope) {
  return { tenantID: a.tenantID, grantedPaths: reach.paths, activeScopePath: null };
}

const canManageAt = (a: AuthData, path: string) => can(a, "events.manage", path);

async function publishChanges(
  a: AuthData & { tenantID: string },
  kind: SessionChangedV1["kind"],
  events: readonly Event[],
  opts: {
    previous?: Map<string, { start: string; end: string }>;
    reason?: string | null;
    athleteIds?: (e: Event) => string[];
  } = {},
) {
  await publishSessionChanges(a.tenantID, kind, events, opts);
}

async function eventVisible(
  a: AuthData,
  links: CallerLinks,
  e: Event,
  childTeams: Set<string>,
): Promise<boolean> {
  if (staffOn(a, e.scopePath)) return true;
  return childTeams.has(e.teamId);
}

async function teamsOfAthletes(
  em: Parameters<Parameters<typeof withTenant>[2]>[0],
  athleteIds: readonly string[],
) {
  if (!athleteIds.length) return new Map<string, string[]>();
  const rows = await em.find(RosterRow, { athleteId: { $in: athleteIds as never[] } });
  const out = new Map<string, string[]>();
  for (const r of rows) out.set(r.teamId, [...(out.get(r.teamId) ?? []), r.athleteId]);
  return out;
}

// --- board --------------------------------------------------------------------------------------

interface BoardRequest {
  from: Query<"from">;
  to: Query<"to">;
  branchScopeId?: Query<"branchScopeId">;
  teamId?: Query<"teamId">;
  coachStaffId?: Query<"coachStaffId">;
  resourceId?: Query<"resourceId">;
  includeBusy?: Query<boolean, "includeBusy">;
}

/** The console agenda: sessions under the caller's grants with live conflicts. `console.access`. */
export const scheduleBoard = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/schedule/board" },
  async (q: BoardRequest): Promise<ScheduleBoardWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("schedule", a.tenantID);
      requirePermission(a, "console.access", null);
      const from = Date.parse(q.from);
      const to = Date.parse(q.to);
      if (Number.isNaN(from) || Number.isNaN(to) || to <= from)
        throw coded.invalidArgument(
          "scheduling_valid_date_range_is_required",
          "a valid date range is required",
        );
      if (to - from > 62 * DAY)
        throw coded.invalidArgument(
          "scheduling_ask_for_at_most_62_days",
          "ask for at most 62 days at a time",
        );
      const orm = await getOrm();
      const eng = await withTenant(orm, a, (em) =>
        loadEngine(em, a.tenantID, new Date(from), new Date(to)),
      );
      const reach = sessionReach(a);
      const inReach = (path: string) => reach.paths.some((p) => isWithin(path, p));
      return withScope(orm, reachContext(a, reach), async (em) => {
        const where: Record<string, unknown> = {
          startsAt: { $lt: new Date(to) },
          endsAt: { $gt: new Date(from) },
        };
        if (q.teamId) where.teamId = q.teamId;
        if (q.branchScopeId) where.branchScopeId = q.branchScopeId;
        let rows = await em.find(EventRow, where, { orderBy: { startsAt: "asc" } });
        if (q.coachStaffId) rows = rows.filter((e) => e.coachStaffIds.includes(q.coachStaffId!));
        if (q.resourceId)
          rows = rows.filter((e) =>
            e.resourceIds.some((r) =>
              resourcesOverlap(r as Id<"resource">, q.resourceId as Id<"resource">, eng.resources),
            ),
          );
        const summaries = await rsvpSummaries(
          em,
          rows.map((e) => e.id),
        );
        const series = await seriesById(
          em,
          rows.map((e) => e.seriesId),
        );
        const now = Date.now();
        const teams = [...eng.teams.values()].filter(
          (t) => t.status === "active" && inReach(t.scopePath),
        );
        const teamRows = await em.find(
          TeamRow,
          { id: { $in: teams.map((t) => t.id) as never[] } },
          { filters: { scope: false } },
        );
        const busy: FreeBusyBlockWire[] = q.includeBusy
          ? mergeBusy((eng.ctx.busy ?? []) as FreeBusyBlock[])
              .filter(
                (b) =>
                  Date.parse(b.end) > from &&
                  Date.parse(b.start) < to &&
                  (!q.coachStaffId || b.staffId === q.coachStaffId),
              )
              .map((b) => ({
                staffId: b.staffId,
                start: b.start,
                end: b.end,
                provider: b.provider,
              }))
          : [];
        return {
          from: new Date(from).toISOString(),
          to: new Date(to).toISOString(),
          timeZone: eng.calendar.timeZone,
          sessions: rows.map((e) => {
            const team = eng.teams.get(e.teamId);
            const live = e.status === "scheduled" && e.endsAt.getTime() > now;
            return {
              eventId: e.id,
              title: e.title,
              kind: e.kind,
              status: e.status,
              teamId: e.teamId,
              teamName: team?.name ?? "",
              sportKey: e.sportKey,
              branchScopeId: e.branchScopeId ?? e.scopeId,
              branchName: team?.branchName ?? "",
              start: e.startsAt.toISOString(),
              end: e.endsAt.toISOString(),
              venue: e.venue,
              resourceIds: [...e.resourceIds],
              coachStaffIds: [...e.coachStaffIds],
              rosterSize: eng.rosters[e.teamId]?.length ?? 0,
              rsvp: summaries.get(e.id) ?? { confirmed: 0, declined: 0, pending: 0, total: 0 },
              series: seriesRef(e.seriesId ? series.get(e.seriesId) : undefined, e.occurrenceKey),
              conflicts: live ? detectConflicts(slotOf(e), eng.ctx).map(conflictWire) : [],
              canEdit:
                canManageAt(a, e.scopePath) &&
                e.status === "scheduled" &&
                e.startsAt.getTime() > now,
              version: e.version,
            };
          }),
          resources: eng.resources
            .filter((r) => !q.branchScopeId || r.branchScopeId === q.branchScopeId)
            .map(resourceWire),
          coaches: boardCoaches(teamRows, eng.resources, busyStaff(eng.ctx.busy)),
          teams: teams.map((t) => ({
            id: t.id,
            name: t.name,
            sportKey: t.sportKey,
            branchScopeId: t.branchScopeId ?? t.scopeId,
            rosterSize: eng.rosters[t.id]?.length ?? 0,
            coachStaffIds: [...t.coachStaffIds],
          })),
          branches: boardBranches(teamRows, eng.resources, q.branchScopeId),
          busy,
          season: eng.calendar.season,
          canManage: can(a, "events.manage", null),
        };
      });
    }),
);

// --- move / resize / cancel -----------------------------------------------------------------------

interface MovePreviewRequest {
  eventId: string;
  start: string;
  end: string;
  resourceIds?: string[];
  coachStaffIds?: string[];
}

async function loadForEdit(
  em: Parameters<Parameters<typeof withTenant>[2]>[0],
  a: AuthData,
  eventId: string,
) {
  const e = await em.findOne(EventRow, { id: eventId as never });
  if (!e || !staffOn(a, e.scopePath))
    throw coded.notFound("scheduling_session_not_found", "session not found");
  const team = await em.findOne(TeamRow, { id: e.teamId as never });
  if (!team) throw coded.notFound("scheduling_team_not_found", "team not found");
  const s = e.seriesId ? await em.findOne(SeriesRow, { id: e.seriesId as never }) : null;
  return { e, team, series: s ? seriesOf(s) : null };
}

/**
 * Safety's vetting gate on session coaches (§14.6, row 2.56). Only coaches newly put on the
 * session who aren't the team's coaches are asked: team coaches passed the gate when tenancy put
 * them on the team, and safety still blocks a lapsed coach at session start.
 */
async function requireSessionCoachesCleared(
  a: AuthData & { tenantID: string },
  team: { scopePath: string; coachStaffIds: readonly string[] },
  coachStaffIds: readonly string[],
  already: readonly string[],
): Promise<void> {
  await requireStaffCleared(
    coachStaffIds.filter((id) => !team.coachStaffIds.includes(id) && !already.includes(id)),
    (r) => safety.staffClearance(r),
    (b) => recordAudit(a, a.tenantID, blockedAudit(team.scopePath, "session", b)),
  );
}

/**
 * ACA-1372 (CTO ruling 27 Nov, final 2 Dec): staff under 18 and volunteers are never the only
 * adult in charge of a session. `coachStaffIds` is the session's whole staff after the change
 * (team coaches included); safety answers who may be in charge. Refused with
 * `staff_no_adult_in_charge` and audited as `staff.assignment_blocked` (rule adult_in_charge).
 */
async function requireSessionAdultInCharge(
  a: AuthData & { tenantID: string },
  scopePath: string,
  coachStaffIds: readonly string[],
): Promise<void> {
  await requireAdultInCharge(
    coachStaffIds,
    (r) => safety.staffClearance(r),
    (ids) => recordAudit(a, a.tenantID, noAdultAudit(scopePath, "session", ids)),
  );
}

/** What a move / resize would do (no writes). Blocking conflicts refuse; warnings need a yes. */
export const previewSessionMove = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/schedule/move/preview" },
  async (req: MovePreviewRequest): Promise<SessionMovePreviewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("schedule", a.tenantID);
      requirePermission(a, "console.access", null);
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const { e, series } = await loadForEdit(em, a, req.eventId);
        const now = new Date();
        const eng = await loadEngine(em, a.tenantID, new Date(req.start), new Date(req.end), {
          now,
        });
        return movePreview(e, series, req, eng, now);
      });
    }),
);

interface MoveRequest extends MovePreviewRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  scope?: string;
  acknowledgeWarnings?: boolean;
  /** Optimistic lock: the session's `version` the editor saw. */
  expectedVersion?: number;
}

/** Move / resize a session (or its series, by scope). `events.manage` on the team. */
export const moveSession = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/schedule/move" },
  async (req: MoveRequest): Promise<SessionMoveResultWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("schedule", a.tenantID);
      const scope = parseScope(req.scope);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "moveSession",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const previous = new Map<string, { start: string; end: string }>();
          const res = await withTenant(orm, a, async (em) => {
            await lockCalendar(em, a.tenantID);
            const { e, team, series } = await loadForEdit(em, a, req.eventId);
            requirePermission(a, "events.manage", e.scopePath);
            // The moved session keeps (or is given) a coach, also one saved before the rule
            // (ACA-2202): refused here with the coded error, before the conflict check.
            requireACoach(req.coachStaffIds ?? e.coachStaffIds);
            if (req.coachStaffIds)
              await requireSessionCoachesCleared(a, team, req.coachStaffIds, e.coachStaffIds);
            await requireSessionAdultInCharge(a, e.scopePath, req.coachStaffIds ?? e.coachStaffIds);
            if (req.expectedVersion !== undefined && req.expectedVersion !== e.version)
              throw coded.aborted(
                "scheduling_someone_else_changed_this_session_reload",
                "someone else changed this session — reload and try again",
              );
            const now = new Date();
            const eng = await loadEngine(em, a.tenantID, new Date(req.start), new Date(req.end), {
              now,
            });
            const p = movePreview(e, series, req, eng, now);
            if (p.blocked)
              throw coded.failedPrecondition(
                "scheduling_failed_precondition",
                p.reason ?? "that time isn't available",
              );
            if (p.needsAcknowledgement && !req.acknowledgeWarnings)
              throw coded.failedPrecondition(
                "scheduling_confirm_to_continue",
                `confirm to continue: ${p.reason}`,
              );
            const future = series
              ? await em.find(EventRow, { seriesId: series.id as never, startsAt: { $gt: now } })
              : [e];
            for (const x of future)
              previous.set(x.id, { start: x.startsAt.toISOString(), end: x.endsAt.toISOString() });
            const r = await applyMove(
              em,
              a.tenantID,
              e,
              team,
              series,
              p,
              { ...req, scope },
              eng,
              now,
            );
            await em.flush();
            return r;
          });
          await afterChange(a, res, previous, "session.moved", null);
          return {
            appliedScope: res.appliedScope,
            changed: res.changed.map((e) => e.id),
            created: res.created.map((e) => e.id),
            cancelled: res.cancelled.map((e) => e.id),
          };
        },
      );
    }),
);

async function afterChange(
  a: AuthData & { tenantID: string },
  res: ChangeSet,
  previous: Map<string, { start: string; end: string }>,
  action: "session.moved" | "session.cancelled",
  reason: string | null,
) {
  await publishChanges(a, "moved", res.changed, { previous });
  await publishChanges(a, "created", res.created);
  await publishChanges(a, "cancelled", res.cancelled, { reason });
  const first = res.changed[0] ?? res.cancelled[0] ?? res.created[0];
  if (first)
    await recordAudit(a, a.tenantID, {
      action,
      scopePath: first.scopePath,
      target: { type: "session", id: first.id, label: first.title, eventId: first.id },
      changes: [
        ...(previous.get(first.id)
          ? [
              {
                field: "startsAt",
                before: previous.get(first.id)!.start,
                after: first.startsAt.toISOString(),
                class: "public",
              },
            ]
          : []),
        {
          field: "sessions",
          after: {
            changed: res.changed.length,
            created: res.created.length,
            cancelled: res.cancelled.length,
          },
          class: "public",
        },
      ],
      reason,
    });
}

interface CancelRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  eventId: string;
  scope?: string;
  reason: string;
}

/**
 * Cancel a session (or this-and-following / all of its series). `events.manage` on the
 * team, or `events.cancel` (head coaches, their own teams).
 */
export const cancelSession = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/schedule/cancel" },
  async (req: CancelRequest): Promise<SessionMoveResultWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("schedule", a.tenantID);
      const scope = parseScope(req.scope);
      const reason = req.reason.trim();
      if (!reason)
        throw coded.invalidArgument("scheduling_give_families_reason", "give families a reason");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "cancelSession",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const res = await withTenant(orm, a, async (em) => {
            await lockCalendar(em, a.tenantID);
            const { e, team, series } = await loadForEdit(em, a, req.eventId);
            const obj = { type: "event", id: e.id, scopePath: e.scopePath, ownerIds: [e.teamId] };
            if (!canManageAt(a, e.scopePath) && !allowedOn(a, "events.cancel", obj))
              throw coded.permissionDenied(
                "scheduling_only_managers_and_head_coaches_cancel",
                "only managers and head coaches cancel sessions",
              );
            if (e.status !== "scheduled")
              throw coded.failedPrecondition(
                "scheduling_this_session_is_already",
                `this session is already ${e.status}`,
              );
            const now = new Date();
            if (e.startsAt.getTime() <= now.getTime())
              throw coded.failedPrecondition(
                "scheduling_past_sessions_are_not_changed",
                "past sessions aren't changed",
              );
            const eng = await loadEngine(em, a.tenantID, now, new Date(now.getTime() + DAY), {
              now,
            });
            const r = await applyCancel(em, a.tenantID, e, team, series, scope, reason, eng, now);
            await em.flush();
            return r;
          });
          await afterChange(a, res, new Map(), "session.cancelled", reason);
          return {
            appliedScope: res.appliedScope,
            changed: res.changed.map((e) => e.id),
            created: res.created.map((e) => e.id),
            cancelled: res.cancelled.map((e) => e.id),
          };
        },
      );
    }),
);

// --- new sessions -----------------------------------------------------------------------------------

/** The stepped "New session" flow's review: every occurrence with its conflicts. */
export const previewSessionDraft = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/schedule/sessions/preview" },
  async (draft: SessionDraftWire): Promise<SessionDraftPreviewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("schedule", a.tenantID);
      requirePermission(a, "console.access", null);
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const now = new Date();
        const eng = await draftEngine(em, a.tenantID, now);
        const team = eng.teams.get(draft.teamId);
        const p = draftPreview(
          draft,
          team && staffOn(a, team.scopePath) ? team : undefined,
          eng,
          now,
        );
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
      });
    }),
);

interface CreateSessionsRequest extends SessionDraftWire {
  idempotencyKey: Header<"Idempotency-Key">;
  acknowledgeWarnings?: boolean;
}

/** Create a one-off session or a series (materialised to the season's end). `events.manage`. */
export const createSessions = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/schedule/sessions" },
  async (req: CreateSessionsRequest): Promise<SessionCreateResultWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("schedule", a.tenantID);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "createSessions",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const { created, seriesId, skipped } = await withTenant(orm, a, async (em) => {
            await lockCalendar(em, a.tenantID);
            const now = new Date();
            const eng = await draftEngine(em, a.tenantID, now);
            const team = eng.teams.get(req.teamId);
            if (!team || !staffOn(a, team.scopePath))
              throw coded.notFound("scheduling_team_not_found", "team not found");
            requirePermission(a, "events.manage", team.scopePath);
            requireACoach(req.coachStaffIds);
            await requireSessionCoachesCleared(a, team, req.coachStaffIds ?? [], []);
            await requireSessionAdultInCharge(a, team.scopePath, req.coachStaffIds ?? []);
            const p = draftPreview(req, team, eng, now);
            if (p.invalid) throw coded.invalidArgument("scheduling_invalid_argument", p.invalid);
            const scheduled = p.occurrences.filter((o) => o.status === "scheduled");
            if (scheduled.length === 0)
              throw coded.failedPrecondition(
                "scheduling_no_sessions_fall_inside_season",
                "no sessions fall inside the season",
              );
            const blocked = scheduled.filter((o) =>
              o.conflicts.some((c) => c.severity === "block"),
            );
            if (blocked.length)
              throw coded.failedPrecondition(
                "scheduling_session_cannot_be_booked",
                `${blocked.length} session${blocked.length === 1 ? "" : "s"} can't be booked — ${blocked[0]!.conflicts[0]!.message}`,
              );
            if (!req.acknowledgeWarnings && scheduled.some((o) => o.conflicts.length))
              throw coded.failedPrecondition(
                "scheduling_some_sessions_have_warnings_review",
                "some sessions have warnings — review and confirm them",
              );
            let newSeriesId: string | null = null;
            if (p.series) {
              newSeriesId = newPublicId("series");
              em.create(SeriesRow, {
                id: newSeriesId as never,
                tenantId: a.tenantID as never,
                scopeId: team.scopeId,
                scopePath: team.scopePath,
                teamId: team.id as never,
                kind: p.series.kind,
                title: p.series.title,
                timeZone: p.series.timeZone,
                startLocal: p.series.startLocal,
                durationMinutes: p.series.durationMinutes,
                rrule: p.series.rrule,
                resourceIds: [...p.series.resourceIds],
                coachStaffIds: [...p.series.coachStaffIds],
                skipBreaks: p.series.skipBreaks,
                exceptions: {},
                rsvp: p.series.rsvp,
                version: 1,
                createdAt: now,
                updatedAt: now,
              });
            }
            const venue = venueLabel(req.resourceIds, eng.resources, "To be confirmed");
            const createdEvents: Event[] = [];
            for (const o of scheduled)
              createdEvents.push(
                await addEvent(em, a.tenantID, {
                  team,
                  kind: req.kind,
                  title: req.title.trim(),
                  start: new Date(o.start),
                  end: new Date(o.end),
                  resourceIds: req.resourceIds,
                  coachStaffIds: req.coachStaffIds,
                  seriesId: newSeriesId,
                  key: newSeriesId ? o.startLocal : null,
                  notes: req.notes ?? null,
                  venue,
                }),
              );
            await em.flush();
            return {
              created: createdEvents,
              seriesId: newSeriesId,
              skipped: p.occurrences.length - scheduled.length,
            };
          });
          await publishChanges(a, "created", created);
          const first = created[0]!;
          await recordAudit(a, a.tenantID, {
            action: "session.created",
            scopePath: first.scopePath,
            target: { type: "session", id: first.id, label: first.title, eventId: first.id },
            changes: [
              { field: "sessions", after: created.length, class: "public" },
              { field: "seriesId", after: seriesId, class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return { seriesId, eventIds: created.map((e) => e.id), skipped };
        },
      );
    }),
);

// --- late coach assignment (ACA-2202) ---------------------------------------------------------------

interface AssignSessionCoachRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  eventId: string;
  staffId: string;
}

interface AssignSessionCoachResult {
  eventId: string;
  coachStaffIds: string[];
  /** false when the coach was already on the session (nothing changed, nothing audited). */
  added: boolean;
}

/**
 * Put a coach on a session, also one that has already started (ACA-2202): the cover coach who
 * runs it is then the on-duty coach for its children (medical card and emergency plan, inside
 * the window, every read audited as before). `events.manage` on the session (a branch manager or
 * an admin); the coach passes safety's vetting gate unless they coach the team; open until the
 * medical window closes (30 minutes after the end), never on a cancelled or completed session.
 * Audited as `session.coach_assigned` with the actor, the session and the coach: ids only.
 */
export const assignSessionCoach = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/schedule/sessions/:eventId/coaches",
  },
  async (req: AssignSessionCoachRequest): Promise<AssignSessionCoachResult> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("schedule", a.tenantID);
      fromPublicId("staff", req.staffId);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "assignSessionCoach",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const res = await withTenant(orm, a, async (em) => {
            await lockCalendar(em, a.tenantID);
            const { e, team } = await loadForEdit(em, a, req.eventId);
            requirePermission(a, "events.manage", e.scopePath);
            if (e.status !== "scheduled")
              throw coded.failedPrecondition(
                "scheduling_this_session_is_already",
                `this session is already ${e.status}`,
              );
            const closes = e.endsAt.getTime() + MEDICAL_WINDOW.afterMinutes * 60_000;
            if (Date.now() > closes)
              throw coded.failedPrecondition(
                "scheduling_past_sessions_are_not_changed",
                "past sessions aren't changed",
              );
            if (e.coachStaffIds.includes(req.staffId)) return { e, added: false };
            await requireSessionCoachesCleared(a, team, [req.staffId], e.coachStaffIds);
            await requireSessionAdultInCharge(a, e.scopePath, [...e.coachStaffIds, req.staffId]);
            e.coachStaffIds = [...e.coachStaffIds, req.staffId];
            e.version += 1;
            e.updatedAt = new Date();
            await em.flush();
            return { e, added: true };
          });
          if (res.added) {
            await announce(
              recordChanged.publish(
                recordChange(a.tenantID, res.e.scopePath, "event", res.e.id, "update"),
              ),
            );
            await recordAudit(a, a.tenantID, {
              action: "session.coach_assigned",
              scopePath: res.e.scopePath,
              target: { type: "session", id: res.e.id, label: res.e.title, eventId: res.e.id },
              changes: [
                { field: "coachStaffId", after: req.staffId, class: "internal" },
                {
                  field: "started",
                  after: res.e.startsAt.getTime() <= Date.now(),
                  class: "public",
                },
              ],
              idempotencyKey: req.idempotencyKey,
            });
          }
          return {
            eventId: res.e.id,
            coachStaffIds: [...res.e.coachStaffIds],
            added: res.added,
          };
        },
      );
    }),
);

// --- events for the apps ------------------------------------------------------------------------------

interface EventsRequest {
  from: Query<"from">;
  to: Query<"to">;
  teamId?: Query<"teamId">;
  athleteId?: Query<"athleteId">;
  /**
   * The app persona asking (`coach` | `family` | `athlete`). A person who is staff and a parent
   * sees their children's sessions in the family view and their teams' in the coach view.
   * Omitted: staff reach when the caller has one, else the family view. Never widens access.
   */
  view?: Query<"view">;
  /** Only sessions of this kind (`training` | `match` | `trial` | `private_session`). */
  kind?: Query<"kind">;
}

const EVENT_KINDS = ["training", "match", "trial", "private_session"];

/**
 * ACA-3482: a suspended academy's coach still takes the register, so the session and the session
 * list carry `safety-read` and answer while suspended only behind `safety.suspendedRegisterReads`
 * (lib/read-only.ts `admitSuspendedRegisterRead`); the list then keeps to the register window.
 * ACA-3967: the exemption is the coach's register only. While suspended, a family or athlete view
 * is refused (`academy_suspended`; a family's own child's safety reads are the safety services'),
 * and one session answers only inside the register window.
 */
const registerReadsFlag = () =>
  config.platformCapabilityFlag({ key: SUSPENDED_REGISTER_READS_FLAG });

/**
 * Sessions for the signed-in person: staff see what their grants cover; guardians and
 * athletes see their children's / their own teams (with their RSVPs as `mine`).
 */
export const events = api(
  {
    expose: true,
    tags: ["safety-read"],
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/events",
  },
  async (q: EventsRequest): Promise<{ items: EventSummaryWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const suspended = await admitSuspendedRegisterRead(a.tenantStatus, registerReadsFlag);
      await gate.requireModule("schedule", a.tenantID);
      const from = Date.parse(q.from);
      const to = Date.parse(q.to);
      if (Number.isNaN(from) || Number.isNaN(to) || to <= from)
        throw coded.invalidArgument(
          "scheduling_valid_date_range_is_required",
          "a valid date range is required",
        );
      if (to - from > 93 * DAY)
        throw coded.invalidArgument(
          "scheduling_ask_for_at_most_93_days",
          "ask for at most 93 days at a time",
        );
      if (q.kind !== undefined && !EVENT_KINDS.includes(q.kind))
        throw coded.invalidArgument("scheduling_unknown_session_kind", "unknown session kind");
      const reach = sessionReach(a);
      const familyView = q.view === "family" || q.view === "athlete";
      const staff = !familyView && reach.staff.length + reach.coach.length > 0;
      // ACA-3967: suspended, only the register's reader (staff reach); a family view gets nothing.
      if (suspended && !suspendedRegisterReader({ staff })) throw suspendedError();
      // Suspended: only the register window of what was asked (the rest of the schedule is closed).
      const range = suspended ? suspendedRegisterRange({ from, to }, Date.now()) : { from, to };
      if (!range) return { items: [] };
      const orm = await getOrm();
      const read = <T>(fn: (em: Parameters<Parameters<typeof withTenant>[2]>[0]) => Promise<T>) =>
        staff ? withScope(orm, reachContext(a, reach), fn) : withTenant(orm, a, fn);
      return read(async (em) => {
        const links = await callerLinks(em, a);
        const mineIds = [...links.childIds, ...(links.athleteId ? [links.athleteId] : [])];
        const byTeam = await teamsOfAthletes(
          em,
          q.athleteId ? mineIds.filter((x) => x === q.athleteId) : mineIds,
        );
        const where: Record<string, unknown> = {
          startsAt: { $lt: new Date(range.to) },
          endsAt: { $gt: new Date(range.from) },
        };
        if (q.teamId) where.teamId = q.teamId;
        if (q.kind) where.kind = q.kind;
        if (!staff)
          where.teamId = {
            $in: q.teamId ? [...byTeam.keys()].filter((t) => t === q.teamId) : [...byTeam.keys()],
          };
        const rows = await em.find(EventRow, where, { orderBy: { startsAt: "asc" }, limit: 500 });
        return { items: await summarize(em, a, rows, links, staff) };
      });
    }),
);

async function summarize(
  em: Parameters<Parameters<typeof withTenant>[2]>[0],
  a: AuthData & { tenantID: string },
  rows: Event[],
  links: CallerLinks,
  staff: boolean,
): Promise<EventSummaryWire[]> {
  if (!rows.length) return [];
  const teams = new Map(
    (
      await em.find(TeamRow, { id: { $in: [...new Set(rows.map((e) => e.teamId))] as never[] } })
    ).map((t) => [t.id as string, t]),
  );
  const summaries = await rsvpSummaries(
    em,
    rows.map((e) => e.id),
  );
  const series = await seriesById(
    em,
    rows.map((e) => e.seriesId),
  );
  const mineIds = [...links.childIds, ...(links.athleteId ? [links.athleteId] : [])];
  const mine = mineIds.length
    ? await em.find(RsvpRow, {
        eventId: { $in: rows.map((e) => e.id) as never[] },
        athleteId: { $in: mineIds as never[] },
      })
    : [];
  const names = mineIds.length
    ? new Map(
        (await em.find(RosterRow, { athleteId: { $in: mineIds as never[] } })).map((r) => [
          r.athleteId as string,
          { firstName: r.firstName, lastName: r.lastName },
        ]),
      )
    : new Map<string, { firstName: string; lastName: string }>();
  const eng = staff
    ? await loadEngine(em, a.tenantID, rows[0]!.startsAt, rows.at(-1)!.endsAt)
    : null;
  return rows.map((e) => {
    const t = teams.get(e.teamId);
    const s = e.seriesId ? series.get(e.seriesId) : undefined;
    const ref = seriesRef(s, e.occurrenceKey);
    return {
      event: eventWire(e),
      team: t
        ? teamRef(t)
        : { id: e.teamId, name: "", sportKey: e.sportKey, ageGroup: "", level: "" },
      branchName: t?.branchName ?? "",
      rsvp: summaries.get(e.id) ?? { confirmed: 0, declined: 0, pending: 0, total: 0 },
      mine: mine
        .filter((r) => r.eventId === e.id)
        .map((r) => ({
          ...rsvpWire(r),
          athlete: {
            id: r.athleteId,
            firstName: names.get(r.athleteId)?.firstName ?? "",
            lastName: names.get(r.athleteId)?.lastName ?? "",
            photoUrl: null,
          },
        })),
      recurrence: ref ? { seriesId: ref.id, label: ref.label } : null,
      ...(eng
        ? {
            conflicts:
              e.status === "scheduled" ? detectConflicts(slotOf(e), eng.ctx).map(conflictWire) : [],
          }
        : {}),
    };
  });
}

/** One session. Families see only their own children's invitations; not_found outside access. */
export const event = api(
  {
    expose: true,
    tags: ["safety-read"],
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/events/:id",
  },
  async ({ id }: { id: string }): Promise<EventDetailWire> =>
    guard(async () => {
      const a = tenantCaller();
      // ACA-3482: the register's session; suspended, only behind the flag.
      const suspended = await admitSuspendedRegisterRead(a.tenantStatus, registerReadsFlag);
      await gate.requireModule("schedule", a.tenantID);
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const e = await em.findOne(EventRow, { id: id as never });
        const links = await callerLinks(em, a);
        const mineIds = [...links.childIds, ...(links.athleteId ? [links.athleteId] : [])];
        const byTeam = await teamsOfAthletes(em, mineIds);
        if (!e || !(await eventVisible(a, links, e, new Set(byTeam.keys()))))
          throw coded.notFound("scheduling_session_not_found", "session not found");
        const staff = staffOn(a, e.scopePath);
        // ACA-3967: suspended, only the coach's register (staff on the session's team) and only a
        // session inside the register window; a family, or any other session, stays closed.
        if (
          suspended &&
          (!suspendedRegisterReader({ staff }) ||
            !suspendedRegisterSessionOpen(
              {
                startsAt: new Date(e.startsAt).getTime(),
                endsAt: new Date(e.endsAt).getTime(),
              },
              Date.now(),
            ))
        )
          throw suspendedError();
        const [summary] = await summarize(em, a, [e], links, staff);
        const rsvps = await em.find(RsvpRow, {
          eventId: e.id as never,
          ...(staff ? {} : { athleteId: { $in: mineIds as never[] } }),
        });
        const roster = new Map(
          (await em.find(RosterRow, { teamId: e.teamId as never })).map((r) => [
            r.athleteId as string,
            r,
          ]),
        );
        const manage =
          staff &&
          (canManageAt(a, e.scopePath) ||
            allowedOn(a, "rsvp.chase", {
              type: "event",
              id: e.id,
              scopePath: e.scopePath,
              ownerIds: [e.teamId],
            }));
        return {
          ...summary!,
          rsvps: rsvps.map((r) => ({
            ...rsvpWire(r),
            athlete: {
              id: r.athleteId,
              firstName: roster.get(r.athleteId)?.firstName ?? "",
              lastName: staff ? (roster.get(r.athleteId)?.lastName ?? "") : "",
              photoUrl: null,
            },
          })),
          coaches: teamCoaches(
            (await em.findOne(TeamRow, { id: e.teamId as never }, { filters: { scope: false } })) ??
              undefined,
          ),
          canManage: manage,
          lastChasedAt: manage ? (e.lastChasedAt?.toISOString() ?? null) : null,
          resourceIds: [...e.resourceIds],
          coachStaffIds: [...e.coachStaffIds],
          version: e.version,
          picture: await signEventPicture(e),
          venuePicture: await signSessionVenuePicture(em, e),
        };
      });
    }),
);

// --- rsvp ---------------------------------------------------------------------------------------------

interface RespondRsvpRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
  athleteId: string;
  status: string;
  note?: string;
  /** Optimistic lock: the invitation's `version` the screen showed. */
  expectedVersion?: number;
}

const RSVP_STATUSES: readonly RsvpStatus[] = ["pending", "confirmed", "declined", "cancelled"];

/**
 * Answer an invitation: guardians for their children (`rsvp.respond`, own-children), athletes
 * for themselves (self). PENDING → CONFIRMED / DECLINED; CONFIRMED → CANCELLED (reason) or
 * DECLINED; DECLINED / CANCELLED → CONFIRMED. A stale `expectedVersion` is `aborted`.
 */
export const respondRsvp = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/events/:id/rsvp" },
  async (req: RespondRsvpRequest): Promise<RsvpWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("schedule", a.tenantID);
      if (!(RSVP_STATUSES as readonly string[]).includes(req.status))
        throw coded.invalidArgument("scheduling_unknown_rsvp_status", "unknown RSVP status");
      const status = req.status as RsvpStatus;
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "respondRsvp",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const { r, e, changed } = await withTenant(orm, a, async (em) => {
            const links = await callerLinks(em, a);
            const ev = await em.findOne(EventRow, { id: req.id as never });
            const rsvp = ev
              ? await em.findOne(RsvpRow, {
                  eventId: ev.id as never,
                  athleteId: req.athleteId as never,
                })
              : null;
            const mayAnswer =
              !!ev &&
              allowedOn(
                a,
                "rsvp.respond",
                {
                  type: "athlete",
                  id: req.athleteId,
                  scopePath: ev.scopePath,
                  ownerIds: [req.athleteId],
                },
                { childIds: links.childIds, athleteId: links.athleteId },
              );
            if (!ev || !rsvp) {
              if (ev && mayAnswer)
                throw coded.notFound(
                  "scheduling_no_invitation_for_this_athlete",
                  "no invitation for this athlete",
                );
              throw coded.notFound("scheduling_session_not_found", "session not found");
            }
            if (!mayAnswer)
              throw coded.permissionDenied(
                "scheduling_you_can_only_respond_for_your",
                "you can only respond for your own children",
              );
            if (ev.status !== "scheduled")
              throw coded.failedPrecondition(
                "scheduling_this_session_is_no_longer_open",
                "this session is no longer open for RSVPs",
              );
            if (ev.startsAt.getTime() <= Date.now())
              throw coded.failedPrecondition(
                "scheduling_this_session_has_already_started",
                "this session has already started",
              );
            if (req.expectedVersion !== undefined && req.expectedVersion !== rsvp.version)
              throw coded.aborted(
                "scheduling_this_rsvp_changed_on_another_device",
                "this RSVP changed on another device — reload and try again",
              );
            if (rsvp.status === status) return { r: rsvp, e: ev, changed: false };
            if (!canTransitionRsvp(rsvp.status as RsvpStatus, status))
              throw coded.failedPrecondition(
                "scheduling_cannot_change_rsvp",
                `can't change an RSVP from ${rsvp.status} to ${status}`,
              );
            if (status === "cancelled" && !req.note?.trim())
              throw coded.invalidArgument(
                "scheduling_reason_is_required_to_cancel",
                "a reason is required to cancel",
              );
            rsvp.status = status;
            rsvp.note = req.note?.trim() || null;
            rsvp.respondedBy = a.userID as never;
            rsvp.respondedAt = new Date();
            rsvp.version += 1;
            await em.flush();
            return { r: rsvp, e: ev, changed: true };
          });
          if (changed)
            await recordAudit(a, a.tenantID, {
              action: "rsvp.answered",
              scopePath: e.scopePath,
              target: {
                type: "rsvp",
                id: `${e.id}:${r.athleteId}`,
                athleteId: r.athleteId,
                eventId: e.id,
              },
              changes: [{ field: "status", after: r.status, class: "public" }],
              idempotencyKey: req.idempotencyKey,
            });
          // Live: the coach's RSVP count on the session refreshes (ids only, row 2.63).
          if (changed)
            await announce(
              recordChanged.publish(recordChange(a.tenantID, e.scopePath, "event", e.id, "update")),
            );
          return rsvpWire(r);
        },
      );
    }),
);

/** Remind families with a pending invitation (once per 24h). `rsvp.chase` on the team. */
export const chaseRsvps = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/events/:id/chase" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
  }): Promise<{ chased: number }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("schedule", a.tenantID);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "chaseRsvps",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const { e, pending } = await withTenant(orm, a, async (em) => {
            const sessionRow = await em.findOne(EventRow, { id: req.id as never });
            if (!sessionRow || !staffOn(a, sessionRow.scopePath))
              throw coded.notFound("scheduling_session_not_found", "session not found");
            const obj = {
              type: "event",
              id: sessionRow.id,
              scopePath: sessionRow.scopePath,
              ownerIds: [sessionRow.teamId],
            };
            if (!allowedOn(a, "rsvp.chase", obj))
              throw coded.permissionDenied(
                "scheduling_only_this_team_s_coaches_can",
                "only this team's coaches can send reminders",
              );
            if (sessionRow.lastChasedAt && Date.now() - sessionRow.lastChasedAt.getTime() < DAY)
              throw coded.resourceExhausted(
                "scheduling_reminders_were_already_sent",
                "reminders were already sent in the last 24 hours",
              );
            const pendingRsvps = await em.find(RsvpRow, {
              eventId: sessionRow.id as never,
              status: "pending",
            });
            sessionRow.lastChasedAt = new Date();
            await em.flush();
            return { e: sessionRow, pending: pendingRsvps.map((r) => r.athleteId as string) };
          });
          await publishChanges(a, "rsvp_reminder", [e], { athleteIds: () => pending });
          return { chased: pending.length };
        },
      );
    }),
);

// --- resources + calendar ---------------------------------------------------------------------------------

/** Resources (spaces + coach lanes) under the caller's grants. */
export const resources = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/schedule/resources" },
  async (q: { branchScopeId?: Query<"branchScopeId"> }): Promise<{ items: ResourceWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("schedule", a.tenantID);
      requirePermission(a, "console.access", null);
      const orm = await getOrm();
      return withScope(orm, a, async (em) => {
        const rows = await em.find(
          ResourceRow,
          { archivedAt: null, ...(q.branchScopeId ? { scopeId: q.branchScopeId as never } : {}) },
          { orderBy: { sortOrder: "asc" } },
        );
        return { items: rows.map(resourceOf).map(resourceWire) };
      });
    }),
);

interface SaveResourceRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id?: string;
  version?: number;
  kind: string;
  name: string;
  branchScopeId: string;
  parentId?: string | null;
  capacity?: number | null;
  shared?: boolean;
  staffId?: string | null;
  sportKeys?: string[];
  /** Where the space is on the map (Schedule → Map draws a venue with one as a pin). Omitted = unchanged. */
  location?: { lat: number; lng: number } | null;
}

const RESOURCE_KINDS = ["venue", "hall", "court", "pitch", "pool", "lane", "coach"];

/** Create or update a resource on a branch. `facilities.manage` or `events.manage` there. */
export const saveResource = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/schedule/resources" },
  async (req: SaveResourceRequest): Promise<ResourceWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("schedule", a.tenantID);
      if (!RESOURCE_KINDS.includes(req.kind))
        throw coded.invalidArgument("scheduling_unknown_resource_kind", "unknown resource kind");
      if (!req.name.trim())
        throw coded.invalidArgument("scheduling_resource_needs_name", "a resource needs a name");
      if (req.name.trim().length > 80)
        throw coded.invalidArgument(
          "scheduling_keep_resource_name_under_80",
          "keep the resource name under 80 characters",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "saveResource",
          key: req.idempotencyKey,
        },
        async () => {
          const branch = await tenancy.resolveScope({ scopeId: req.branchScopeId });
          if (!can(a, "facilities.manage", branch.path) && !can(a, "events.manage", branch.path))
            throw coded.permissionDenied(
              "scheduling_only_managers_change_resources",
              "only managers change resources",
            );
          const orm = await getOrm();
          const row = await withTenant(orm, a, (em) => upsertResource(em, a.tenantID, branch, req));
          await recordAudit(a, a.tenantID, {
            action: "resource.saved",
            scopePath: row.scopePath,
            target: { type: "resource", id: row.id, label: row.name },
            changes: [{ field: "name", after: row.name, class: "public" }],
            idempotencyKey: req.idempotencyKey,
          });
          return resourceWire(resourceOf(row));
        },
      );
    }),
);

export async function upsertResource(
  em: Parameters<Parameters<typeof withTenant>[2]>[0],
  tenantId: string,
  branch: { id: string; path: string },
  req: Omit<SaveResourceRequest, "idempotencyKey">,
) {
  const now = new Date();
  if (
    req.location &&
    !(
      Number.isFinite(req.location.lat) &&
      Number.isFinite(req.location.lng) &&
      Math.abs(req.location.lat) <= 90 &&
      Math.abs(req.location.lng) <= 180
    )
  )
    throw coded.invalidArgument(
      "scheduling_choose_valid_map_location",
      "choose a valid place on the map",
    );
  if (req.parentId) {
    const parent = await em.findOne(ResourceRow, { id: req.parentId as never, archivedAt: null });
    if (!parent)
      throw coded.notFound("scheduling_parent_resource_not_found", "parent resource not found");
  }
  if (req.id) {
    const r = await em.findOne(ResourceRow, { id: req.id as never });
    if (!r) throw coded.notFound("scheduling_resource_not_found", "resource not found");
    if (req.version !== undefined && req.version !== r.version)
      throw coded.aborted(
        "scheduling_someone_else_changed_this_resource_reload",
        "someone else changed this resource — reload and try again",
      );
    r.name = req.name.trim();
    r.kind = req.kind;
    if (req.capacity !== undefined) r.capacity = req.capacity;
    if (req.shared !== undefined) r.shared = req.shared;
    if (req.sportKeys) r.sportKeys = req.sportKeys;
    if (req.location !== undefined) r.location = req.location;
    // Moving a space under another (a pitch under its venue, Venue in 3D D8). Never under itself or its
    // own descendants, and only within the same branch.
    if (req.parentId !== undefined && (req.parentId ?? null) !== (r.parentId ?? null)) {
      if (req.parentId) {
        if (req.parentId === r.id)
          throw coded.invalidArgument(
            "scheduling_resource_parent_cycle",
            "a space cannot sit under itself",
          );
        let at = await em.findOne(ResourceRow, { id: req.parentId as never });
        if (at && at.scopeId !== r.scopeId)
          throw coded.invalidArgument(
            "scheduling_resource_parent_cycle",
            "a space sits under a space of its own branch",
          );
        for (let hops = 0; at && hops < 32; hops++) {
          if (at.parentId === r.id)
            throw coded.invalidArgument(
              "scheduling_resource_parent_cycle",
              "a space cannot sit under one of its own parts",
            );
          at = at.parentId ? await em.findOne(ResourceRow, { id: at.parentId as never }) : null;
        }
      }
      r.parentId = (req.parentId ?? null) as never;
    }
    r.version += 1;
    r.updatedAt = now;
    await em.flush();
    return r;
  }
  const order = await em.count(ResourceRow, { scopeId: branch.id as never });
  const r = em.create(ResourceRow, {
    id: newPublicId("resource"),
    tenantId: tenantId as never,
    scopeId: branch.id as never,
    scopePath: branch.path,
    kind: req.kind,
    name: req.name.trim(),
    parentId: (req.parentId ?? null) as never,
    capacity: req.capacity ?? null,
    shared: req.shared ?? false,
    staffId: (req.staffId ?? null) as never,
    sportKeys: req.sportKeys ?? [],
    sortOrder: order,
    location: req.location ?? null,
    archivedAt: null,
    version: 1,
    createdAt: now,
    updatedAt: now,
  });
  await em.flush();
  return r;
}

interface CalendarRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  timeZone: string;
  season: { seasonId: string | null; name: string; startsOn: string; endsOn: string } | null;
  breaks: CalendarBreakWire[];
}

/** The academy's zone, season window and breaks. */
export const scheduleCalendar = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/schedule/calendar" },
  async (): Promise<{ timeZone: string; season: SeasonCalendarWire | null }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("schedule", a.tenantID);
      const c = await loadCalendar(a.tenantID);
      return { timeZone: c.timeZone, season: c.season };
    }),
);

/** Set the zone, season window and term breaks / holidays. `events.manage` academy-wide. */
export const setScheduleCalendar = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/schedule/calendar" },
  async (req: CalendarRequest): Promise<{ timeZone: string; season: SeasonCalendarWire | null }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("schedule", a.tenantID);
      requirePermission(a, "events.manage", null);
      try {
        void new Intl.DateTimeFormat("en", { timeZone: req.timeZone });
      } catch {
        throw coded.invalidArgument("scheduling_unknown_time_zone", "unknown time zone");
      }
      if (req.season && !(req.season.startsOn <= req.season.endsOn))
        throw coded.invalidArgument(
          "scheduling_season_must_end_after_it",
          "the season must end after it starts",
        );
      for (const b of req.breaks) {
        const problem = validateBreak(b as never, req.season as never);
        if (problem) throw coded.invalidArgument("scheduling_invalid_argument", problem);
      }
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "setScheduleCalendar",
          key: req.idempotencyKey,
        },
        async () => {
          // The academy's former row moves first, so it can never be imported over this save.
          await moveLegacyCalendar(a.tenantID);
          const write = (key: string, value: unknown) =>
            settings.putValue({
              idempotencyKey: req.idempotencyKey,
              scope: "tenant",
              key,
              value,
            });
          await write(CALENDAR_KEYS.timeZone, req.timeZone);
          if (req.season) await write(CALENDAR_KEYS.season, req.season);
          else
            await settings.resetValue({
              idempotencyKey: req.idempotencyKey,
              scope: "tenant",
              key: CALENDAR_KEYS.season,
            });
          await write(CALENDAR_KEYS.breaks, req.breaks);
          forgetCalendar(a.tenantID);
          const c = await loadCalendar(a.tenantID);
          return { timeZone: c.timeZone, season: c.season };
        },
      );
    }),
);

// --- free / busy ----------------------------------------------------------------------------------------------

interface FreeBusyRequest {
  staffId: Query<"staffId">;
  from: Query<"from">;
  to: Query<"to">;
  minMinutes?: Query<number, "minMinutes">;
}

/**
 * A coach's busy blocks (synced calendars — times only, never titles — plus their scheduled
 * sessions) and the free windows between them. Console staff only.
 */
export const freeBusy = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/schedule/free-busy" },
  async (
    q: FreeBusyRequest,
  ): Promise<{ busy: FreeBusyBlockWire[]; free: { start: string; end: string }[] }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("schedule", a.tenantID);
      requirePermission(a, "console.access", null);
      const from = new Date(q.from);
      const to = new Date(q.to);
      if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from)
        throw coded.invalidArgument(
          "scheduling_valid_date_range_is_required",
          "a valid date range is required",
        );
      if (to.getTime() - from.getTime() > 31 * DAY)
        throw coded.invalidArgument(
          "scheduling_ask_for_at_most_31_days",
          "ask for at most 31 days at a time",
        );
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const synced = await em.find(BusyRow, {
          staffId: q.staffId as never,
          startsAt: { $lt: to },
          endsAt: { $gt: from },
        });
        const sessions = (
          await em.find(EventRow, {
            status: "scheduled",
            startsAt: { $lt: to },
            endsAt: { $gt: from },
          })
        ).filter((e) => e.coachStaffIds.includes(q.staffId));
        const blocks: FreeBusyBlock[] = [
          ...synced.map((b) => ({
            staffId: b.staffId as Id<"staff">,
            provider: b.provider as FreeBusyBlock["provider"],
            start: b.startsAt.toISOString(),
            end: b.endsAt.toISOString(),
          })),
          ...sessions.map((e) => ({
            staffId: q.staffId as Id<"staff">,
            provider: "google" as const,
            start: e.startsAt.toISOString(),
            end: e.endsAt.toISOString(),
          })),
        ];
        const busy = mergeBusy(blocks);
        return {
          busy: busy.map((b) => ({
            staffId: b.staffId,
            start: b.start,
            end: b.end,
            provider: b.provider,
          })),
          free: freeWindows(
            q.staffId as Id<"staff">,
            from.toISOString(),
            to.toISOString(),
            busy,
            q.minMinutes ?? 30,
          ),
        };
      });
    }),
);
