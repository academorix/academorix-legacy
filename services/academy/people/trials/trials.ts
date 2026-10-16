import { ageOn, isWithin } from "@academorix/domain";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, APIError, type Header } from "encore.dev/api";

import { can, tenantCaller } from "../../../lib/authz";
import { coachesAt, staffReadScope, type StaffReadScope } from "../../../lib/coach-scope";
import { guard } from "../../../lib/errors";
import { idempotent } from "../../../lib/idempotency";
import type { Caller } from "../access";
import { recordAudit } from "../audit-publish";
import { idempotencyStore } from "../cache";
import { actorOf } from "../core";
import { publishLeadChanged } from "../crm/lead-events";
import { scopeForRequest, submit, submittedAudit } from "../crm/registrations";
import { logActivity } from "../crm/shared";
import {
  bookLead,
  openLeadByEmail,
  recordLeadAttendance,
  recordLeadDecision,
} from "../crm/trial-link";
import {
  LeadRow,
  TeamRefRow,
  TrialBookingRow,
  TrialSessionRow,
  type LeadEntity,
  type TeamRef,
  type TrialBookingEntity,
  type TrialSessionEntity,
} from "../entities";
import { getOrm } from "../orm";
import type { TrialBoardWire, TrialCandidateViewWire, TrialSlotViewWire } from "../wire";

/*
 * Teams › Trials (`TrialsApi`): trial sessions per team and the children booked onto them —
 * invite → attended / no-show → offer / waitlist / decline → convert.
 *
 * ONE model with Enrollment › Leads (backlog 2.32): a board "session" is a `trial_sessions` row
 * (the ones scheduling syncs from trial events AND the ones scheduled here, `origin = board`) and
 * a board "candidate" is a `trial_bookings` row. Every invitation is linked to a lead — the open
 * lead holding the guardian's email, or a new one — so the booking, its attendance and the
 * lead's stage show the same on both screens, whichever one made the booking.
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
function trialReach(a: Caller): StaffReadScope {
  const reach = staffReadScope(a, "leads.manage");
  if (!reach.staff.length && !reach.coach.length)
    throw APIError.permissionDenied("missing permission leads.manage");
  return reach;
}

const inReach = (reach: StaffReadScope, t: Pick<TeamRef, "scopePath">) =>
  reach.paths.some((p) => isWithin(t.scopePath, p));
const runs = (a: Caller, t: Pick<TeamRef, "scopePath">) => can(a, "leads.manage", t.scopePath);
const judges = (a: Caller, t: Pick<TeamRef, "scopePath">) =>
  runs(a, t) || coachesAt(a, t.scopePath);
const activeTeam = (t: TeamRef) => t.status !== "archived" && t.seasonStatus === "active";

function invalid(message: string, field: string, fieldMessage = message): never {
  throw APIError.invalidArgument(message).withDetails({
    fields: [{ field, message: fieldMessage }],
  });
}

async function teamOr404(em: EntityManager, reach: StaffReadScope, id: string): Promise<TeamRef> {
  fromPublicId("team", id);
  const t = await em.findOne(TeamRefRow, { id: id as never }, { filters: { scope: false } });
  if (!t || !inReach(reach, t)) throw APIError.notFound("team not found");
  return t;
}

const TENANT = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";

/** A trial session of a team the caller reaches (`lock` = row lock for capacity decisions). */
async function sessionOr404(
  em: EntityManager,
  reach: StaffReadScope,
  id: string,
  lock = false,
): Promise<{ s: TrialSessionEntity; t: TeamRef }> {
  const uuid = fromPublicId("event", id);
  if (lock)
    await em.execute(
      `SELECT 1 FROM trial_sessions WHERE tenant_id = ${TENANT} AND id = ? FOR UPDATE`,
      [uuid],
    );
  const s = await em.findOne(TrialSessionRow, { id: id as never }, { filters: { scope: false } });
  const t = s?.teamId
    ? await em.findOne(TeamRefRow, { id: s.teamId as never }, { filters: { scope: false } })
    : null;
  if (!s || !t || !inReach(reach, t)) throw APIError.notFound("trial not found");
  return { s, t };
}

async function leadOf(em: EntityManager, b: Pick<TrialBookingEntity, "leadId">) {
  return b.leadId
    ? await em.findOne(LeadRow, { id: b.leadId as never }, { filters: { scope: false } })
    : null;
}

async function bookingOr404(em: EntityManager, reach: StaffReadScope, id: string) {
  fromPublicId("trialBooking", id);
  const b = await em.findOne(TrialBookingRow, { id: id as never });
  if (!b) throw APIError.notFound("candidate not found");
  const { s, t } = await sessionOr404(em, reach, b.eventId).catch(() => {
    throw APIError.notFound("candidate not found");
  });
  return { b, s, t, lead: await leadOf(em, b) };
}

// --- views -------------------------------------------------------------------------------------

const live = (b: Pick<TrialBookingEntity, "status">) => b.status !== "cancelled";
/** The board's word for a booking's status: `booked` is "invited" there. */
const candidateStatus = (b: Pick<TrialBookingEntity, "status">) =>
  b.status === "booked" ? "invited" : b.status;

function slotView(
  s: TrialSessionEntity,
  t: TeamRef,
  mine: readonly TrialBookingEntity[],
  now: Date,
): TrialSlotViewWire {
  const here = mine.filter((b) => b.eventId === s.id && live(b));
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
    invited: here.length,
    attended: here.filter((b) => b.status === "attended").length,
    past: s.startsAt.getTime() <= now.getTime(),
    cancelled: s.status === "cancelled",
    origin: s.origin === "board" ? "board" : "scheduling",
  };
}

/** The child as the board shows it: typed on the board, else from the lead, else the name only. */
function childOf(b: TrialBookingEntity, lead: LeadEntity | null) {
  if (b.child) return { ...b.child, dateOfBirth: b.child.dateOfBirth as string | null };
  if (lead)
    return {
      firstName: lead.child?.firstName ?? lead.contact.firstName,
      lastName: lead.contact.lastName,
      dateOfBirth: lead.child?.dateOfBirth ?? null,
      gender: null as string | null,
    };
  const [first = "", ...rest] = b.childName.split(" ");
  return { firstName: first, lastName: rest.join(" "), dateOfBirth: null, gender: null };
}

function guardianOf(b: TrialBookingEntity, lead: LeadEntity | null) {
  if (b.guardian)
    return {
      name: `${b.guardian.firstName} ${b.guardian.lastName}`,
      email: b.guardian.email as string | null,
      phone: b.guardian.phone,
    };
  if (lead)
    return {
      name: `${lead.contact.firstName} ${lead.contact.lastName}`,
      email: lead.contact.email,
      phone: lead.contact.phone,
    };
  return null;
}

function candidateView(
  a: Caller,
  b: TrialBookingEntity,
  s: TrialSessionEntity,
  t: TeamRef,
  lead: LeadEntity | null,
  now: Date,
): TrialCandidateViewWire {
  const run = runs(a, t);
  const judge = judges(a, t);
  const started = s.startsAt.getTime() <= now.getTime();
  const child = childOf(b, lead);
  const converted = Boolean(b.registrationId);
  return {
    id: b.id,
    slotId: s.id,
    teamId: t.id,
    teamName: t.name,
    startsAt: s.startsAt.toISOString(),
    child: { ...child, age: child.dateOfBirth ? ageOn(child.dateOfBirth, now) : null },
    guardian: run ? guardianOf(b, lead) : null,
    source: b.source ?? lead?.sourceDetail ?? null,
    status: candidateStatus(b),
    decision: b.decision ?? null,
    note: b.note ?? null,
    registrationId: (b.registrationId as string | null) ?? null,
    // The lead belongs to the workspace: a coach isn't sent to a page he can't open.
    leadId: run ? ((b.leadId as string | null) ?? null) : null,
    invitedAt: b.bookedAt.toISOString(),
    can: {
      attend: judge && started && live(b) && !converted && s.status !== "cancelled",
      decide: judge && b.status === "attended" && !converted,
      // Only a booking carrying the child's and guardian's details can become a registration.
      convert: run && b.decision === "offer" && !converted && Boolean(b.child && b.guardian),
    },
  };
}

const auditTarget = (b: TrialBookingEntity, t: TeamRef) => ({
  type: "trial_booking",
  id: b.id,
  label: `${b.childName} · ${t.name}`,
});

// --- reads -------------------------------------------------------------------------------------

/** `trialBoard` — sessions from 30 days ago on with their bookings (a coach: his teams). */
export const trialBoard = api(
  { expose: true, auth: true, method: "GET", path: "/people/trials" },
  async (): Promise<TrialBoardWire> =>
    guard(async () => {
      const a = tenantCaller();
      const reach = trialReach(a);
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const now = new Date();
        const teams = (await em.find(TeamRefRow, {}, { filters: { scope: false } })).filter((t) =>
          inReach(reach, t),
        );
        const byId = new Map(teams.map((t) => [t.id as string, t]));
        const sessions = byId.size
          ? await em.find(
              TrialSessionRow,
              {
                teamId: { $in: [...byId.keys()] as never[] },
                startsAt: { $gte: new Date(now.getTime() - 30 * DAY) },
              },
              { filters: { scope: false }, orderBy: { startsAt: "asc" } },
            )
          : [];
        const sessionById = new Map(sessions.map((s) => [s.id as string, s]));
        const bookings = sessions.length
          ? await em.find(
              TrialBookingRow,
              {
                eventId: { $in: [...sessionById.keys()] as never[] },
                status: { $ne: "cancelled" },
              },
              { orderBy: { bookedAt: "asc" } },
            )
          : [];
        const leadIds = [
          ...new Set(bookings.flatMap((b) => (b.leadId ? [b.leadId as string] : []))),
        ];
        const leads = new Map(
          (leadIds.length
            ? await em.find(
                LeadRow,
                { id: { $in: leadIds as never[] } },
                { filters: { scope: false } },
              )
            : []
          ).map((l) => [l.id as string, l]),
        );
        const runsAny = teams.some((t) => runs(a, t));
        return {
          slots: sessions.map((s) => slotView(s, byId.get(s.teamId as string)!, bookings, now)),
          candidates: bookings.map((b) => {
            const s = sessionById.get(b.eventId)!;
            return candidateView(
              a,
              b,
              s,
              byId.get(s.teamId as string)!,
              b.leadId ? (leads.get(b.leadId as string) ?? null) : null,
              now,
            );
          }),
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

/**
 * `createTrialSlot` — a future trial session for a team (`leads.manage` at the team). The row
 * is the same `trial_sessions` row Leads books onto, so the session shows on both screens.
 */
export const createTrialSlot = api(
  { expose: true, auth: true, method: "POST", path: "/people/trials/slots" },
  async (req: CreateTrialSlotRequest): Promise<TrialSlotViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      const reach = trialReach(a);
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "createTrialSlot", key: req.idempotencyKey },
        async () => {
          const orm = await getOrm();
          const { s, t, view } = await withTenant(orm, a, async (em) => {
            const t = await teamOr404(em, reach, req.teamId);
            if (!runs(a, t)) throw APIError.permissionDenied("your role can't schedule trials");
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
            const s = em.create(TrialSessionRow, {
              id: newPublicId("event"),
              tenantId: a.tenantID as never,
              scopeId: t.scopeId,
              scopePath: t.scopePath,
              teamId: t.id,
              title: `${t.name} trial`,
              sportKey: t.sportKey,
              branchName: t.branchName,
              venue: req.venue?.trim() || t.branchName || "Main venue",
              startsAt: new Date(start),
              endsAt: new Date(start + req.durationMinutes * 60_000),
              capacity: req.capacity,
              status: "scheduled",
              origin: "board",
              createdByUserId: a.userID as never,
              updatedAt: now,
            });
            await em.flush();
            return { s, t, view: slotView(s, t, [], now) };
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

/**
 * `inviteTrialCandidate` — a child onto a future session with room (`leads.manage`). The booking
 * is linked to the open lead holding the guardian's email, or to a new lead (walk-in), which
 * moves to Trial booked — exactly as booking from Enrollment › Leads does.
 */
export const inviteTrialCandidate = api(
  { expose: true, auth: true, method: "POST", path: "/people/trials/candidates" },
  async (req: InviteTrialCandidateRequest): Promise<TrialCandidateViewWire> =>
    guard(async () => {
      const a = tenantCaller();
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
      if (e.length) throw APIError.invalidArgument(e[0]!.message).withDetails({ fields: e });
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "inviteTrialCandidate", key: req.idempotencyKey },
        async () => {
          const orm = await getOrm();
          const { b, t, lead, leadCreated, view } = await withTenant(orm, a, async (em) => {
            const { s, t } = await sessionOr404(em, reach, req.slotId, true);
            if (!runs(a, t)) throw APIError.permissionDenied("your role can't invite trialists");
            const now = new Date();
            if (s.status === "cancelled")
              throw APIError.failedPrecondition("that session was cancelled — pick another");
            if (s.startsAt.getTime() <= now.getTime())
              throw APIError.failedPrecondition("that session has already started");
            const taken = await em.find(TrialBookingRow, {
              eventId: s.id as never,
              status: { $ne: "cancelled" },
            });
            if (taken.length >= s.capacity)
              throw APIError.failedPrecondition("that session is full — pick another");
            const k = (x: string) => x.trim().toLowerCase();
            const name = `${req.child.firstName.trim()} ${req.child.lastName.trim()}`;
            if (
              taken.some(
                (x) =>
                  k(x.childName) === k(name) &&
                  (!x.child || x.child.dateOfBirth === req.child.dateOfBirth),
              )
            )
              throw APIError.failedPrecondition("already invited to this session");
            const email = req.guardian.email.trim().toLowerCase();
            const by = actorOf(a);
            let lead = await openLeadByEmail(em, email);
            let leadCreated = false;
            if (!lead) {
              const atBranch = can(a, "leads.manage", t.branchPath);
              lead = em.create(LeadRow, {
                id: newPublicId("lead"),
                tenantId: a.tenantID as never,
                scopeId: (atBranch ? t.branchScopeId : t.scopeId) as never,
                scopePath: atBranch ? t.branchPath : t.scopePath,
                stage: "new",
                source: "walk_in",
                sourceDetail: req.source?.trim() || "Teams › Trials",
                referredByUserId: null,
                referredByName: null,
                contact: {
                  firstName: req.guardian.firstName.trim(),
                  lastName: req.guardian.lastName.trim(),
                  email,
                  phone: req.guardian.phone?.trim() || null,
                },
                child: {
                  firstName: req.child.firstName.trim(),
                  dateOfBirth: req.child.dateOfBirth,
                },
                sportKey: t.sportKey,
                branchScopeId: t.branchScopeId as never,
                ownerUserId: a.userID as never,
                ownerName: a.displayName,
                // Marketing consent is only ever recorded when the family gives it; never inferred.
                consent: { marketing: false, recordedAt: null, via: null },
                followUpOn: null,
                lostReason: null,
                trialBookingId: null,
                registrationId: null,
                createdAt: now,
                updatedAt: now,
                stageChangedAt: now,
              });
              logActivity(
                em,
                a.tenantID,
                lead.id,
                "system",
                `Lead added from Teams › Trials by ${a.displayName}`,
                by,
              );
              leadCreated = true;
            }
            // Siblings invited by the same guardian keep their own bookings; inviting the SAME
            // child again is a rebooking, which cancels that child's earlier open booking.
            const earlier = (
              await em.find(TrialBookingRow, { leadId: lead.id as never, status: "booked" })
            ).filter((x) => k(x.childName) === k(name));
            for (const x of earlier.slice(1)) x.status = "cancelled";
            const previous = earlier[0] ?? null;
            const b = em.create(TrialBookingRow, {
              id: newPublicId("trialBooking"),
              tenantId: a.tenantID as never,
              eventId: s.id as never,
              leadId: lead.id as never,
              registrationId: null,
              childName: name,
              status: "booked",
              outcome: null,
              note: null,
              bookedAt: now,
              bookedByUserId: a.userID as never,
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
              decision: null,
              updatedAt: now,
            });
            bookLead(em, a.tenantID, lead, b, s.title, by, previous);
            await em.flush();
            return { b, t, lead, leadCreated, view: candidateView(a, b, s, t, lead, now) };
          });
          await publishLeadChanged(a.tenantID, lead.id);
          if (leadCreated)
            await recordAudit(a, a.tenantID, {
              action: "lead.created",
              scopePath: lead.scopePath,
              target: {
                type: "lead",
                id: lead.id,
                label: `${lead.contact.firstName} ${lead.contact.lastName}`,
              },
              changes: [
                { field: "contact", after: lead.contact, class: "pii" },
                { field: "source", after: lead.source, class: "public" },
              ],
              reason: "Added from a trial invitation",
              idempotencyKey: req.idempotencyKey,
            });
          await recordAudit(a, a.tenantID, {
            action: "trial_booking.saved",
            scopePath: t.scopePath,
            target: { ...auditTarget(b, t), parent: { type: "lead", id: lead.id } },
            changes: [
              { field: "status", after: "invited", class: "public" },
              { field: "child", after: b.child, class: "pii" },
              { field: "guardian", after: b.guardian, class: "pii" },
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
    auth: true,
    method: "PUT",
    path: "/people/trials/candidates/:candidateId/attendance",
  },
  async (req: RecordTrialAttendanceRequest): Promise<TrialCandidateViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      const reach = trialReach(a);
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "recordTrialAttendance", key: req.idempotencyKey },
        async () => {
          const orm = await getOrm();
          const { b, t, before, lead, view } = await withTenant(orm, a, async (em) => {
            const { b, s, t, lead } = await bookingOr404(em, reach, req.candidateId);
            const now = new Date();
            if (!candidateView(a, b, s, t, lead, now).can.attend) {
              if (!judges(a, t))
                throw APIError.permissionDenied(
                  "only the team's coach or the front desk can record this trial",
                );
              if (s.startsAt.getTime() > now.getTime())
                throw APIError.failedPrecondition(
                  "attendance can be recorded once the session starts",
                );
              throw APIError.failedPrecondition("this candidate can't be marked any more");
            }
            const before = { status: candidateStatus(b), decision: b.decision ?? null };
            b.status = req.attended ? "attended" : "no_show";
            if (!req.attended) b.decision = null;
            b.updatedAt = now;
            if (lead) recordLeadAttendance(em, a.tenantID, lead, req.attended, null, actorOf(a));
            await em.flush();
            return { b, t, before, lead, view: candidateView(a, b, s, t, lead, now) };
          });
          if (lead) await publishLeadChanged(a.tenantID, lead.id);
          await recordAudit(a, a.tenantID, {
            action: "trial_booking.saved",
            scopePath: t.scopePath,
            target: auditTarget(b, t),
            changes: [
              {
                field: "status",
                before: before.status,
                after: candidateStatus(b),
                class: "public",
              },
              {
                field: "decision",
                before: before.decision,
                after: b.decision ?? null,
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
    auth: true,
    method: "PUT",
    path: "/people/trials/candidates/:candidateId/decision",
  },
  async (req: DecideTrialCandidateRequest): Promise<TrialCandidateViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      const reach = trialReach(a);
      if (!(DECISIONS as readonly string[]).includes(req.decision))
        invalid("Choose offer, waitlist or decline", "decision");
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "decideTrialCandidate", key: req.idempotencyKey },
        async () => {
          const orm = await getOrm();
          const { b, t, before, lead, view } = await withTenant(orm, a, async (em) => {
            const { b, s, t, lead } = await bookingOr404(em, reach, req.candidateId);
            const now = new Date();
            if (!candidateView(a, b, s, t, lead, now).can.decide) {
              if (!judges(a, t))
                throw APIError.permissionDenied("your role can't decide this trial");
              throw APIError.failedPrecondition(
                b.registrationId
                  ? "this candidate has already been converted"
                  : "record attendance first — outcomes follow a trial",
              );
            }
            if (req.decision === "decline" && !req.note?.trim())
              invalid("Give the family a reason", "note", "Required when declining");
            const before = { decision: b.decision ?? null, note: b.note ?? null };
            b.decision = req.decision;
            b.note = req.note?.trim() || b.note || null;
            b.updatedAt = now;
            if (lead)
              recordLeadDecision(
                em,
                a.tenantID,
                lead,
                req.decision as (typeof DECISIONS)[number],
                req.note?.trim() || null,
                actorOf(a),
              );
            await em.flush();
            return { b, t, before, lead, view: candidateView(a, b, s, t, lead, now) };
          });
          if (lead) await publishLeadChanged(a.tenantID, lead.id);
          await recordAudit(a, a.tenantID, {
            action: "trial_booking.saved",
            scopePath: t.scopePath,
            target: auditTarget(b, t),
            changes: [
              { field: "decision", before: before.decision, after: b.decision, class: "public" },
              { field: "note", before: before.note, after: b.note ?? null, class: "internal" },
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
 * preferred team = the trial's team). Once: a second call returns the same registration. The
 * registration links itself to the booking's lead by the guardian's email, so the lead follows
 * the registration to Won when it is accepted.
 */
export const convertTrialCandidate = api(
  {
    expose: true,
    auth: true,
    method: "PUT",
    path: "/people/trials/candidates/:candidateId/convert",
  },
  async (req: ConvertTrialCandidateRequest): Promise<TrialCandidateViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      const reach = trialReach(a);
      return idempotent(
        idempotencyStore,
        { tenant: a.tenantID, op: "convertTrialCandidate", key: req.idempotencyKey },
        async () => {
          const orm = await getOrm();
          // The registration's scope is the team's node (read before the write transaction).
          const pre = await withTenant(orm, a, async (em) => {
            const { b, t } = await bookingOr404(em, reach, req.candidateId);
            if (!runs(a, t)) throw APIError.permissionDenied("your role can't convert trialists");
            return { teamId: t.id as string, done: Boolean(b.registrationId) };
          });
          const scope = pre.done ? null : await scopeForRequest(a.tenantID, pre.teamId, a);
          const out = await withTenant(orm, a, async (em) => {
            await em.execute(
              `SELECT 1 FROM trial_bookings WHERE tenant_id = ${TENANT} AND id = ? FOR UPDATE`,
              [fromPublicId("trialBooking", req.candidateId)],
            );
            const { b, s, t, lead } = await bookingOr404(em, reach, req.candidateId);
            const now = new Date();
            if (b.registrationId)
              return { view: candidateView(a, b, s, t, lead, now), audit: null };
            if (b.decision !== "offer")
              throw APIError.failedPrecondition("only an offered candidate can be converted");
            if (!b.child || !b.guardian)
              throw APIError.failedPrecondition(
                "this trial was booked from a lead without the child's details — invite the child from Teams › Trials, or use the registration link",
              );
            const r = await submit(
              em,
              a.tenantID,
              {
                idempotencyKey: req.idempotencyKey,
                child: { ...b.child },
                athleteId: null,
                guardian: { ...b.guardian },
                sportKey: t.sportKey,
                preferredTeamId: t.id,
                marketingConsent: false,
                acceptTerms: true,
                message: `Offered a place after the ${t.name} trial${b.note ? ` — ${b.note}` : ""}.`,
              },
              "front_desk",
              null,
              scope ?? { scopeId: t.scopeId, path: t.scopePath },
            );
            b.registrationId = r.id as never;
            b.updatedAt = now;
            await em.flush();
            return { view: candidateView(a, b, s, t, lead, now), audit: { b, t, r } };
          });
          if (out.audit) {
            const { b, t, r } = out.audit;
            await recordAudit(a, a.tenantID, {
              ...submittedAudit(r),
              idempotencyKey: req.idempotencyKey,
            });
            await recordAudit(a, a.tenantID, {
              action: "trial_booking.saved",
              scopePath: t.scopePath,
              target: auditTarget(b, t),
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
