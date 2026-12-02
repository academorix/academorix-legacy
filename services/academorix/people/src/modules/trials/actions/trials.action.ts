import { isWithin } from "@academorix/domain";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, APIError, type Header } from "encore.dev/api";

import { can, tenantCaller } from "#lib/authz";
import { coachesAt, staffReadScope, type StaffReadScope } from "#lib/coach-scope";
import { coded, guard, withCode } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import type { Caller } from "../../athletes/services/access.service";
import { recordAudit } from "../../people/functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import { scopeForRequest, submit, submittedAudit } from "../../crm/actions/registrations.action";
import { bookingView, teamsByIds } from "../../crm/functions/shared.function";
import {
  TeamRefRow,
  TrialBookingRow,
  TrialCandidateRow,
  TrialSessionRow,
  TrialSlotRow,
  type TeamRef,
  type TrialCandidateEntity,
  type TrialSlotEntity,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import type {
  TrialBoardWire,
  TrialCandidateViewWire,
  TrialSlotViewWire,
} from "../../people/functions/wire.function";
import {
  recordsVideoConsent,
  trialVideoConsentWire,
} from "../functions/trial-video-consent.function";
import { trialistAgeOn } from "../functions/trialist-age.function";
import { gate } from "../../people/functions/gate.function";

/*
 * Teams › Trials (`TrialsApi`): trial sessions per team and the children invited to them —
 * invite → attended / no-show → offer / waitlist / decline → convert.
 *
 * Converting never creates an athlete: it files a registration request through the existing
 * enrollment flow (`crm/registrations.ts` `submit`, preferred team = the trial's team, channel
 * front desk); accepting it in Enrollment › Registrations creates the athlete there.
 *
 * Who: `leads.manage` at the team runs the board (schedule, invite, convert, and sees guardian
 * contact). A coach reaches his own teams only (coach grants on the team node): he sees their
 * sessions and candidates without guardian contact, records attendance and the outcome. A miss
 * is `not_found`. Audited as `trial_booking.saved` (and `registration.submitted` on convert).
 */

const DAY = 86_400_000;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const DECISIONS = ["offer", "waitlist", "decline"] as const;

/** Where the caller's trial reads reach; nothing ⇒ permission_denied. */
export function trialReach(a: Caller): StaffReadScope {
  const reach = staffReadScope(a, "leads.manage");
  if (!reach.staff.length && !reach.coach.length)
    throw coded.permissionDenied(
      "people_missing_permission_leads_manage",
      "missing permission leads.manage",
    );
  return reach;
}

const inReach = (reach: StaffReadScope, t: Pick<TeamRef, "scopePath">) =>
  reach.paths.some((p) => isWithin(t.scopePath, p));
const runs = (a: Caller, t: Pick<TeamRef, "scopePath">) => can(a, "leads.manage", t.scopePath);
const judges = (a: Caller, t: Pick<TeamRef, "scopePath">) =>
  runs(a, t) || coachesAt(a, t.scopePath);
const activeTeam = (t: TeamRef) => t.status !== "archived" && t.seasonStatus === "active";

function invalid(message: string, field: string, fieldMessage = message): never {
  throw withCode(
    APIError.invalidArgument(message).withDetails({
      fields: [{ field, message: fieldMessage }],
    }),
    "people_invalid_argument",
  );
}

async function teamOr404(em: EntityManager, reach: StaffReadScope, id: string): Promise<TeamRef> {
  fromPublicId("team", id);
  const t = await em.findOne(TeamRefRow, { id: id as never }, { filters: { scope: false } });
  if (!t || !inReach(reach, t)) throw coded.notFound("people_team_not_found", "team not found");
  return t;
}

async function slotOr404(
  em: EntityManager,
  reach: StaffReadScope,
  id: string,
  lock = false,
): Promise<{ s: TrialSlotEntity; t: TeamRef }> {
  fromPublicId("trialSlot", id);
  if (lock)
    await em.execute(
      "SELECT 1 FROM trial_slots WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid AND id = ? FOR UPDATE",
      [fromPublicId("trialSlot", id)],
    );
  const s = await em.findOne(TrialSlotRow, { id: id as never }, { filters: { scope: false } });
  const t = s
    ? await em.findOne(TeamRefRow, { id: s.teamId as never }, { filters: { scope: false } })
    : null;
  if (!s || !t || !inReach(reach, t))
    throw coded.notFound("people_trial_not_found", "trial not found");
  return { s, t };
}

export async function candidateOr404(em: EntityManager, reach: StaffReadScope, id: string) {
  fromPublicId("trialCandidate", id);
  const c = await em.findOne(TrialCandidateRow, { id: id as never }, { filters: { scope: false } });
  if (!c) throw coded.notFound("people_candidate_not_found", "candidate not found");
  const { s, t } = await slotOr404(em, reach, c.slotId).catch(() => {
    throw coded.notFound("people_candidate_not_found", "candidate not found");
  });
  return { c, s, t };
}

// --- views -------------------------------------------------------------------------------------

function slotView(
  s: TrialSlotEntity,
  t: TeamRef,
  mine: readonly TrialCandidateEntity[],
  now: Date,
): TrialSlotViewWire {
  const live = mine.filter((c) => c.slotId === s.id && c.status !== "cancelled");
  return {
    id: s.id,
    teamId: t.id,
    teamName: t.name,
    sportKey: t.sportKey,
    branchName: t.branchName,
    venue: s.venue,
    startsAt: s.startsAt.toISOString(),
    endsAt: s.endsAt.toISOString(),
    capacity: s.capacity,
    invited: live.length,
    attended: live.filter((c) => c.status === "attended").length,
    past: s.startsAt.getTime() <= now.getTime(),
  };
}

export function candidateView(
  a: Caller,
  c: TrialCandidateEntity,
  s: TrialSlotEntity,
  t: TeamRef,
  now: Date,
): TrialCandidateViewWire {
  const run = runs(a, t);
  const judge = judges(a, t);
  const started = s.startsAt.getTime() <= now.getTime();
  return {
    id: c.id,
    slotId: c.slotId,
    teamId: t.id,
    teamName: t.name,
    startsAt: s.startsAt.toISOString(),
    child: { ...c.child, age: trialistAgeOn(c.child.dateOfBirth, now) },
    guardian: run
      ? {
          name: `${c.guardian.firstName} ${c.guardian.lastName}`,
          email: c.guardian.email,
          phone: c.guardian.phone,
        }
      : null,
    source: c.source ?? null,
    status: c.status,
    decision: c.decision ?? null,
    note: c.note ?? null,
    registrationId: (c.registrationId as string | null) ?? null,
    invitedAt: c.invitedAt.toISOString(),
    can: {
      attend: judge && started && c.status !== "cancelled" && !c.registrationId,
      decide: judge && c.status === "attended" && !c.registrationId,
      convert: run && c.decision === "offer" && !c.registrationId,
    },
    videoConsent: trialVideoConsentWire(c, now),
    canRecordVideoConsent: recordsVideoConsent(a, t),
  };
}

export const auditTarget = (c: TrialCandidateEntity, t: TeamRef) => ({
  type: "trial_booking",
  id: c.id,
  label: `${c.child.firstName} ${c.child.lastName} · ${t.name}`,
});

// --- reads -------------------------------------------------------------------------------------

/** `trialBoard` — sessions from 30 days ago on with their candidates (a coach: his teams). */
export const trialBoard = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/people/trials" },
  async (): Promise<TrialBoardWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("trials", a.tenantID);
      const reach = trialReach(a);
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const now = new Date();
        const teams = (await em.find(TeamRefRow, {}, { filters: { scope: false } })).filter((t) =>
          inReach(reach, t),
        );
        const byId = new Map(teams.map((t) => [t.id as string, t]));
        const slots = byId.size
          ? await em.find(
              TrialSlotRow,
              {
                teamId: { $in: [...byId.keys()] as never[] },
                startsAt: { $gte: new Date(now.getTime() - 30 * DAY) },
              },
              { filters: { scope: false }, orderBy: { startsAt: "asc" } },
            )
          : [];
        const slotById = new Map(slots.map((s) => [s.id as string, s]));
        const candidates = slots.length
          ? await em.find(
              TrialCandidateRow,
              { slotId: { $in: [...slotById.keys()] as never[] }, status: { $ne: "cancelled" } },
              { filters: { scope: false }, orderBy: { invitedAt: "asc" } },
            )
          : [];
        // Enrollment's trial sessions (lead-linked bookings) in reach, same window — one list of bookings.
        const sessions = (
          await em.find(
            TrialSessionRow,
            { startsAt: { $gte: new Date(now.getTime() - 30 * DAY) } },
            { filters: { scope: false } },
          )
        ).filter((s) => inReach(reach, s));
        const sessionById = new Map(sessions.map((s) => [s.id as string, s]));
        const bookings = sessionById.size
          ? await em.find(
              TrialBookingRow,
              {
                eventId: { $in: [...sessionById.keys()] as never[] },
                status: { $ne: "cancelled" },
              },
              { orderBy: { bookedAt: "asc" } },
            )
          : [];
        const sessionTeams = await teamsByIds(
          em,
          sessions.flatMap((s) => (s.teamId ? [s.teamId as string] : [])),
        );
        const leadBookings = bookings
          .map((b) => {
            const s = sessionById.get(b.eventId)!;
            return bookingView(b, s, s.teamId ? (sessionTeams.get(s.teamId)?.name ?? null) : null);
          })
          .sort((x, y) => x.session.startsAt.localeCompare(y.session.startsAt));
        const runsAny = teams.some((t) => runs(a, t));
        return {
          slots: slots.map((s) => slotView(s, byId.get(s.teamId)!, candidates, now)),
          candidates: candidates.map((c) =>
            candidateView(a, c, slotById.get(c.slotId)!, byId.get(c.teamId)!, now),
          ),
          leadBookings,
          teams: teams
            .filter(activeTeam)
            .sort((x, y) => x.name.localeCompare(y.name))
            .map((t) => ({
              id: t.id,
              name: t.name,
              sportKey: t.sportKey,
              branchName: t.branchName,
            })),
          can: { invite: runsAny, schedule: runsAny },
        };
      });
    }),
);

// --- writes ------------------------------------------------------------------------------------

interface CreateTrialSlotRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  teamId: string;
  startsAt: string;
  durationMinutes: number;
  venue?: string | null;
  capacity: number;
}

/** `createTrialSlot` — a future trial session for a team (`leads.manage` at the team). */
export const createTrialSlot = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/people/trials/slots" },
  async (req: CreateTrialSlotRequest): Promise<TrialSlotViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("trials", a.tenantID);
      const reach = trialReach(a);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "createTrialSlot",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const { s, t, view } = await withTenant(orm, a, async (em) => {
            const team = await teamOr404(em, reach, req.teamId);
            if (!runs(a, team))
              throw coded.permissionDenied(
                "people_your_role_cannot_schedule_trials",
                "your role can't schedule trials",
              );
            const start = Date.parse(req.startsAt);
            const now = new Date();
            if (Number.isNaN(start)) invalid("Choose a start time", "startsAt", "Required");
            if (start <= now.getTime())
              invalid("Trials are scheduled in the future", "startsAt", "Pick a future time");
            if (
              !Number.isInteger(req.durationMinutes) ||
              req.durationMinutes < 30 ||
              req.durationMinutes > 180
            )
              invalid("30 minutes to 3 hours", "durationMinutes");
            if (!Number.isInteger(req.capacity) || req.capacity < 1 || req.capacity > 40)
              invalid("Capacity is 1–40", "capacity", "1–40");
            const slot = em.create(TrialSlotRow, {
              id: newPublicId("trialSlot"),
              tenantId: a.tenantID as never,
              scopeId: team.scopeId,
              scopePath: team.scopePath,
              teamId: team.id,
              venue: req.venue?.trim() || team.branchName || "Main venue",
              startsAt: new Date(start),
              endsAt: new Date(start + req.durationMinutes * 60_000),
              capacity: req.capacity,
              createdByUserId: a.userID as never,
              createdAt: now,
            });
            await em.flush();
            return { s: slot, t: team, view: slotView(slot, team, [], now) };
          });
          await recordAudit(a, a.tenantID, {
            action: "trial_booking.saved",
            scopePath: t.scopePath,
            target: { type: "trial_booking", id: s.id, label: `${t.name} trial` },
            changes: [
              { field: "startsAt", after: view.startsAt, class: "public" },
              { field: "capacity", after: s.capacity, class: "public" },
              { field: "venue", after: s.venue, class: "public" },
            ],
            reason: "Trial session scheduled",
            idempotencyKey: req.idempotencyKey,
          });
          return view;
        },
      );
    }),
);

interface InviteTrialCandidateRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  slotId: string;
  child: { firstName: string; lastName: string; dateOfBirth: string; gender: string };
  guardian: { firstName: string; lastName: string; email: string; phone: string | null };
  source?: string | null;
}

/** `inviteTrialCandidate` — a child onto a future session with room (`leads.manage`). */
export const inviteTrialCandidate = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/people/trials/candidates" },
  async (req: InviteTrialCandidateRequest): Promise<TrialCandidateViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("trials", a.tenantID);
      const reach = trialReach(a);
      const e: { field: string; message: string }[] = [];
      if (!req.child.firstName?.trim()) e.push({ field: "child.firstName", message: "Required" });
      if (!req.child.lastName?.trim()) e.push({ field: "child.lastName", message: "Required" });
      if (!ISO_DATE.test(req.child.dateOfBirth ?? ""))
        e.push({ field: "child.dateOfBirth", message: "Date of birth (YYYY-MM-DD)" });
      if (req.child.gender !== "male" && req.child.gender !== "female")
        e.push({ field: "child.gender", message: "Choose a gender" });
      if (!req.guardian.firstName?.trim() || !req.guardian.lastName?.trim())
        e.push({ field: "guardian", message: "Guardian's name is required" });
      if (!EMAIL.test(req.guardian.email?.trim() ?? ""))
        e.push({ field: "guardian.email", message: "A valid email is required" });
      if (e.length)
        throw withCode(
          APIError.invalidArgument(e[0]!.message).withDetails({ fields: e }),
          "people_invalid_argument",
        );
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "inviteTrialCandidate",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const { c, t, view } = await withTenant(orm, a, async (em) => {
            const { s, t: team } = await slotOr404(em, reach, req.slotId, true);
            if (!runs(a, team))
              throw coded.permissionDenied(
                "people_your_role_cannot_invite_trialists",
                "your role can't invite trialists",
              );
            const now = new Date();
            if (s.startsAt.getTime() <= now.getTime())
              throw coded.failedPrecondition(
                "people_that_session_has_already_started",
                "that session has already started",
              );
            const taken = await em.find(
              TrialCandidateRow,
              { slotId: s.id as never, status: { $ne: "cancelled" } },
              { filters: { scope: false } },
            );
            if (taken.length >= s.capacity)
              throw coded.failedPrecondition(
                "people_that_session_is_full_pick_another",
                "that session is full — pick another",
              );
            const k = (x: string) => x.trim().toLowerCase();
            if (
              taken.some(
                (x) =>
                  k(x.child.firstName) === k(req.child.firstName) &&
                  k(x.child.lastName) === k(req.child.lastName) &&
                  x.child.dateOfBirth === req.child.dateOfBirth,
              )
            )
              throw coded.failedPrecondition(
                "people_already_invited_to_this_session",
                "already invited to this session",
              );
            const candidate = em.create(TrialCandidateRow, {
              id: newPublicId("trialCandidate"),
              tenantId: a.tenantID as never,
              scopeId: s.scopeId,
              scopePath: s.scopePath,
              slotId: s.id,
              teamId: team.id,
              child: {
                firstName: req.child.firstName.trim(),
                lastName: req.child.lastName.trim(),
                dateOfBirth: req.child.dateOfBirth,
                gender: req.child.gender,
              },
              guardian: {
                firstName: req.guardian.firstName.trim(),
                lastName: req.guardian.lastName.trim(),
                email: req.guardian.email.trim(),
                phone: req.guardian.phone?.trim() || null,
              },
              source: req.source?.trim() || null,
              status: "invited",
              decision: null,
              note: null,
              registrationId: null,
              invitedAt: now,
              updatedAt: now,
              videoConsent: null,
            });
            await em.flush();
            return { c: candidate, t: team, view: candidateView(a, candidate, s, team, now) };
          });
          await recordAudit(a, a.tenantID, {
            action: "trial_booking.saved",
            scopePath: t.scopePath,
            target: { ...auditTarget(c, t), parent: { type: "trial_booking", id: c.slotId } },
            changes: [
              { field: "status", after: "invited", class: "public" },
              { field: "child", after: c.child, class: "pii" },
              { field: "guardian", after: c.guardian, class: "pii" },
            ],
            reason: `Invited to ${t.name} trial`,
            idempotencyKey: req.idempotencyKey,
          });
          return view;
        },
      );
    }),
);

interface RecordTrialAttendanceRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  candidateId: string;
  attended: boolean;
}

/** `recordTrialAttendance` — attended / no-show once the session started (coach or desk). */
export const recordTrialAttendance = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/people/trials/candidates/:candidateId/attendance",
  },
  async (req: RecordTrialAttendanceRequest): Promise<TrialCandidateViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("trials", a.tenantID);
      const reach = trialReach(a);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "recordTrialAttendance",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const { c, t, before, view } = await withTenant(orm, a, async (em) => {
            const { c: candidate, s, t: team } = await candidateOr404(em, reach, req.candidateId);
            const now = new Date();
            if (!candidateView(a, candidate, s, team, now).can.attend) {
              if (!judges(a, team))
                throw coded.permissionDenied(
                  "people_only_team_s_coach",
                  "only the team's coach or the front desk can record this trial",
                );
              if (s.startsAt.getTime() > now.getTime())
                throw coded.failedPrecondition(
                  "people_attendance_can_be_recorded_once",
                  "attendance can be recorded once the session starts",
                );
              throw coded.failedPrecondition(
                "people_this_candidate_cannot_be_marked",
                "this candidate can't be marked any more",
              );
            }
            const prior = { status: candidate.status, decision: candidate.decision ?? null };
            candidate.status = req.attended ? "attended" : "no_show";
            if (!req.attended) candidate.decision = null;
            candidate.updatedAt = now;
            await em.flush();
            return {
              c: candidate,
              t: team,
              before: prior,
              view: candidateView(a, candidate, s, team, now),
            };
          });
          await recordAudit(a, a.tenantID, {
            action: "trial_booking.saved",
            scopePath: t.scopePath,
            target: auditTarget(c, t),
            changes: [
              { field: "status", before: before.status, after: c.status, class: "public" },
              {
                field: "decision",
                before: before.decision,
                after: c.decision ?? null,
                class: "public",
              },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return view;
        },
      );
    }),
);

interface DecideTrialCandidateRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  candidateId: string;
  /** offer | waitlist | decline */
  decision: string;
  note?: string | null;
}

/** `decideTrialCandidate` — offer / waitlist / decline after attendance (coach or desk). */
export const decideTrialCandidate = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/people/trials/candidates/:candidateId/decision",
  },
  async (req: DecideTrialCandidateRequest): Promise<TrialCandidateViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("trials", a.tenantID);
      const reach = trialReach(a);
      if (!(DECISIONS as readonly string[]).includes(req.decision))
        invalid("Choose offer, waitlist or decline", "decision");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "decideTrialCandidate",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const { c, t, before, view } = await withTenant(orm, a, async (em) => {
            const { c: candidate, s, t: team } = await candidateOr404(em, reach, req.candidateId);
            const now = new Date();
            if (!candidateView(a, candidate, s, team, now).can.decide) {
              if (!judges(a, team))
                throw coded.permissionDenied(
                  "people_your_role_cannot_decide_this",
                  "your role can't decide this trial",
                );
              throw coded.failedPrecondition(
                "people_failed_precondition",
                candidate.registrationId
                  ? "this candidate has already been converted"
                  : "record attendance first — outcomes follow a trial",
              );
            }
            if (req.decision === "decline" && !req.note?.trim())
              invalid("Give the family a reason", "note", "Required when declining");
            const prior = { decision: candidate.decision ?? null, note: candidate.note ?? null };
            candidate.decision = req.decision;
            candidate.note = req.note?.trim() || candidate.note || null;
            candidate.updatedAt = now;
            await em.flush();
            return {
              c: candidate,
              t: team,
              before: prior,
              view: candidateView(a, candidate, s, team, now),
            };
          });
          await recordAudit(a, a.tenantID, {
            action: "trial_booking.saved",
            scopePath: t.scopePath,
            target: auditTarget(c, t),
            changes: [
              { field: "decision", before: before.decision, after: c.decision, class: "public" },
              { field: "note", before: before.note, after: c.note ?? null, class: "internal" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return view;
        },
      );
    }),
);

interface ConvertTrialCandidateRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  candidateId: string;
}

/**
 * `convertTrialCandidate` — an offered candidate → a registration request (front desk channel,
 * preferred team = the trial's team). Once: a second call returns the same registration.
 */
export const convertTrialCandidate = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/people/trials/candidates/:candidateId/convert",
  },
  async (req: ConvertTrialCandidateRequest): Promise<TrialCandidateViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("trials", a.tenantID);
      const reach = trialReach(a);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "convertTrialCandidate",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          // The registration's scope is the team's node (read before the write transaction).
          const pre = await withTenant(orm, a, async (em) => {
            const { c, t } = await candidateOr404(em, reach, req.candidateId);
            if (!runs(a, t))
              throw coded.permissionDenied(
                "people_your_role_cannot_convert_trialists",
                "your role can't convert trialists",
              );
            return { teamId: t.id as string, done: Boolean(c.registrationId) };
          });
          const scope = pre.done ? null : await scopeForRequest(a.tenantID, pre.teamId, a);
          const out = await withTenant(orm, a, async (em) => {
            await em.execute(
              "SELECT 1 FROM trial_candidates WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid AND id = ? FOR UPDATE",
              [fromPublicId("trialCandidate", req.candidateId)],
            );
            const { c, s, t } = await candidateOr404(em, reach, req.candidateId);
            const now = new Date();
            if (c.registrationId) return { view: candidateView(a, c, s, t, now), audit: null };
            if (c.decision !== "offer")
              throw coded.failedPrecondition(
                "people_only_offered_candidate_can_be",
                "only an offered candidate can be converted",
              );
            const r = await submit(
              em,
              a.tenantID,
              {
                idempotencyKey: req.idempotencyKey,
                child: { ...c.child },
                athleteId: null,
                guardian: { ...c.guardian },
                sportKey: t.sportKey,
                preferredTeamId: t.id,
                marketingConsent: false,
                acceptTerms: true,
                message: `Offered a place after the ${t.name} trial${c.note ? ` — ${c.note}` : ""}.`,
              },
              "front_desk",
              null,
              scope ?? { scopeId: t.scopeId, path: t.scopePath },
            );
            c.registrationId = r.id as never;
            c.updatedAt = now;
            await em.flush();
            return { view: candidateView(a, c, s, t, now), audit: { c, t, r } };
          });
          if (out.audit) {
            const { c, t, r } = out.audit;
            await recordAudit(a, a.tenantID, {
              ...submittedAudit(r),
              idempotencyKey: req.idempotencyKey,
            });
            await recordAudit(a, a.tenantID, {
              action: "trial_booking.saved",
              scopePath: t.scopePath,
              target: auditTarget(c, t),
              changes: [{ field: "registrationId", after: r.id, class: "public" }],
              reason: "Converted to a registration request",
              idempotencyKey: req.idempotencyKey,
            });
          }
          return out.view;
        },
      );
    }),
);
