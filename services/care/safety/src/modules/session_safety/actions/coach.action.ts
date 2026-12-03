import {
  CONCERN_CATEGORIES,
  INCIDENT_KIND_LABELS,
  RTP_STAGES,
  SESSION_STAGE_LABELS,
  advanceRtp as advanceRtpPlan,
  assignmentBlockedMessage,
  authorisationState,
  caseReference,
  checkAdultInCharge,
  checkStaffAssignment,
  checkStageAdvance,
  concernRaisedIntents,
  currentStage,
  decidePickup,
  incidentReportedIntents,
  isRtpStage,
  medicalAccess,
  medicalWindow,
  PICKUP_CHECK_UNAVAILABLE,
  PICKUP_CODE_NO_LONGER_VALID,
  pickupCompletedIntents,
  rtpStaleAdvance,
  rtpStaleAdvanceMessage,
  sessionStageIntents,
  staffIntents,
  validateConcern,
  validateIncidentDraft,
  type MedicalCardDecision,
  type PickupPresentation,
  type SessionStage,
} from "@academorix/domain";
import { fromPublicId, newPublicId, tryFromPublicId, withTenant } from "@academorix/db";
import { files, people } from "~encore/clients";
import { api, type APIError, type Header } from "encore.dev/api";

import type { AuthData } from "#lib/auth-data";
import { can, holdsAsStaff, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { requireIncidentKindOn } from "../../safety/listeners/incident-kind-gate";
import { NO_LEAD_ROUTED_TO, tellOwnersNoLead } from "../../safeguarding/actions/no-lead.action";
import {
  alertBranchWithoutLead,
  routeCase,
  type RoutedCase,
} from "../../safeguarding/actions/case-routing.action";
import { recordAudit, recordSystemAudit } from "../../safety/functions/audit-publish.function";
import { incidentReportedAudit } from "../functions/incident-audit.function";
import { idempotencyStore } from "../../../infra/cache";
import { leadsNode } from "../../safeguarding/functions/lead-scope.function";
import { noticeLeads } from "../../safeguarding/actions/lead-scope.action";
import {
  blockedPickupLeads,
  blockedPickupNotices,
  type BlockedPickup,
} from "../functions/pickup-blocked.function";
import {
  COMMUNITY_RAISER,
  academyRootOf,
  athleteOr404,
  athletesById,
  coachesAthlete,
  coachesTeam,
  consoleCovers,
  dslRota,
  enrolInRota,
  fullName,
  guardiansOf,
  hashCode,
  holdsDsl,
  isConsole,
  isGuardianOf,
  loadSettings,
  localTime,
  notify,
  notifyStaffOfIncident,
  ownUploads,
  primaryRole,
  publishAlert,
  recordAccess,
  rememberCaller,
  rememberTenant,
  rolesOf,
  selfAthleteOf,
  sessionOr404,
  sessionRef,
  sessionsByIds,
  SESSIONS_PER_CALL,
  alertInReach,
  sessionPaths,
  staffOfUser,
  teamsOf,
  today,
  type Caller,
  type Em,
  type Session,
} from "../../read_model/services/core.service";
import {
  AuthorisationRow,
  BroadcastRow,
  CaseRow,
  CodeRow,
  CounterRow,
  GuardianRow,
  IncidentRow,
  MarkRow,
  PickupEventRow,
  RecipientRow,
  StartRow,
  AthleteRow,
  type Authorisation,
} from "../../../database/entities/entities";
import { incidentOr404, incidentViews } from "../../family_safety/actions/family.action";
import { incidentStaffRecipients } from "../services/incident-staff.service";
import { notifyRtp } from "../services/rtp-notices.service";
import { unversionedPhotoPolicy } from "../../safety_admin/services/consent-policy.service";
import { getOrm } from "../../../database/orm";
import {
  alertView,
  broadcastView,
  consentEntries,
  credentialsOf,
  marksFor,
  photoInForce,
  pickupEventView,
  ratioFor,
  toDomainAuth,
  toDomainCode,
} from "../../read_model/functions/views.function";
import type {
  ConcernReceiptWire,
  EmergencyBroadcastWire,
  IncidentWire,
  MedicalAccessWire,
  SessionSafetyWire,
  VerifyPickupResultWire,
} from "../../safety/functions/wire.function";
import { gate } from "../../safety/functions/gate";
import { callerName } from "../../safety/functions/caller-name";
import { standingsOf } from "../../safety/services/staff-standing.service";

/*
 * Coach (and front-desk) endpoints: the session safety view, stage marks, the pickup decision at
 * the gate, incident reports, return-to-play progress, "I'm concerned", emergency roll-calls.
 * A session is reachable by a coach of its team (own-teams), a coach ASSIGNED to it (its
 * `coachStaffIds`, whichever team they coach; ACA-2202) or a desk with `reception.checkin` on its
 * node; anyone else gets not_found. On duty for the medical card means assigned, never merely a
 * coach of the team: the same rule as `services/care/medical` (`decide`).
 */

const write = <T>(a: Caller, op: string, key: string | undefined, fn: (em: Em) => Promise<T>) =>
  idempotent(
    idempotencyStore,
    { tenant: a.tenantID, actor: idempotencyActor(a), op, key },
    async () => {
      // Committed before the write's transaction opens (core.ts `rememberTenant`).
      await rememberTenant(a.tenantID);
      return withTenant(await getOrm(), a, fn);
    },
  );

/** The caller's staff record in this academy, from safety's own records (never the request). */
async function myStaffId(a: Caller): Promise<string | null> {
  return withTenant(await getOrm(), a, async (em) => {
    const me = await staffOfUser(em, a.userID);
    return me ? (me.id as string) : null;
  });
}

/**
 * Who the caller is for this session. `assigned`: their staff id is one of its coaches (ACA-2202;
 * put there by scheduling: events.manage, the vetting gate, audited). An assigned coach of
 * ANOTHER team is the session's coach too, as long as they are staff who take registers at all
 * (`holdsAsStaff`, the permission a team coach is checked on); a coach of the team who is not
 * assigned keeps their team's reach but is not on duty (`sessionView`).
 */
function sessionAccess(a: AuthData, s: Session, staffId: string | null) {
  const assigned = staffId !== null && s.coachStaffIds.includes(staffId);
  const coach =
    coachesTeam(a, s.team.id, s.scopePath) || (assigned && holdsAsStaff(a, "attendance.take"));
  const desk = can(a, "reception.checkin", s.scopePath);
  return { coach, desk, assigned, any: coach || desk };
}

export async function coachSession(a: Caller, eventId: string) {
  const s = await sessionOr404(eventId);
  const acc = sessionAccess(a, s, await myStaffId(a));
  if (!acc.any) throw coded.notFound("safety_session_not_found", "session not found");
  return { s, acc };
}

type SessionRosterWire = SessionSafetyWire["roster"];

/**
 * Safety's roster for each session (stage, pickup list, medical flag, consent, declined), as
 * the session view shows it. Batched: one read each of athletes, marks, consents and pickup
 * people for every session given, whatever their number.
 */
async function rosterViews(
  em: Em,
  tenantId: string,
  sessions: readonly Session[],
): Promise<Map<string, SessionRosterWire>> {
  const allIds = [...new Set(sessions.flatMap((s) => s.roster.map((r) => r.athleteId)))];
  const kids = await athletesById(em, allIds);
  const marks = await marksFor(
    em,
    sessions.map((s) => s.event.id),
  );
  const consents = await consentEntries(em, allIds);
  const photoPolicy = await unversionedPhotoPolicy(tenantId);
  const auths = allIds.length
    ? await em.find(AuthorisationRow, { athleteId: { $in: allIds as never[] }, revokedAt: null })
    : [];
  const now = new Date();
  // Grouped once per athlete (a busy day lists the same children in many sessions).
  const authsOf = new Map<string, typeof auths>();
  for (const p of auths) authsOf.set(p.athleteId, [...(authsOf.get(p.athleteId) ?? []), p]);
  // ACA-2769 (main hotfix #1135, `standingGuardians` / `isSuspendedPerson`): the guardians whose
  // word still stands in safety's read model, per athlete: linked here AND their own pickup row
  // unrevoked (an erased guardian keeps the link but not the row). A pickup person whose adder is
  // not among them, or who is suspended, is off the release list the coach and the desk read (no
  // name, no photo); the gate (verifyPickup) refuses them either way.
  const linked = allIds.length
    ? new Set(
        (await em.find(GuardianRow, { athleteId: { $in: allIds as never[] } })).map(
          (g) => `${g.athleteId}:${g.userId}`,
        ),
      )
    : new Set<string>();
  const standing = new Set(
    auths
      .filter((p) => p.isGuardian && p.guardianUserId)
      .map((p) => `${p.athleteId}:${p.guardianUserId}`)
      .filter((k) => linked.has(k)),
  );
  const onTheList = (p: (typeof auths)[number]) =>
    authorisationState(toDomainAuth(p), now) !== "suspended" &&
    (p.isGuardian || standing.has(`${p.athleteId}:${p.addedBy}`));
  const photoConsent = new Map<string, boolean>();
  const mediaConsent = (athleteId: string) => {
    let v = photoConsent.get(athleteId);
    if (v === undefined) {
      v = photoInForce(consents, athleteId, photoPolicy);
      photoConsent.set(athleteId, v);
    }
    return v;
  };
  const out = new Map<string, SessionRosterWire>();
  for (const s of sessions)
    out.set(
      s.event.id,
      s.roster
        .map((r) => {
          const k = kids.get(r.athleteId);
          const m = marks.get(`${s.event.id}:${r.athleteId}`) ?? [];
          const picked = m.find((x) => x.stage === "picked_up");
          return {
            athleteId: r.athleteId,
            name: `${r.firstName} ${r.lastName}`,
            // ACA-3954 (CTO ruling 3 Dec, child data): a roster row never carries the child's
            // photo, with or without Photos consent; the client draws the character or initials.
            photoUrl: null,
            stage: currentStage({ marks: m }),
            pickedUpBy: picked
              ? `${picked.note ?? "Guardian"} · ${localTime(picked.at, s.timeZone)}`
              : null,
            hasMedicalAlert: k?.medicalAlert ?? false,
            notSeenByStaff: heldArrival(m),
            mediaConsent: mediaConsent(r.athleteId),
            declined: s.declined.includes(r.athleteId),
            // Names and state only — never phone numbers or codes.
            pickupList: (authsOf.get(r.athleteId) ?? []).filter(onTheList).map((p) => ({
              authorisationId: p.id as string,
              name: p.name,
              relationship: p.relationship,
              isGuardian: p.isGuardian,
              photoRef: p.photoRef ?? null,
              state: authorisationState(toDomainAuth(p), now),
            })),
          };
        })
        .sort((x, y) => x.name.localeCompare(y.name)),
    );
  return out;
}

/**
 * The session's medical WINDOW only (ACA-2151 follow-up). This decision is for the session, not
 * one child, and takes no consent, so its `cardScope` would say nothing true: it is left out. How
 * much of a card a coach sees is medical's answer per child (`medicalCard` / `cardScope`).
 */
function sessionWindow(d: MedicalCardDecision): MedicalAccessWire {
  return {
    allowed: d.allowed,
    basis: d.basis,
    reason: d.reason,
    eventId: d.eventId,
    window: d.window ? { ...d.window } : null,
  };
}

async function sessionView(
  em: Em,
  a: Caller,
  s: Session,
  acc: { assigned: boolean },
): Promise<SessionSafetyWire> {
  const settings = await loadSettings(em, a.tenantID);
  const { ratio, staff, creds } = await ratioFor(em, s, settings);
  const ids = s.roster.map((r) => r.athleteId);
  const roster = (await rosterViews(em, a.tenantID, [s])).get(s.event.id)!;
  const now = new Date();
  const day = today();
  // On duty (ACA-2202) = ASSIGNED to this session (whichever team they coach) and staff who may
  // hold the medical card at all, as `services/care/medical` decides it. A coach of the team who
  // is not one of this session's coaches is not on duty for it.
  const assignedCoach = acc.assigned && holdsAsStaff(a, "medical.card.read");
  const staffById = new Map(staff.map((x) => [x.id as string, x]));
  // An alert that was never handed off ("Not sent") isn't active for anyone but console staff.
  const alerts = await em.find(BroadcastRow, { closedAt: null, notifiedAt: { $ne: null } });
  // A recipient the hand-off hasn't reached yet (no `notified_at` of their own) doesn't see the alert;
  // console staff and people who aren't recipients are unaffected.
  const waiting = new Set(
    (
      await em.find(RecipientRow, {
        userId: a.userID as never,
        notifiedAt: null,
        broadcastId: { $in: alerts.map((x) => x.id) as never[] },
      })
    ).map((r) => r.broadcastId as string),
  );
  const active = [];
  for (const b of alerts.filter((x) => x.eventIds.includes(s.event.id)))
    if (isConsole(a) || !waiting.has(b.id as string)) active.push(await alertView(em, b, a.userID));
  return {
    session: sessionRef(s),
    ratio,
    staff: s.coachStaffIds.map((id) => {
      const x = staffById.get(id);
      const check = checkStaffAssignment(creds, id, day);
      const name = x?.name ?? "Coach";
      return {
        staffId: id,
        name,
        verified: check.verified,
        blockedReason: assignmentBlockedMessage(name, check),
      };
    }),
    roster,
    medical: sessionWindow(
      medicalAccess({
        viewerUserId: a.userID,
        viewerRoles: rolesOf(a) as never,
        isGuardian: false,
        athleteId: ids[0] ?? "",
        now,
        sessions: [
          {
            eventId: s.event.id as never,
            startsAt: s.event.startsAt,
            endsAt: s.event.endsAt,
            // On duty means ASSIGNED to this session, not team membership (ACA-2202).
            onDutyUserIds: assignedCoach ? [a.userID] : [],
            athleteIds: ids,
          },
        ],
      }),
    ),
    canStart: ratio.ok,
    started: !!(await em.findOne(StartRow, { eventId: s.event.id as never })),
    activeAlerts: active,
  };
}

export const sessionSafety = api(
  {
    expose: true,
    sensitive: true,
    tags: ["safety-read"],
    auth: true,
    method: "GET",
    path: "/safety/sessions/:eventId",
  },
  async ({ eventId }: { eventId: string }): Promise<SessionSafetyWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("pickup", a.tenantID);
      const { s, acc } = await coachSession(a, eventId);
      return withTenant(await getOrm(), a, (em) => sessionView(em, a, s, acc));
    }),
);

/**
 * Safety's rosters for up to 300 sessions at once (the desk board and the check-in station): the
 * `roster` part of `sessionSafety` for each session the caller may open there (a coach of its
 * team, a coach assigned to it, or `reception.checkin` on its node). A session the caller may not
 * open, an unknown id or another academy's is left out, as `sessionSafety` answers not_found for
 * it. One scheduling read and one batched read per table, whatever the number of sessions. More
 * than 300 is refused.
 */
export const sessionRosters = api(
  { expose: false, auth: true, method: "POST", path: "/internal/safety/session-rosters" },
  async (req: {
    eventIds: string[];
  }): Promise<{ rosters: { eventId: string; roster: SessionSafetyWire["roster"] }[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const ids = [...new Set(req.eventIds)];
      if (ids.length > SESSIONS_PER_CALL)
        throw coded.invalidArgument(
          "safety_300_sessions_per_call_at_most",
          "300 sessions per call at most",
        );
      const staffId = await myStaffId(a);
      const sessions = (await sessionsByIds(ids)).filter((s) => sessionAccess(a, s, staffId).any);
      if (!sessions.length) return { rosters: [] };
      return withTenant(await getOrm(), a, async (em) => {
        const rosters = await rosterViews(em, a.tenantID, sessions);
        return {
          rosters: sessions.map((s) => ({ eventId: s.event.id, roster: rosters.get(s.event.id)! })),
        };
      });
    }),
);

/**
 * `GET /safety/athletes/:athleteId/name` — the display name a safety screen shows (concern,
 * incident) when it was opened for one child and not from a session: first name, last initial,
 * team. For the child's coaches (a coach of one of the child's teams, at any time: "Concerned"
 * and an incident report are open to them whenever), owners, admins and any other role with
 * attendance.take on one of the child's teams, a safeguarding lead who covers the child's node
 * (ACA-3101: a branch lead only their branch's children, a root lead every child; the shared lead
 * rule over the caller's session grants), or the child's guardians.
 * Anyone else, another academy and an unknown id get the same not_found. The team is the
 * caller's own team with the child where there is one, else the child's first team by name.
 * Safety read (it works while an academy is suspended, where people's profile does not).
 */
export const safetyAthleteName = api(
  {
    expose: true,
    sensitive: true,
    tags: ["safety-read"],
    auth: true,
    method: "GET",
    path: "/safety/athletes/:athleteId/name",
  },
  async ({
    athleteId,
  }: {
    athleteId: string;
  }): Promise<{
    athleteId: string;
    firstName: string;
    lastInitial: string;
    teamName: string | null;
  }> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("athlete", athleteId);
      const notFound = () => coded.notFound("safety_athlete_not_found", "athlete not found");
      return withTenant(await getOrm(), a, async (em) => {
        const teams = (await teamsOf(em, athleteId)).sort(
          (p, q) => p.teamName.localeCompare(q.teamName) || p.teamId.localeCompare(q.teamId),
        );
        const coached = teams.filter((t) => coachesTeam(a, t.teamId, t.teamPath));
        const x = await em.findOne(AthleteRow, { id: athleteId as never });
        // ACA-3101: a lead only of the child's own node (its branch's leads, the root's leads);
        // a child with no node is the root's. Unknown root: nobody leads it (fails closed).
        const leads =
          holdsDsl(a) &&
          !!x &&
          leadsNode(a.grants, a.userID, x.scopePath || academyRootOf(a), new Date());
        const allowed =
          coached.length > 0 || leads || (await isGuardianOf(em, a.userID, athleteId));
        if (!allowed || !x) throw notFound();
        const team = coached[0] ?? teams[0] ?? null;
        return {
          athleteId,
          firstName: x.firstName,
          lastInitial: x.lastName ? x.lastName.charAt(0) : "",
          teamName: team?.teamName ?? null,
        };
      });
    }),
);

/**
 * The photo of a person on a child's pickup list, for the coach / desk comparing faces at the
 * gate (special category): only for a child on this session's roster, only inside the session's
 * duty window (30 min before → 30 min after), every read on the family's access log. A signed
 * URL (5 min) from files, vouched for by this authorisation; nothing is cached by the client.
 */
export const pickupPersonPhoto = api(
  {
    expose: true,
    tags: ["safety-read"],
    auth: true,
    method: "GET",
    path: "/safety/sessions/:eventId/pickup-photo/:authorisationId",
    sensitive: true,
  },
  async ({
    eventId,
    authorisationId,
  }: {
    eventId: string;
    authorisationId: string;
  }): Promise<{ url: string; expiresAt: string }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("pickup", a.tenantID);
      fromPublicId("pickupAuthorisation", authorisationId);
      const { s } = await coachSession(a, eventId);
      const w = medicalWindow(s.event);
      const now = new Date().toISOString();
      if (now < w.opensAt || now > w.closesAt)
        throw coded.failedPrecondition(
          "safety_pickup_photo_is_shown_only",
          "A pickup photo is shown only around the session",
        );
      const p = await withTenant(await getOrm(), a, async (em) => {
        // ACA-2769: a suspended person's photo is not served (off the list until re-confirmed).
        const authorisation = await em.findOne(AuthorisationRow, {
          id: authorisationId as never,
          revokedAt: null,
          suspendedAt: null,
        });
        if (
          !authorisation?.photoRef ||
          !tryFromPublicId("file", authorisation.photoRef) ||
          !s.roster.some((r) => r.athleteId === authorisation.athleteId)
        )
          throw coded.notFound("safety_photo_not_found", "photo not found");
        // ACA-2769 d1v: no photo for someone the gate would not release: a guardian whose pickup
        // is off, or a person whose adder may no longer collect (link ended, even if safety never
        // heard, or pickup off). people decides at this moment; a failed call serves nothing.
        const answer = await people
          .releasingGuardiansInternal({ athleteId: authorisation.athleteId })
          .catch(() => null);
        const whoseWord = authorisation.isGuardian
          ? authorisation.guardianUserId
          : authorisation.addedBy;
        if (
          !Array.isArray(answer?.collectorUserIds) ||
          !whoseWord ||
          !answer.collectorUserIds.includes(whoseWord as string)
        )
          throw coded.notFound("safety_photo_not_found", "photo not found");
        await recordAccess(
          em,
          { userId: a.userID, name: await callerName(a), role: primaryRole(a) },
          a.tenantID,
          await athleteOr404(em, authorisation.athleteId),
          "photos",
          `Pickup at ${s.event.title}`,
          s.event.id,
          a,
        );
        return authorisation;
      });
      return files.ownedFileUrl({
        fileId: p.photoRef!,
        ownerId: p.id,
        purpose: "pickup_photo",
      });
    }),
);

/** The note a station-only arrival's mark carries (the guardian tracker and the roster read it). */
export const STATION_ARRIVAL = "station";

/** The child's latest mark is an arrival typed in at the check-in station, not seen by staff. */
export function heldArrival(marks: readonly { stage: string; note: string | null }[] | undefined) {
  const last = marks?.[marks.length - 1];
  return last?.stage === "arrived" && last.note === STATION_ARRIVAL;
}

async function markStage(
  em: Em,
  a: Caller,
  s: Session,
  athleteId: string,
  stage: SessionStage,
  note: string | null,
  existing: Map<string, { stage: SessionStage; at: string; by: never; note: string | null }[]>,
  when?: Date,
): Promise<boolean> {
  const m = existing.get(`${s.event.id}:${athleteId}`) ?? [];
  if (checkStageAdvance({ marks: m }, stage)) return false;
  const at = when ?? new Date();
  em.create(MarkRow, {
    eventId: s.event.id as never,
    athleteId: athleteId as never,
    stage,
    tenantId: a.tenantID as never,
    at,
    byUser: a.userID as never,
    note,
  });
  existing.set(`${s.event.id}:${athleteId}`, [
    ...m,
    { stage, at: at.toISOString(), by: a.userID as never, note },
  ]);
  return true;
}

export const advanceSession = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/safety/sessions/:eventId/stage",
    tags: ["safety-always"],
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    eventId: string;
    athleteIds: string[];
    stage: string;
    /** ISO time the desk saw the arrival (offline replay); the caller bounds it, default now. */
    at?: string;
    /**
     * Record the stage but send guardians nothing for it: an arrival typed in at the check-in
     * station that no member of staff saw. Their "checked in" notice follows when staff check in.
     */
    holdNotice?: boolean;
  }): Promise<SessionSafetyWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("pickup", a.tenantID);
      const { s, acc } = await coachSession(a, req.eventId);
      const stage = req.stage as SessionStage;
      const when = req.at ? new Date(req.at) : undefined;
      if (when && Number.isNaN(when.getTime()))
        throw coded.invalidArgument("safety_is_not_time", "at isn't a time");
      if (!["arrived", "checked_in", "running", "ended"].includes(stage))
        throw coded.invalidArgument(
          "safety_choose_arrived_checked_in_running",
          "Choose arrived, checked in, running or ended",
        );
      if (s.event.status === "cancelled")
        throw coded.failedPrecondition(
          "safety_this_session_was_cancelled",
          "This session was cancelled",
        );
      // The desk records arrivals; starting and ending a session stays with its coaches.
      if (!acc.coach && stage !== "arrived" && stage !== "checked_in")
        throw coded.permissionDenied(
          "safety_front_desk_records_arrivals",
          "The front desk records arrivals and check-ins; the coach starts and ends the session",
        );
      // Only an ARRIVAL can be held back from guardians: a later stage (checked in, running, ended)
      // is never silenced, whatever the caller sends (review S1).
      const hold = req.holdNotice === true && stage === "arrived";
      const intents: Parameters<typeof notify>[0][number][] = [];
      const result = await write(a, "advanceSession", req.idempotencyKey, async (em) => {
        await rememberCaller(em, a, "staff");
        const me = await staffOfUser(em, a.userID);
        if (me) {
          const check = checkStaffAssignment(await credentialsOf(em, [me.id]), me.id, today());
          if (!check.ok)
            throw coded.failedPrecondition(
              "safety_failed_precondition",
              assignmentBlockedMessage(me.name, check)!,
            );
        }
        if (stage === "running") {
          const { ratio } = await ratioFor(em, s, undefined, a.tenantID);
          if (ratio.blocksStart)
            throw coded.failedPrecondition("safety_failed_precondition", ratio.message);
          // ACA-1372: staff under 18 and volunteers are never the only adult in charge. A session
          // saved before the rule (or whose adult left it) doesn't start until one is on it.
          const standing = await standingsOf(em, s.coachStaffIds);
          const lead = checkAdultInCharge(s.coachStaffIds, (id) => standing.get(id), today());
          if (!lead.ok)
            throw coded.failedPrecondition("safety_session_needs_adult_in_charge", lead.message!);
          if (!(await em.findOne(StartRow, { eventId: s.event.id as never })))
            em.create(StartRow, {
              eventId: s.event.id as never,
              tenantId: a.tenantID as never,
              startedAt: new Date(),
              startedBy: a.userID as never,
            });
        }
        const roster = new Set(s.roster.map((r) => r.athleteId));
        const ids = req.athleteIds.length
          ? req.athleteIds
          : [...roster].filter((id) => !s.declined.includes(id));
        const marks = await marksFor(em, [s.event.id]);
        const guardians = await guardiansOf(em, ids);
        const names = new Map(s.roster.map((r) => [r.athleteId, r.firstName]));
        for (const id of ids) {
          if (!roster.has(id))
            throw coded.invalidArgument(
              "safety_that_athlete_is_not_on_this",
              "That athlete isn't on this roster",
            );
          const cur = currentStage({ marks: marks.get(`${s.event.id}:${id}`) ?? [] });
          // Running / ended apply only to athletes who are here, and not to one whose only arrival
          // was typed in at the station: they stay "arrived, not seen by staff", their held notice
          // stays held, until a member of staff checks them in (review S4).
          if (
            (stage === "running" || stage === "ended") &&
            (cur === null || heldArrival(marks.get(`${s.event.id}:${id}`)))
          )
            continue;
          if (
            (await markStage(
              em,
              a,
              s,
              id,
              stage,
              hold ? STATION_ARRIVAL : null,
              marks as never,
              when,
            )) &&
            !hold
          )
            intents.push(
              ...sessionStageIntents({
                athleteId: id,
                athleteFirstName: names.get(id) ?? "Your child",
                eventId: s.event.id,
                eventTitle: s.event.title,
                stage,
                stageLabel: SESSION_STAGE_LABELS[stage],
                guardianUserIds: guardians.get(id) ?? [],
                at: new Date().toISOString(),
                localTime: localTime(new Date().toISOString(), s.timeZone),
              }),
            );
        }
        await em.flush();
        return sessionView(em, a, s, acc);
      });
      await notify(intents);
      return result;
    }),
);

// --- the gate -----------------------------------------------------------------------------------

/**
 * The child's CURRENT guardians for a release (ACA-2769): people's active links, kept only where
 * the guardian's own pickup row here is unrevoked (`linked`: whose codes may release), and of those
 * the ones people lets collect the child themself (`collecting`: `canPickUp` on the link, ACA-2769
 * d1b). Both read from people at decision time, never from safety's copy. Null when people can't
 * be asked (the release then fails closed). Ids only.
 *
 * @param athleteId - the child (`ath_…`).
 * @param auths - every pickup row of the child (safety's copy).
 */
async function currentGuardians(
  athleteId: string,
  auths: readonly Authorisation[],
): Promise<{ linked: string[]; collecting: string[] } | null> {
  const answer = await people.releasingGuardiansInternal({ athleteId }).catch(() => null);
  if (!answer || !Array.isArray(answer.userIds) || !Array.isArray(answer.collectorUserIds))
    return null;
  const inPeople = new Set(answer.userIds);
  const collectors = new Set(answer.collectorUserIds);
  const linked = auths
    .filter((p) => p.isGuardian && !p.revokedAt && p.guardianUserId)
    .map((p) => p.guardianUserId as string)
    .filter((u) => inPeople.has(u));
  return { linked, collecting: linked.filter((u) => collectors.has(u)) };
}

/** The catalogue code for a release answer the apps translate (ACA-2769); null = show the text. */
function reasonCodeOf(reason: string): string | null {
  if (reason === PICKUP_CODE_NO_LONGER_VALID) return "safety_pickup_code_no_longer_valid";
  if (reason === PICKUP_CHECK_UNAVAILABLE) return "safety_pickup_check_unavailable";
  return null;
}

interface VerifyPickupRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  eventId: string;
  /** Required for `person` and `unknown`; found from the code otherwise. */
  athleteId?: string;
  /** `{ kind: "code", code }` · `{ kind: "person", authorisationId }` · `{ kind: "unknown", description }` */
  presented: { kind: string; code?: string; authorisationId?: string; description?: string };
}

export const verifyPickup = api(
  {
    expose: true,
    auth: true,
    method: "POST",
    path: "/safety/pickup-verify",
    tags: ["safety-always"],
    sensitive: true,
  },
  async (req: VerifyPickupRequest): Promise<VerifyPickupResultWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("pickup", a.tenantID);
      const { s, acc } = await coachSession(a, req.eventId);
      if (!acc.coach && !can(a, "reception.checkin", s.scopePath))
        throw coded.notFound("safety_session_not_found", "session not found");
      const p = req.presented;
      let presented: PickupPresentation;
      if (p.kind === "code") presented = { kind: "code", code: (p.code ?? "").replace(/\s/g, "") };
      else if (p.kind === "person") {
        if (!p.authorisationId)
          throw coded.invalidArgument(
            "safety_choose_person_from_list",
            "Choose the person from the list",
          );
        presented = { kind: "person", authorisationId: p.authorisationId };
      } else if (p.kind === "unknown")
        presented = { kind: "unknown", description: p.description ?? "" };
      else throw coded.invalidArgument("safety_unknown_presentation", "Unknown presentation");

      const intents: Parameters<typeof notify>[0][number][] = [];
      const alerts: Parameters<typeof publishAlert>[1][] = [];
      // ACA-3101 s7: a blocked pickup's notices are built after the commit, once iam has said which
      // safeguarding leads cover the child's node (never inside the transaction; ids only here).
      const blocked: { pickup: BlockedPickup; alertUserId: string | null; rota: string[] }[] = [];
      const out = await write(a, "verifyPickup", req.idempotencyKey, async (em) => {
        await rememberCaller(em, a, "staff");
        const settings = await loadSettings(em, a.tenantID);
        const alertUserId = (settings.pickupPolicy.alertUserId as string | null) ?? null;
        const rota = alertUserId ? [] : (await dslRota(em)).map((r) => r.userId);
        const roster = new Set(s.roster.map((r) => r.athleteId));
        const at = new Date();
        const hash = presented.kind === "code" ? hashCode(a.tenantID, presented.code) : null;
        let athleteId = req.athleteId ?? null;
        if (athleteId) fromPublicId("athlete", athleteId);
        if (!athleteId && hash) {
          const live = (
            await em.find(CodeRow, { codeHash: hash, usedAt: null, cancelledAt: null })
          ).find((c) => roster.has(c.athleteId) && c.expiresAt > at);
          athleteId = live?.athleteId ?? null;
        }
        if (athleteId && !roster.has(athleteId))
          throw coded.invalidArgument(
            "safety_that_athlete_is_not_on_this_2",
            "That athlete isn't on this session's roster",
          );
        if (!athleteId) {
          if (presented.kind !== "code")
            throw coded.invalidArgument(
              "safety_choose_athlete_being_collected",
              "Choose the athlete being collected",
            );
          // A code that matches nobody here: nothing is released; the leads who cover the session's
          // node are told (no child is known, so none is named).
          const ref = newPublicId("pickupEvent");
          blocked.push({
            alertUserId,
            rota,
            pickup: {
              athleteId: null,
              eventId: s.event.id,
              nodePath: s.scopePath || null,
              guardianUserIds: [],
              at: at.toISOString(),
              pickupEventId: ref,
              localTime: localTime(at.toISOString(), s.timeZone),
            },
          });
          return {
            outcome: "blocked",
            reason: "That code doesn't match anyone in this session",
            reasonCode: null,
            athleteId: null,
            athleteName: null,
            collector: null,
            pickupEvent: null,
            alerted: true,
          };
        }
        const x = await athleteOr404(em, athleteId);
        const allAuths = await em.find(AuthorisationRow, { athleteId: x.id as never });
        const codeRows = hash
          ? await em.find(CodeRow, { athleteId: x.id as never, codeHash: hash })
          : [];
        // ACA-2769 (SAFEGUARDING): who is a guardian of this child NOW is people's answer (the
        // source of truth), never only safety's copy, which an "unlinked" delayed, lost or out of
        // order would leave stale. A guardian counts only while people links them AND their own
        // pickup row here is unrevoked (an erased member keeps the link but not the row). Only
        // their codes release, and only their own guardian rows stay on the list. People can't be
        // asked: nothing is released and the lead is alerted (decidePickup, fail closed).
        // ACA-2769 d1b: a guardian whose pickup is off in people (`canPickUp`) is never released,
        // by code, from the list or on the person path: their own row stays off the list here and
        // a code made out to them answers "Code no longer valid". Read at decision time, with the
        // link, in the same people call; a failed call refuses everything (fail closed).
        // ACA-2769 d1v: a pickup person (not a guardian's own row) carries the word of the guardian
        // who added them, so they stand only while that guardian may collect the child themself
        // right now in people (linked, own row unrevoked, `canPickUp` on). This closes two ways
        // round: a guardian whose link ended while safety never heard (the "unlinked" lost, delayed
        // or overtaken), whose people were therefore never suspended; and a guardian whose pickup
        // is off delegating to someone they add (the CTO's "never released, by any path"). Such a
        // person is treated as suspended: off the list, a code naming them refused, no name or
        // photo back. A guardian who may collect takes them over by saving them (savePickupPerson
        // makes the saver the adder).
        const current = await currentGuardians(x.id, allAuths);
        const linkedGuardians = current?.linked ?? null;
        const auths = current
          ? allAuths.filter(
              (row) => !row.isGuardian || current.collecting.includes(row.guardianUserId as string),
            )
          : allAuths;
        const suspendedAt = at.toISOString();
        const decision = decidePickup({
          athleteId: x.id as never,
          presented,
          linkedGuardians,
          collectingGuardians: current?.collecting ?? null,
          authorisations: auths.map((row) => {
            const d = toDomainAuth(row);
            return !row.isGuardian &&
              !d.suspendedAt &&
              current &&
              !current.collecting.includes(row.addedBy as string)
              ? { ...d, suspendedAt }
              : d;
          }),
          // Only rows whose keyed hash matches carry the entered digits; nothing else can match.
          codes: codeRows.map((c) =>
            toDomainCode(c, presented.kind === "code" ? presented.code : null),
          ),
          policy: settings.pickupPolicy,
          now: at,
        });
        const usedRow = decision.code
          ? (codeRows.find((c) => c.issuedAt.toISOString() === decision.code!.issuedAt) ?? null)
          : null;
        const collectorName =
          decision.authorisation?.name ??
          (presented.kind === "unknown"
            ? presented.description.trim() || "Unknown person"
            : "Unknown person");
        const pe = em.create(PickupEventRow, {
          id: newPublicId("pickupEvent") as never,
          tenantId: a.tenantID as never,
          athleteId: x.id as never,
          eventId: s.event.id as never,
          eventTitle: s.event.title,
          outcome: decision.outcome,
          method: decision.method,
          collectorName,
          authorisationId: (decision.authorisation?.id ?? null) as never,
          codeHint: hash && presented.kind === "code" ? presented.code.slice(-2) : null,
          verifiedBy: a.userID as never,
          verifiedByName: await callerName(a),
          at,
          reason: decision.reason,
        });
        const guardians = (await guardiansOf(em, [x.id])).get(x.id) ?? [];
        if (decision.outcome === "released") {
          if (usedRow) usedRow.usedAt = at;
          const who = decision.authorisation
            ? `${decision.authorisation.name.split(" ")[0]}${decision.method === "code" ? " (code)" : ""}`
            : "Guardian";
          await markStage(
            em,
            a,
            s,
            x.id,
            "picked_up",
            who,
            (await marksFor(em, [s.event.id])) as never,
          );
          intents.push(
            ...pickupCompletedIntents({
              athleteId: x.id,
              athleteFirstName: x.firstName,
              eventId: s.event.id,
              pickedUpBy: decision.authorisation?.name ?? "a guardian",
              guardianUserIds: guardians,
              at: at.toISOString(),
              pickupEventId: pe.id,
              localTime: localTime(at.toISOString(), s.timeZone),
            }),
          );
          alerts.push({
            kind: "pickup_released",
            refId: pe.id,
            athleteId: x.id,
            eventId: s.event.id,
            staffId: null,
            severity: null,
            recipientUserIds: guardians,
          });
        } else {
          // The leads who cover the child's node (a child with no node: the root's leads).
          blocked.push({
            alertUserId,
            rota,
            pickup: {
              athleteId: x.id,
              eventId: s.event.id,
              nodePath: x.scopePath || null,
              guardianUserIds: guardians,
              at: at.toISOString(),
              pickupEventId: pe.id,
              localTime: localTime(at.toISOString(), s.timeZone),
            },
          });
        }
        await recordAudit(a, a.tenantID, {
          action: "pickup.verified",
          scopePath: x.scopePath,
          target: {
            type: "pickup_event",
            id: pe.id,
            label: decision.outcome,
            athleteId: x.id,
            eventId: s.event.id,
          },
          changes: [
            { field: "outcome", after: decision.outcome, class: "internal" },
            { field: "method", after: decision.method, class: "internal" },
            { field: "collector", after: collectorName, class: "pii" },
          ],
          reason: decision.reason,
          idempotencyKey: req.idempotencyKey,
        });
        await em.flush();
        return {
          outcome: decision.outcome,
          reason: decision.reason,
          reasonCode: reasonCodeOf(decision.reason),
          athleteId: x.id,
          athleteName: fullName(x),
          collector: decision.authorisation
            ? {
                name: decision.authorisation.name,
                relationship: decision.authorisation.relationship,
                photoRef: decision.authorisation.photoRef,
              }
            : null,
          pickupEvent: pickupEventView(pe),
          alerted: decision.alert,
        };
      });
      // After the commit (a replay records nothing new and sends nothing again): the leads who
      // cover the pickup's node, never a lead of another branch; the whole rota only when iam or
      // tenancy can't answer (noticeLeads alerts Ops then). No child's name for anyone.
      for (const b of blocked) {
        const leadsFor = b.alertUserId
          ? () => []
          : await noticeLeads(a.tenantID, b.rota, "pickup_blocked");
        const notice = blockedPickupNotices(
          b.pickup,
          blockedPickupLeads(b.alertUserId, leadsFor, b.pickup.nodePath),
        );
        intents.push(...notice.intents);
        alerts.push(notice.alert);
      }
      await notify(intents);
      for (const al of alerts) await publishAlert(a.tenantID, al);
      return out;
    }),
);

// --- incidents + return-to-play -------------------------------------------------------------------

interface ReportIncidentRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  athleteId: string;
  eventId: string | null;
  kind: string;
  occurredAt: string;
  location: string;
  bodyPart: string | null;
  description: string;
  firstAidGiven: string;
  suspectedConcussion: boolean;
  outcome: string;
  /** Photos / scans uploaded as `incident_attachment` files by the reporter (up to 5). */
  attachmentFileIds?: string[];
}

export const reportIncident = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/safety/incidents",
    tags: ["safety-always"],
  },
  async (req: ReportIncidentRequest): Promise<IncidentWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("incidents", a.tenantID);
      // ACA-2708 (flag care.safeguardingTypeMinimum): a kind the academy switched off is refused;
      // injury, illness and other never are.
      await requireIncidentKindOn(a.tenantID, req.kind);
      const attachments = await ownUploads(a, req.attachmentFileIds, "incident_attachment");
      const s = req.eventId ? (await coachSession(a, req.eventId)).s : null;
      const intents: Parameters<typeof notify>[0][number][] = [];
      let alert: Parameters<typeof publishAlert>[1] | null = null;
      // Who hears about it is looked up AFTER the incident commits: a failed query there would
      // abort this transaction and lose the report.
      let staffLookup: { incidentId: string; athleteId: string; sessionStaffIds: string[] } | null =
        null;
      let staffPush: Parameters<typeof notifyStaffOfIncident>[0] | null = null;
      const out = await write(a, "reportIncident", req.idempotencyKey, async (em) => {
        const x = await athleteOr404(em, req.athleteId);
        if (!(await coachesAthlete(em, a, x.id)))
          throw coded.notFound("safety_athlete_not_found", "athlete not found");
        await rememberCaller(em, a, "staff");
        const draft = {
          athleteId: x.id as never,
          eventId: (req.eventId ?? null) as never,
          kind: req.kind as never,
          occurredAt: req.occurredAt,
          location: req.location,
          bodyPart: req.bodyPart?.trim() || null,
          description: req.description,
          firstAidGiven: req.firstAidGiven,
          suspectedConcussion: req.suspectedConcussion,
          outcome: req.outcome,
        };
        if (!(req.kind in INCIDENT_KIND_LABELS))
          throw coded.invalidArgument("safety_choose_what_happened", "Choose what happened");
        const why = validateIncidentDraft(draft, new Date());
        if (why) throw coded.invalidArgument("safety_invalid_argument", why);
        const occurredAt = new Date(req.occurredAt);
        const i = em.create(IncidentRow, {
          id: newPublicId("incident") as never,
          tenantId: a.tenantID as never,
          athleteId: x.id as never,
          eventId: (req.eventId ?? null) as never,
          eventTitle: s?.event.title ?? null,
          kind: req.kind,
          occurredAt,
          location: req.location.trim(),
          bodyPart: draft.bodyPart,
          description: req.description.trim(),
          firstAidGiven: req.firstAidGiven.trim(),
          suspectedConcussion: req.suspectedConcussion,
          outcome: req.outcome.trim(),
          reportedBy: a.userID as never,
          reportedByName: await callerName(a),
          reportedAt: new Date(),
          status: "awaiting_sign_off",
          signOff: null,
          rtp: req.suspectedConcussion
            ? {
                incidentId: "",
                athleteId: x.id as never,
                startedAt: occurredAt.toISOString(),
                completed: [],
                medicalClearance: null,
              }
            : null,
          attachmentFileIds: attachments,
          version: 1,
        });
        if (i.rtp) i.rtp = { ...i.rtp, incidentId: i.id };
        const guardians = (await guardiansOf(em, [x.id])).get(x.id) ?? [];
        // Owned by the incident; every reader goes through `incidentAttachmentUrl`.
        if (attachments.length)
          await files.attachFiles({ fileIds: attachments, ownerId: i.id, readers: [] });
        intents.push(
          ...incidentReportedIntents({
            incidentId: i.id,
            athleteId: x.id,
            athleteFirstName: x.firstName,
            guardianUserIds: guardians,
            at: new Date().toISOString(),
          }),
        );
        staffLookup = {
          incidentId: i.id as string,
          athleteId: x.id as string,
          sessionStaffIds: s ? [...s.coachStaffIds] : [],
        };
        alert = {
          kind: "incident_reported",
          refId: i.id,
          athleteId: x.id,
          eventId: req.eventId ?? null,
          staffId: null,
          severity: req.suspectedConcussion ? "suspected_concussion" : null,
          recipientUserIds: guardians,
        };
        staffPush = { incidentId: i.id, scopePath: x.scopePath, reportedBy: a.userID };
        // ACA-4009 h2: a neutral label ("Incident record"), the kind in the special diff only.
        await recordAudit(
          a,
          a.tenantID,
          incidentReportedAudit({
            incidentId: i.id,
            athleteId: x.id,
            scopePath: x.scopePath,
            kind: req.kind,
            suspectedConcussion: req.suspectedConcussion,
            eventId: req.eventId ?? null,
            idempotencyKey: req.idempotencyKey,
          }),
        );
        await em.flush();
        return (await incidentViews(em, a, [i]))[0]!;
      });
      await notify(intents);
      if (staffLookup) await notify(await incidentStaffIntents(a, staffLookup));
      if (alert) await publishAlert(a.tenantID, alert);
      if (staffPush) await notifyStaffOfIncident(staffPush);
      return out;
    }),
);

/**
 * The welfare lead and the head coach: kind only, no child, no detail (mandatory). Runs after the
 * incident is committed, in its own read, and never throws: a failure means nobody is told here.
 */
async function incidentStaffIntents(
  a: ReturnType<typeof tenantCaller>,
  l: { incidentId: string; athleteId: string; sessionStaffIds: string[] },
) {
  try {
    const recipientUserIds = await withTenant(await getOrm(), a, (em) =>
      incidentStaffRecipients(em, a.tenantID, {
        athleteId: l.athleteId,
        sessionStaffIds: l.sessionStaffIds,
        reporterUserId: a.userID,
      }),
    );
    return staffIntents({
      kind: "incident_reported_staff",
      recordId: l.incidentId,
      data: { incidentId: l.incidentId },
      recipientUserIds,
      at: new Date().toISOString(),
    });
  } catch {
    return [];
  }
}

/** Adds one field detail beside the stable code (the client reads `rtpStage` to name the stage). */
function withDetail(e: APIError, d: { field: string; message: string }): APIError {
  const prev = (e.details ?? {}) as { fields?: unknown[] };
  return e.withDetails({ ...prev, fields: [...(prev.fields ?? []), d] });
}

export const advanceRtp = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/safety/incidents/:incidentId/rtp",
    tags: ["safety-always"],
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    incidentId: string;
    /**
     * The stage the caller saw in progress when they confirmed (CN-24). When the plan has moved
     * since, the advance is refused (`aborted`, `safety_rtp_already_moved`, naming where the plan
     * is now) instead of skipping a stage. Older clients that send none keep the plain advance.
     */
    fromStage?: string;
  }): Promise<IncidentWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("incidents", a.tenantID);
      if (req.fromStage !== undefined && !isRtpStage(req.fromStage))
        throw coded.invalidArgument(
          "safety_rtp_unknown_stage",
          `fromStage is one of ${RTP_STAGES.map((s) => s.stage).join(", ")}`,
        );
      let step: { recordId: string; athleteId: string; cleared: boolean } | null = null;
      const out = await write(a, "advanceRtp", req.idempotencyKey, async (em) => {
        const { i, x } = await incidentOr404(em, a, req.incidentId);
        if (!(await coachesAthlete(em, a, x.id)) && !can(a, "safety.manage", null))
          throw coded.permissionDenied(
            "safety_only_athlete_s_coach",
            "Only the athlete's coach or academy staff can record return-to-play progress",
          );
        if (!i.rtp)
          throw coded.failedPrecondition(
            "safety_this_incident_has_no_return",
            "This incident has no return-to-play plan",
          );
        if (req.fromStage !== undefined && isRtpStage(req.fromStage)) {
          const stale = rtpStaleAdvance(i.rtp, req.fromStage, new Date());
          if (stale)
            throw withDetail(
              coded.aborted("safety_rtp_already_moved", rtpStaleAdvanceMessage(stale)),
              { field: "rtpStage", message: stale.cleared ? "cleared" : stale.now },
            );
        }
        try {
          i.rtp = advanceRtpPlan(i.rtp, a.userID as never, new Date());
        } catch (e) {
          throw coded.failedPrecondition("safety_failed_precondition", (e as Error).message);
        }
        i.version += 1;
        await recordAudit(a, a.tenantID, {
          action: "incident.rtp_updated",
          scopePath: x.scopePath,
          target: { type: "incident", id: i.id, athleteId: x.id },
          changes: [
            { field: "rtpStage", after: i.rtp.completed.at(-1)?.stage ?? null, class: "special" },
          ],
          idempotencyKey: req.idempotencyKey,
        });
        step = {
          recordId: `${i.id}:${i.rtp.completed.length}`,
          athleteId: x.id as string,
          // The server's clear flag: this advance completed the protocol.
          cleared: i.rtp.completed.length >= RTP_STAGES.length,
        };
        return (await incidentViews(em, a, [i]))[0]!;
      });
      // After the step committed: guardians and coaches hear a status word, nothing more; the
      // last step tells them the athlete is cleared to play.
      if (step) {
        const done = step as { recordId: string; athleteId: string; cleared: boolean };
        await notifyRtp(a, {
          recordId: done.recordId,
          athleteId: done.athleteId,
          status: done.cleared ? "cleared" : "step",
        });
      }
      return out;
    }),
);

// --- "I'm concerned" ----------------------------------------------------------------------------

/**
 * Raise a safeguarding concern. Routed to the DSL rota; the raiser gets a receipt only and can
 * never read the case back (unless they are on the rota). Coaches of the athlete, console staff,
 * the athlete's guardians and the athlete themself may raise one.
 */
export const raiseConcern = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/safety/concerns",
    tags: ["safety-always"],
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    athleteId: string;
    category: string;
    severity: string;
    summary: string;
    /** Photos / files uploaded as `safeguarding_evidence` by the raiser (up to 5). */
    evidenceFileIds?: string[];
  }): Promise<ConcernReceiptWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("raiseConcern", a.tenantID);
      if (!can(a, "safeguarding.concern.raise", null))
        throw coded.permissionDenied(
          "safety_missing_permission_safeguarding_concern_raise",
          "missing permission safeguarding.concern.raise",
        );
      const evidence = await ownUploads(a, req.evidenceFileIds, "safeguarding_evidence");
      const intents: Parameters<typeof notify>[0][number][] = [];
      let alert: Parameters<typeof publishAlert>[1] | null = null;
      let routed: RoutedCase | null = null;
      const out = await write(a, "raiseConcern", req.idempotencyKey, async (em) => {
        const x = await athleteOr404(em, req.athleteId);
        const allowed =
          (await coachesAthlete(em, a, x.id)) ||
          consoleCovers(a, x.scopePath) ||
          (await isGuardianOf(em, a.userID, x.id)) ||
          (await selfAthleteOf(em, a.userID)) === x.id;
        if (!allowed) throw coded.notFound("safety_athlete_not_found", "athlete not found");
        if (!(req.category in CONCERN_CATEGORIES))
          throw coded.invalidArgument(
            "safety_choose_what_concern_is_about",
            "Choose what the concern is about",
          );
        const why = validateConcern(req as never);
        if (why) throw coded.invalidArgument("safety_invalid_argument", why);
        await enrolInRota(em, a);
        const year = new Date().getUTCFullYear();
        const [row] = await em.execute<{ seq: number }[]>(
          `INSERT INTO case_counters (tenant_id, year, seq)
           VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, 1)
           ON CONFLICT (tenant_id, year) DO UPDATE SET seq = case_counters.seq + 1
           RETURNING seq`,
          [year],
        );
        void CounterRow;
        // The case table answers only inside a transaction that opened it for safeguarding.
        await em.execute("select set_config('app.safeguarding', 'on', true)");
        const c = em.create(CaseRow, {
          id: newPublicId("safeguardingCase") as never,
          tenantId: a.tenantID as never,
          reference: caseReference(year, row!.seq),
          athleteId: x.id as never,
          category: req.category,
          severity: req.severity,
          summary: req.summary.trim(),
          raisedBy: a.userID as never,
          raisedByName: await callerName(a),
          raisedAt: new Date(),
          status: "new",
          assignedTo: null,
          assignedToName: null,
          restrictedTo: [],
          readerNames: {},
          notes: [],
          evidenceFileIds: evidence,
          closedAt: null,
          version: 1,
        });
        await em.flush();
        // Sealed once attached: no reader in files, so the raiser can't read it back; the case's
        // readers open it through `caseEvidenceUrl`.
        if (evidence.length)
          await files.attachFiles({ fileIds: evidence, ownerId: c.id, readers: [] });
        const rota = await dslRota(em);
        // ACA-3088: the leads of the case's node hear of it (the shared lead rule): the child's
        // branch's leads and the root's leads. A branch with no lead of its own: the root's leads,
        // and Ops is alerted after the commit.
        const routing = await routeCase(
          a.tenantID,
          rota.map((r) => r.userId),
          x.scopePath,
          c.id as string,
        );
        routed = { caseId: c.id as string, routing };
        intents.push(
          ...concernRaisedIntents({
            caseId: c.id,
            severity: c.severity,
            dslUserIds: routing.recipients,
            at: new Date().toISOString(),
          }),
        );
        alert = {
          kind: "concern_raised",
          refId: c.id,
          athleteId: null,
          eventId: null,
          staffId: null,
          severity: c.severity,
          recipientUserIds: routing.recipients,
        };
        const to = new Set(routing.recipients);
        const names = rota.filter((r) => to.has(r.userId)).map((r) => r.name);
        // Neither the child nor the summary on the chain: the audit log is wider than the rota
        // (ACA-2200, threat model F-02). The audit service also hides every case event from
        // anyone without `safeguarding.cases.read`, and withholds the reporter from those who have it.
        await recordAudit(a, a.tenantID, {
          action: "safeguarding_case.raised",
          scopePath: x.scopePath,
          target: { type: "safeguarding_case", id: c.id, label: c.reference },
          changes: [
            { field: "category", after: c.category, class: "special" },
            { field: "severity", after: c.severity, class: "special" },
          ],
          idempotencyKey: req.idempotencyKey,
        });
        // With no lead for the case's node the concern reaches no reader: the receipt says so
        // (`noLead`), and the academy's owners and admins are told below, without any detail.
        return {
          reference: c.reference,
          routedTo: names.length ? names.join(", ") : NO_LEAD_ROUTED_TO,
          noLead: routing.noLead,
          ownerTold: false,
        };
      });
      await notify(intents);
      if (alert) await publishAlert(a.tenantID, alert);
      await alertBranchWithoutLead(a.tenantID, routed);
      // After the case committed: nothing about the notice can undo or delay it.
      if (out.noLead)
        return { ...out, ownerTold: (await tellOwnersNoLead(a.tenantID, new Date(), 1)) > 0 };
      return out;
    }),
);

/**
 * A child-safety report or escalation from the academy community (spec 055; review 2026-11-12,
 * M1), handed over by the community service as the system: it ALWAYS opens a case. The reporter's
 * relation to a child is not asked (the community already checked that they could see the item),
 * and there may be no child at all (an untagged post, a live stream): the case then names none.
 * The summary is the community's fixed sentence with ids, never the member's words. Not exposed.
 */
export const raiseCommunityConcern = api(
  { expose: false, auth: true, method: "POST", path: "/internal/safety/community-concerns" },
  async (req: {
    idempotencyKey: string;
    /** A tagged athlete, when the item has one this service knows; otherwise null. */
    athleteId: string | null;
    /** The member who reported, or the moderator who escalated (never shown as the raiser). */
    raisedBy: string;
    summary: string;
  }): Promise<{ reference: string }> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("user", req.raisedBy);
      const intents: Parameters<typeof notify>[0][number][] = [];
      let alert: Parameters<typeof publishAlert>[1] | null = null;
      let noLead = false;
      let routed: RoutedCase | null = null;
      const out = await write(a, "raiseCommunityConcern", req.idempotencyKey, async (em) => {
        // An athlete this service doesn't know (not synced yet, archived) is no reason to drop
        // the concern: the case is opened without one.
        const x = req.athleteId
          ? await em.findOne(AthleteRow, { id: req.athleteId as never })
          : null;
        const year = new Date().getUTCFullYear();
        const [row] = await em.execute<{ seq: number }[]>(
          `INSERT INTO case_counters (tenant_id, year, seq)
           VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, 1)
           ON CONFLICT (tenant_id, year) DO UPDATE SET seq = case_counters.seq + 1
           RETURNING seq`,
          [year],
        );
        await em.execute("select set_config('app.safeguarding', 'on', true)");
        const c = em.create(CaseRow, {
          id: newPublicId("safeguardingCase") as never,
          tenantId: a.tenantID as never,
          reference: caseReference(year, row!.seq),
          athleteId: (x?.id ?? null) as never,
          category: "online",
          severity: "high",
          summary: req.summary.trim().slice(0, 2000),
          raisedBy: req.raisedBy as never,
          raisedByName: COMMUNITY_RAISER,
          raisedAt: new Date(),
          status: "new",
          assignedTo: null,
          assignedToName: null,
          restrictedTo: [],
          readerNames: {},
          notes: [],
          evidenceFileIds: [],
          closedAt: null,
          version: 1,
        });
        await em.flush();
        const rota = await dslRota(em);
        // ACA-3088: the leads of the case's node (the child's branch and the root; the root for a
        // case naming no child), as for an ordinary concern.
        const routing = await routeCase(
          a.tenantID,
          rota.map((r) => r.userId),
          x?.scopePath ?? null,
          c.id as string,
        );
        routed = { caseId: c.id as string, routing };
        noLead = routing.noLead;
        intents.push(
          ...concernRaisedIntents({
            caseId: c.id,
            severity: c.severity,
            dslUserIds: routing.recipients,
            at: new Date().toISOString(),
          }),
        );
        alert = {
          kind: "concern_raised",
          refId: c.id,
          athleteId: null,
          eventId: null,
          staffId: null,
          severity: c.severity,
          recipientUserIds: routing.recipients,
        };
        // Ids and enums only on the chain: no summary, no name.
        await recordSystemAudit(a.tenantID, COMMUNITY_RAISER, {
          action: "safeguarding_case.raised",
          scopePath: x?.scopePath ?? "",
          target: { type: "safeguarding_case", id: c.id, label: c.reference },
          changes: [
            { field: "category", after: c.category, class: "special" },
            { field: "severity", after: c.severity, class: "special" },
            { field: "source", after: "community", class: "internal" },
          ],
          dedupeKey: `safety.community-concern:${a.tenantID}:${c.id}`,
        });
        return { reference: c.reference };
      });
      await notify(intents);
      if (alert) await publishAlert(a.tenantID, alert);
      await alertBranchWithoutLead(a.tenantID, routed);
      // Same as an ordinary concern: with no lead for the case the owners and admins are told,
      // after the case committed (nothing about the notice can undo or delay it; no detail goes).
      if (noLead) await tellOwnersNoLead(a.tenantID, new Date(), 1);
      return out;
    }),
);

// --- emergency roll-call (coach view) -------------------------------------------------------------

export const emergencyBroadcast = api(
  {
    expose: true,
    sensitive: true,
    tags: ["safety-read"],
    auth: true,
    method: "GET",
    path: "/safety/emergency-broadcasts/:id",
  },
  async ({ id }: { id: string }): Promise<EmergencyBroadcastWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("emergency", a.tenantID);
      fromPublicId("emergencyBroadcast", id);
      return withTenant(await getOrm(), a, async (em) => {
        const b = await em.findOne(BroadcastRow, { id: id as never });
        const staffRecipient = b
          ? await em.findOne(RecipientRow, {
              broadcastId: b.id as never,
              userId: a.userID as never,
              role: "staff",
            })
          : null;
        // A coach reads an alert only once it was sent; console staff see "Not sent" ones too, but
        // (unless they are a staff recipient) only alerts in their reach, like the console list.
        // Anything else answers like an unknown id.
        const allowed =
          !!b &&
          ((!!staffRecipient && (!!staffRecipient.notifiedAt || isConsole(a))) ||
            (isConsole(a) && alertInReach(a, b, await sessionPaths(b.eventIds))));
        if (!b || !allowed) throw coded.notFound("safety_alert_not_found", "alert not found");
        return broadcastView(em, b);
      });
    }),
);
