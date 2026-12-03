import {
  arrivalState,
  countArrivals,
  inDeskBranch,
  isDeskStage,
  sessionPhase,
  walkInLookup,
  visitorFlags,
  type ArrivalState,
  type SessionStage,
} from "@academorix/domain";
import { newPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header, type Query } from "encore.dev/api";
import { people, safety, scheduling, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { can, requirePermission, tenantCaller } from "#lib/authz";
import { announce, recordChange } from "#lib/realtime/changes";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { pendingApprovalCount } from "../../approvals/actions/approvals.action";
import { checkInNeedsCode } from "../../reception/listeners/settings-read.listener";
import { idempotencyStore } from "../../../infra/cache";
import { ArrivalRow, InvoiceRefRow, VisitorRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import {
  canCheckInAt,
  canSeeSession,
  deskDay,
  deskOrHeadCoach,
} from "../../reception/functions/shared.function";
import { recordChanged } from "../../../../../../platform/live/src/infra/topics";
import type {
  ArrivalCountsWire,
  ArrivalRowWire,
  ReceptionBoardWire,
  ReceptionSessionWire,
  VerifyPickupResultWire,
  WalkInMatchWire,
} from "../functions/wire.function";
import { gate } from "../functions/gate.function";
import { callerName } from "../functions/caller-name";

/*
 * Reception (M9): today's board, desk check-in (Arrived / Checked in only) and walk-in lookup.
 * Sessions + rosters are scheduling's (`sessionsBetween`, `sessionInfo`); the desk's stages
 * are recorded here, and safety's session timeline is advanced by a direct `safety.advanceSession` call.
 * Pickup at the desk is safety's `verifyPickup`.
 */

type SessionInfo = Awaited<ReturnType<typeof scheduling.sessionInfo>>;

type SafetyRoster = Awaited<ReturnType<typeof safety.sessionRosters>>["rosters"][number]["roster"];

/** Safety answers at most this many sessions' rosters per call. */
const ROSTERS_PER_CALL = 300;

/**
 * Safety's roster per session (stages, pickup list, medical flag), read in batches of 300
 * (`safety.sessionRosters`); absent for a session safety leaves out (reception.use without
 * reception.checkin there) or when safety can't answer: the board falls back to its own stages.
 */
export async function safetyRosters(eventIds: string[]): Promise<Map<string, SafetyRoster>> {
  const out = new Map<string, SafetyRoster>();
  const ids = [...new Set(eventIds)];
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += ROSTERS_PER_CALL)
    chunks.push(ids.slice(i, i + ROSTERS_PER_CALL));
  await Promise.all(
    chunks.map(async (chunk) => {
      try {
        for (const r of (await safety.sessionRosters({ eventIds: chunk })).rosters)
          out.set(r.eventId, r.roster);
      } catch {
        // Safety unavailable: fall back.
      }
    }),
  );
  return out;
}

const STAGE_RANK: Record<string, number> = { arrived: 1, checked_in: 2 };

/**
 * Where each child's furthest desk stage was recorded ("desk" or "station"), keyed
 * `eventId:athleteId`. Only a name search at the check-in station is "station" and stays so until
 * a member of staff records a later stage, so the board can say it was not seen by staff.
 */
export async function arrivalSources(em: EntityManager, eventIds: string[]) {
  const rows = eventIds.length ? await em.find(ArrivalRow, { eventId: { $in: eventIds } }) : [];
  const best = new Map<string, { rank: number; at: number; source: "desk" | "station" }>();
  for (const r of rows) {
    const k = `${r.eventId}:${r.athleteId}`;
    const rank = STAGE_RANK[r.stage] ?? 0;
    const at = r.recordedAt.getTime();
    const cur = best.get(k);
    if (!cur || rank > cur.rank || (rank === cur.rank && at > cur.at))
      best.set(k, { rank, at, source: r.source === "station" ? "station" : "desk" });
  }
  return new Map([...best].map(([k, v]) => [k, v.source]));
}

export async function stagesFor(em: EntityManager, eventIds: string[]) {
  const rows = eventIds.length ? await em.find(ArrivalRow, { eventId: { $in: eventIds } }) : [];
  const best = new Map<string, "arrived" | "checked_in">();
  for (const r of rows) {
    const k = `${r.eventId}:${r.athleteId}`;
    const cur = best.get(k);
    if (!cur || STAGE_RANK[r.stage]! > STAGE_RANK[cur]!)
      best.set(k, r.stage as "arrived" | "checked_in");
  }
  return best;
}

export function sessionRow(
  a: AuthData,
  s: SessionInfo,
  stages: Map<string, "arrived" | "checked_in">,
  now: Date,
  roster?: SafetyRoster,
  sources?: Map<string, "desk" | "station">,
): ReceptionSessionWire {
  const e = s.event;
  const declined = new Set(s.declined);
  const arrivals: ArrivalRowWire[] = roster
    ? roster
        .map((r) => ({
          athleteId: r.athleteId,
          name: r.name,
          // ACA-3954 (CTO ruling 3 Dec, child data; replaces the consent-gated photo of ACA-762):
          // the arrivals board is a list, and a realistic photo of a child is never a list
          // avatar, even with Photos consent. The client draws the character or initials.
          photoUrl: null,
          photoConsent: r.mediaConsent,
          state: arrivalState(r.stage as SessionStage | null, r.declined),
          source: sources?.get(`${e.id}:${r.athleteId}`) ?? "desk",
          pickedUpBy: r.pickedUpBy,
          hasMedicalAlert: r.hasMedicalAlert,
          // Names + relationship only (never phone numbers or codes).
          pickupList: r.pickupList
            .filter((p) => p.state === "active")
            .map((p) => ({
              authorisationId: p.authorisationId,
              name: p.name,
              relationship: p.relationship,
              isGuardian: p.isGuardian,
            })),
        }))
        .sort((x, y) => x.name.localeCompare(y.name))
    : s.roster
        .map((r) => ({
          athleteId: r.athleteId,
          name: `${r.firstName} ${r.lastName}`,
          // Safety didn't answer: no consent is assumed, so no photo.
          photoUrl: null,
          photoConsent: false,
          state: arrivalState(
            stages.get(`${e.id}:${r.athleteId}`) ?? null,
            declined.has(r.athleteId),
          ),
          source: sources?.get(`${e.id}:${r.athleteId}`) ?? "desk",
          // Safety didn't answer: the desk's own stages, no pickup / medical detail.
          pickedUpBy: null,
          hasMedicalAlert: false,
          pickupList: [],
        }))
        .sort((x, y) => x.name.localeCompare(y.name));
  const cancelled = e.status === "cancelled";
  return {
    eventId: e.id,
    title: e.title,
    teamName: s.team.name,
    sportKey: e.sportKey,
    venue: e.venue,
    branchName: s.team.branchName,
    startsAt: e.startsAt,
    endsAt: e.endsAt,
    meetAt: e.meetAt,
    phase: sessionPhase(e, now),
    cancelled,
    counts: countArrivals(arrivals.map((x) => x.state as ArrivalState)),
    arrivals,
    canCheckIn: !cancelled && canCheckInAt(a, s.scopePath),
  };
}

/**
 * Today's sessions (or `date`'s) with arrivals, visitors on site and approvals waiting.
 * `branchScopeId` (the member's `frontDesk.defaultBranch`) narrows the sessions to that
 * branch's subtree.
 */
export const receptionBoard = api(
  {
    expose: true,
    sensitive: true,
    tags: ["safety-read"],
    auth: true,
    method: "GET",
    path: "/front-desk/board",
  },
  async (q: {
    date?: Query<"date">;
    branchScopeId?: Query<"branchScopeId">;
  }): Promise<ReceptionBoardWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("frontDesk", a.tenantID);
      return buildBoard(a, q.date, q.branchScopeId);
    }),
);

/**
 * The branch a board is narrowed to. A view filter only: it is applied on top of
 * `canSeeSession`, so it can never show more than the caller's grants. Anything that is not a
 * live node of the caller's academy (a stale id, another academy's node) answers null: the
 * board is then not narrowed, and says so in `branchId`.
 */
async function deskBranchFilter(
  branchId: string | undefined,
): Promise<{ id: string; path: string } | null> {
  if (!branchId || branchId.length > 64) return null;
  try {
    const n = await tenancy.resolveScope({ scopeId: branchId });
    return { id: n.id, path: n.path };
  } catch {
    return null;
  }
}

/**
 * The sessions of `date` (default today) the caller may see at the desk, narrowed to a branch
 * when one is asked for. The grants decide (`canSeeSession`); the branch only narrows.
 */
export async function boardSessions(
  a: AuthData & { tenantID: string },
  date: string | undefined,
  branchId?: string,
  /** Also narrow to the caller's own active scope (a view filter inside the grants). */
  withActiveScope = false,
) {
  const day = await deskDay(date);
  const { sessions } = await scheduling.sessionsBetween({
    from: day.start.toISOString(),
    to: day.end.toISOString(),
  });
  const branch = await deskBranchFilter(branchId);
  const active = withActiveScope ? a.activeScopePath : null;
  const mine = sessions.filter(
    (s) =>
      canSeeSession(a, s.scopePath) &&
      inDeskBranch(s.scopePath, branch?.path) &&
      inDeskBranch(s.scopePath, active),
  );
  return { day, branch, mine };
}

/** The board for `date` (default today) — shared by the board and `frontDeskToday`. */
export async function buildBoard(
  a: AuthData & { tenantID: string },
  date: string | undefined,
  branchId?: string,
): Promise<ReceptionBoardWire> {
  if (!deskOrHeadCoach(a))
    throw coded.permissionDenied(
      "front_desk_your_role_cannot_use",
      "your role can't use the front desk",
    );
  const { day, branch, mine } = await boardSessions(a, date, branchId);
  const rosters = await safetyRosters(mine.map((s) => s.event.id));
  const orm = await getOrm();
  const now = new Date();
  const { rows, onSite } = await withTenant(orm, a, async (em) => {
    const ids = mine.map((s) => s.event.id);
    const stages = await stagesFor(em, ids);
    const sources = await arrivalSources(em, ids);
    return {
      rows: mine.map((s) => sessionRow(a, s, stages, now, rosters.get(s.event.id), sources)),
      onSite: can(a, "reception.use", null) ? await em.find(VisitorRow, { outAt: null }) : [],
    };
  });
  const totals: ArrivalCountsWire = {
    expected: 0,
    here: 0,
    notComing: 0,
    pickedUp: 0,
    total: 0,
  };
  for (const s of rows.filter((x) => !x.cancelled))
    for (const k of Object.keys(totals) as (keyof ArrivalCountsWire)[]) totals[k] += s.counts[k];
  return {
    date: day.date,
    branchId: branch?.id ?? null,
    sessions: rows,
    totals,
    visitorsOnSite: onSite.length,
    visitorAlerts: onSite.filter((v) =>
      visitorFlags(
        {
          nearMinors: v.nearMinors,
          escortUserId: v.escortUserId ?? null,
          inAt: v.inAt.toISOString(),
          outAt: null,
        },
        now,
      ).includes("unescorted_with_minors"),
    ).length,
    approvalsWaiting: can(a, "approvals.view", null) ? await pendingApprovalCount(a) : 0,
    can: {
      checkIn: rows.some((s) => s.canCheckIn),
      visitors: can(a, "visitors.manage", null),
      approvals: can(a, "approvals.view", null),
      takePayment: can(a, "orders.manage", null),
    },
  };
}

async function visibleSession(a: AuthData, eventId: string): Promise<SessionInfo> {
  const s = await scheduling.sessionInfo({ eventId });
  if (!canSeeSession(a, s.scopePath))
    throw coded.notFound("front_desk_session_not_found", "session not found");
  return s;
}

const OBSERVED_PAST_MS = 12 * 3_600_000;
const OBSERVED_FUTURE_MS = 5 * 60_000;

/** `observedAt` of an offline-queued check-in: bounded so a stale or skewed device can't backdate the log. */
export function observedAtOrNow(iso: string | undefined, now = Date.now()): Date {
  if (iso === undefined) return new Date(now);
  const t = Date.parse(iso);
  if (Number.isNaN(t) || t < now - OBSERVED_PAST_MS || t > now + OBSERVED_FUTURE_MS)
    throw coded.invalidArgument(
      "front_desk_observedat_must_be_within_last",
      "observedAt must be within the last 12 hours",
    );
  return new Date(t);
}

/** Arrived / Checked in at the door. Never starts or ends a session (the coach's call). */
export const deskCheckIn = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/front-desk/check-in",
    tags: ["safety-always"],
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    eventId: string;
    athleteIds: string[];
    stage: string;
    /** When the desk saw the arrival (offline replay). Within 12 h past / 5 min future; default now. */
    observedAt?: string;
  }): Promise<ReceptionSessionWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("frontDesk", a.tenantID);
      return performDeskCheckIn(a, req);
    }),
);

/** The desk's check-in, shared by `deskCheckIn` and the check-in station's own endpoint. */
export async function performDeskCheckIn(
  a: AuthData & { tenantID: string },
  req: {
    idempotencyKey: string;
    eventId: string;
    athleteIds: string[];
    stage: string;
    observedAt?: string;
    /** Which surface recorded it; the desk's own endpoint is "desk". */
    source?: "desk" | "station";
  },
): Promise<ReceptionSessionWire> {
  const observed = observedAtOrNow(req.observedAt);
  if (!isDeskStage(req.stage))
    throw coded.invalidArgument(
      "front_desk_desk_records_arrived_and_checked",
      "the desk records Arrived and Checked in only",
    );
  if (!req.athleteIds.length)
    throw coded.invalidArgument("front_desk_choose_who_s_here", "choose who's here");
  return idempotent(
    idempotencyStore,
    { tenant: a.tenantID, actor: idempotencyActor(a), op: "deskCheckIn", key: req.idempotencyKey },
    async () => {
      const s = await visibleSession(a, req.eventId);
      if (!canCheckInAt(a, s.scopePath))
        throw coded.permissionDenied(
          "front_desk_your_role_cannot_check_athletes",
          "your role can't check athletes in",
        );
      if (s.event.status === "cancelled")
        throw coded.failedPrecondition(
          "front_desk_this_session_was_cancelled",
          "this session was cancelled",
        );
      // The academy (or this branch) checks members in by their card or band code only.
      if (await checkInNeedsCode(a.tenantID, s.team.id))
        throw coded.failedPrecondition(
          "front_desk_this_branch_checks_members",
          "This branch checks members in with their card or band code: use Gate check-in",
        );
      const onRoster = new Set(s.roster.map((r) => r.athleteId));
      const stranger = req.athleteIds.find((id) => !onRoster.has(id));
      if (stranger)
        throw coded.invalidArgument(
          "front_desk_that_athlete_is_not_on_this",
          "that athlete isn't on this session's roster",
        );
      // Safety's own write: its timeline rules, its notifications to guardians, its audit.
      const view = await safety.advanceSession({
        idempotencyKey: `desk:${req.idempotencyKey}`,
        eventId: s.event.id,
        athleteIds: [...new Set(req.athleteIds)],
        stage: req.stage,
        at: observed.toISOString(),
        // An arrival typed in at the station was not seen by staff: guardians hear nothing until a
        // member of staff checks the child in (their "checked in" notice is the release).
        holdNotice: req.source === "station" && req.stage === "arrived",
      });
      // The desk's own record (who checked in at the door, and when).
      const orm = await getOrm();
      const now = observed;
      const row = await withTenant(orm, a, async (em) => {
        const have = await em.find(ArrivalRow, { eventId: s.event.id, stage: req.stage });
        const done = new Set(have.map((x) => x.athleteId as string));
        for (const athleteId of new Set(req.athleteIds)) {
          if (done.has(athleteId)) continue;
          em.create(ArrivalRow, {
            id: newPublicId("deskArrival"),
            tenantId: a.tenantID as never,
            eventId: s.event.id,
            scopePath: s.scopePath,
            athleteId: athleteId as never,
            stage: req.stage,
            source: req.source ?? "desk",
            recordedBy: a.userID as never,
            recordedByName: await callerName(a),
            recordedAt: now,
          });
        }
        await em.flush();
        return sessionRow(
          a,
          s,
          await stagesFor(em, [s.event.id]),
          now,
          view.roster,
          await arrivalSources(em, [s.event.id]),
        );
      });
      await announce(
        recordChanged.publish(
          recordChange(a.tenantID, s.scopePath, "checkin", s.event.id, "create"),
        ),
      );
      return row;
    },
  );
}

/** Pickup at the desk: safety's `verifyPickup` rules (unknown person ⇒ blocked + alert). */
export const deskVerifyPickup = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/front-desk/pickup",
    tags: ["safety-always"],
    sensitive: true,
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    eventId: string;
    athleteId?: string;
    /** `{ kind: "code", code }` · `{ kind: "person", authorisationId }` · `{ kind: "unknown", description }` */
    presented: { kind: string; code?: string; authorisationId?: string; description?: string };
  }): Promise<VerifyPickupResultWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("frontDesk", a.tenantID);
      const s = await visibleSession(a, req.eventId);
      if (!canCheckInAt(a, s.scopePath))
        throw coded.permissionDenied(
          "front_desk_your_role_cannot_release_athletes",
          "your role can't release athletes at pickup",
        );
      return safety.verifyPickup({ ...req, idempotencyKey: `desk:${req.idempotencyKey}` });
    }),
);

/** Find a walk-in by name, team, children or the last 4+ digits of a phone number. */
export const walkInLookupEndpoint = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/front-desk/walk-in" },
  async (q: { q: Query<"q"> }): Promise<{ matches: WalkInMatchWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("frontDesk", a.tenantID);
      requirePermission(a, "reception.use", null);
      const { candidates } = await people.walkInCandidates();
      const found = walkInLookup(candidates, q.q, 10);
      if (!found.length) return { matches: [] };
      const day = await deskDay();
      const { sessions } = await scheduling.sessionsBetween({
        from: day.start.toISOString(),
        to: day.end.toISOString(),
      });
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const payers = [
          ...new Set(found.map((c) => c.payerUserId).filter((x): x is string => !!x)),
        ];
        const open = payers.length
          ? await em.find(InvoiceRefRow, { payerUserId: { $in: payers }, open: true })
          : [];
        const live = sessions.filter((s) => s.event.status !== "cancelled");
        const stages = await stagesFor(
          em,
          live.map((s) => s.event.id),
        );
        const now = new Date();
        return {
          matches: found.map((c): WalkInMatchWire => {
            const mineOpen = c.payerUserId
              ? open.filter((i) => i.payerUserId === c.payerUserId)
              : [];
            const s =
              c.kind === "athlete" ? live.find((x) => c.teamIds.includes(x.team.id)) : undefined;
            const state = s
              ? (sessionRow(a, s, stages, now).arrivals.find((r) => r.athleteId === c.id)?.state ??
                "expected")
              : null;
            return {
              kind: c.kind,
              id: c.id,
              name: c.name,
              detail:
                c.kind === "athlete"
                  ? c.terms.filter(Boolean).join(" · ") || "Not on a team"
                  : `Parent of ${c.children.map((k) => k.name.split(" ")[0]).join(", ")}`,
              payerUserId: c.payerUserId,
              todaySession:
                s && state ? { eventId: s.event.id, title: s.event.title, state } : null,
              children: c.children,
              openInvoices: mineOpen.length,
              amountDue: mineOpen.length
                ? {
                    amountMinor: mineOpen.reduce((n, i) => n + i.amountDueMinor, 0),
                    currency: mineOpen[0]!.currency,
                  }
                : null,
            };
          }),
        };
      });
    }),
);
