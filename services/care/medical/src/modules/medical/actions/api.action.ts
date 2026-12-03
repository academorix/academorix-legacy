import {
  type CLEARANCE_KINDS,
  defaultExpiry,
  eligibilityClearance,
  INJURY_ENTRY_KINDS,
  injuryStatus,
  injuryTimeline,
  hasEmergencyAlert,
  isMedicalReadReason,
  medicalProfileAccess,
  profileForScope,
  validateClearance,
  validateEmergencyPlan,
  validateImmunisations,
  validateInjury,
  validateInjuryEntry,
  validateMedicalCard,
  type Clearance,
  type DutySession,
  type Injury,
  type InjuryEntry,
  type InjuryEntryKind,
  type MedicalProfile,
  type MedicalProfileDecision,
  basisWithReadReason,
  medicalReadReasonNeeded,
  type MedicalReadReason,
} from "@academorix/domain";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header, type Query } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { expireInSeconds } from "encore.dev/storage/cache";
import { files, notifications, safety, scheduling } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { academyRootOf, can, holdsAsStaff, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { NEUTRAL_AUDIT_LABEL } from "../functions/audit-label.function";
import { sendIntents } from "#lib/notify-intents";
import { allowedOn } from "#lib/relations";
import { latestDayAnywhere } from "#lib/latest-day";
import { recordAudit } from "../functions/audit-publish.function";
import { idempotencyStore, readOpenings } from "../../../infra/cache";
import {
  OPENING_GAP_SECONDS,
  openingKey,
  recordMedicalRead,
  type OpeningMarks,
} from "../functions/family-line.function";
import {
  CardRow,
  ClearanceRow,
  ClinicalRow,
  InjuryEntryRow,
  InjuryRow,
  ProfileRow,
  type Card,
  type ClearanceEntity,
  type Injury as InjuryEntity,
  type InjuryEntryEntity,
} from "../../../database/entities/entities";
import { markCardPrompt } from "./card-prompt.action";
import { clearanceStandings } from "../functions/clearance-standing.function";
import { medicalAccessed, medicalStatusChanged } from "../../../infra/topics";
import { legalGate } from "../services/legal-gate.service";
import { getOrm } from "../../../database/orm";
import { readReason, readReasonOutcome } from "../functions/read-reason.function";
import { medicalReadReasonGate } from "../services/read-reason-flag.service";
import {
  statusNotices,
  statusRecipients,
  statusWordChange,
  type StatusSnapshot,
} from "../functions/status-notices.function";
import type {
  CardFieldsWire,
  ClearanceViewWire,
  EmergencyPlanWire,
  ImmunisationWire,
  InjuryEntryWire,
  InjuryWire,
  MedicalCardViewWire,
  MedicalProfileViewWire,
  MedicalRosterWire,
  MedicalWriteAckWire,
  StatusWire,
  TeamMedicalStatusWire,
} from "../functions/wire.function";
import { gate } from "../functions/gate.function";
import { cardPartFor } from "../functions/card-answer.function";
import { listStatus, rosterRow, teamStatusRow } from "../functions/roster.function";
import { listReadAudit } from "../functions/list-read-audit.function";
import {
  diagnosisPartsFor,
  entriesWithMedia,
  publishedStatus,
  seesDiagnosis,
} from "../functions/status-view.function";
import { callerName } from "./caller-name";

/*
 * Medical & clearances. Access (`medicalProfileAccess`, reusing safety's on-duty window):
 *   - guardians (and an adult athlete) read the full profile, never clinical notes;
 *   - medical staff (restricted `medical.profile.read`) read everything; clinical notes sit
 *     behind a RESTRICTIVE RLS policy that only `withClinical` opens, after that check;
 *   - a coach ASSIGNED to a scheduled session with the athlete on its roster (its
 *     `coachStaffIds`, ACA-2202) reads the card + emergency plan only from 30 minutes before to
 *     30 minutes after that session. Assignment decides, never team membership: a coach of the
 *     team who is not on the session is refused, and a cover coach from another team who is on
 *     it (put there by `scheduling.assignSessionCoach`: events.manage, the vetting gate, audited)
 *     is on duty. The caller must be staff who may hold `medical.card.read` at all
 *     (`holdsAsStaff`: a coach's own-teams grant, never a family hold);
 *   - `medical.status.read` holders see the status words; owner / admin never hold a restricted
 *     key, so they never see a profile.
 * Every read is audited (`record.viewed`); non-guardian content reads reach the family's access
 * log through `medical-accessed`. Athlete names, guardians and teams come from safety's care
 * read model (`safety.careContext`); sessions from scheduling.
 *
 * Saves replace a whole document, so each one names the version its form loaded
 * (`expectedVersion`; the card inside a profile save: `expectedCardVersion`). A stale one is
 * `aborted` and nothing is written: a second editor never silently drops an allergy or a
 * medication. The version is a counter, not medical data; the conflict is told to the caller
 * only (no presence, no notice, nothing new in the audit chain or the logs).
 */

type Em = EntityManager;
type Caller = AuthData & { tenantID: string };
type CareAthlete = Awaited<ReturnType<typeof safety.careContext>>["athletes"][number];

// The academy's today must never read as "in the future" (X11(a)): date checks use the latest
// day anywhere; status reckoning (expiry, immunisations) keeps the UTC day.
const today = () => new Date().toISOString().slice(0, 10);
const iso = (d: Date | null | undefined) => (d ? new Date(d).toISOString() : null);

async function athleteOr404(athleteId: string): Promise<CareAthlete> {
  fromPublicId("athlete", athleteId);
  const ctx = await safety.careContext({ athleteIds: [athleteId] });
  const x = ctx.athletes[0];
  if (!x) throw coded.notFound("medical_athlete_not_found", "athlete not found");
  return x;
}

const nameOf = (x: CareAthlete) => `${x.firstName} ${x.lastName}`;

const teamObj = (t: CareAthlete["teams"][number]) => ({
  type: "team",
  id: t.teamId,
  scopePath: t.teamPath,
  ownerIds: [t.teamId],
});

function canStatus(a: AuthData, x: CareAthlete): boolean {
  return (
    can(a, "medical.status.read", x.scopePath) ||
    x.teams.some((t) => allowedOn(a, "medical.status.read", teamObj(t)))
  );
}

/**
 * The medical decision, plus whether the caller is ASSIGNED to one of the athlete's sessions in
 * the read window (now - 3 h to now + 7 days), in or out of its 30-minute window. That is a
 * basis for being told "not now" rather than "not found" (the coach already knows the child).
 */
type Decision = MedicalProfileDecision & { assigned: boolean };

/** What this caller may see of this athlete's medical record, right now. */
async function decide(
  a: Caller,
  x: CareAthlete,
  q: { eventId?: string | null },
): Promise<Decision> {
  let sessions: DutySession[] = [];
  let assigned = false;
  // On duty (ACA-2202, threat model F-06; the CTO's ruling: the safeguarding rule) means all of:
  //   (a) the session is scheduled; (b) the athlete is on its roster; (c) the caller's staff id,
  //   safety's own read of who they are (never the request), is one of its coaches; (d) now is
  //   inside its window (`medicalProfileAccess`); (e) the caller is staff who may hold
  //   `medical.card.read` at all (`holdsAsStaff`: a coach's own-teams grant or an unconditional
  //   one, never a guardian's own-children). Team membership is NOT a condition: a cover coach of
  //   another team who is on the session is on duty, a coach of the team who is not is refused.
  if (
    x.teams.length &&
    !can(a, "medical.profile.read", x.scopePath) &&
    holdsAsStaff(a, "medical.card.read")
  ) {
    const myStaffId = (await safety.relations()).staffId;
    if (myStaffId !== null) {
      const from = new Date(Date.now() - 3 * 3_600_000);
      const to = new Date(Date.now() + 7 * 86_400_000);
      // The ATHLETE's teams' sessions, all of them: narrowed to avoid loading unrelated sessions
      // (the internal read pages every match; the window itself stays as it is).
      const teamIds = new Set(x.teams.map((t) => t.teamId));
      const r = await scheduling.sessionsBetween({
        from: from.toISOString(),
        to: to.toISOString(),
        teamIds: [...teamIds],
      });
      const mine = r.sessions.filter(
        (s) =>
          s.event.status === "scheduled" &&
          teamIds.has(s.team.id) &&
          s.coachStaffIds.includes(myStaffId) &&
          s.roster.some((m) => m.athleteId === x.id),
      );
      assigned = mine.length > 0;
      sessions = mine
        .filter((s) => !q.eventId || s.event.id === q.eventId)
        .map((s) => ({
          eventId: s.event.id as never,
          startsAt: s.event.startsAt,
          endsAt: s.event.endsAt,
          onDutyUserIds: [a.userID],
          athleteIds: s.roster.map((m) => m.athleteId),
        }));
    }
  }
  const decision = medicalProfileAccess({
    viewerUserId: a.userID,
    viewerRoles: [],
    isGuardian: x.guardianUserIds.includes(a.userID),
    isSelfAdult: x.athleteUserId === a.userID && x.age >= 18,
    canReadProfile: can(a, "medical.profile.read", x.scopePath),
    canReadStatus: canStatus(a, x),
    athleteId: x.id,
    now: new Date(),
    sessions,
    // D6 (ACA-2107): the on-duty coach sees the whole card only with this consent (opt-in).
    medicalSharing: x.medicalSharing === true,
  });
  return { ...decision, assigned };
}

/** Clinical notes answer only inside a transaction that opened them, after the permission check. */
async function withClinical<T>(em: Em, fn: () => Promise<T>): Promise<T> {
  await em.execute("select set_config('app.medical_clinical', 'on', true)");
  return fn();
}

// --- mapping ------------------------------------------------------------------------------------

const cardFields = (c: Card | null): CardFieldsWire => ({
  allergies: c?.allergies.map((x) => ({ ...x })) ?? [],
  conditions: c?.conditions.map((x) => ({ ...x })) ?? [],
  medications: [...(c?.medications ?? [])],
  emergencyContacts: c?.emergencyContacts.map((x) => ({ ...x })) ?? [],
  bloodType: c?.bloodType ?? null,
});

const toClearance = (c: ClearanceEntity): Clearance => ({
  id: c.id as never,
  athleteId: c.athleteId as never,
  kind: c.kind as never,
  outcome: c.outcome as never,
  restrictions: c.restrictions ?? null,
  issuedOn: c.issuedOn,
  expiresOn: c.expiresOn ?? null,
  issuedBy: c.issuedBy as never,
  reference: c.reference ?? null,
  injuryId: (c.injuryId ?? null) as never,
  recordedAt: iso(c.recordedAt)!,
});

const toInjury = (i: InjuryEntity): Injury => ({
  id: i.id as never,
  athleteId: i.athleteId as never,
  label: i.label,
  occurredOn: i.occurredOn,
  incidentId: i.incidentId ?? null,
  status: i.status as never,
  resolvedBy: (i.resolvedBy ?? null) as never,
  resolvedOn: i.resolvedOn ?? null,
  recordedBy: i.recordedBy as never,
});

const toEntry = (e: InjuryEntryEntity): InjuryEntry => ({
  id: e.id as never,
  injuryId: e.injuryId as never,
  kind: e.kind as InjuryEntryKind,
  body: e.body,
  fileId: (e.fileId ?? null) as never,
  enteredOn: e.enteredOn,
  recordedBy: e.recordedBy as never,
  recordedAt: iso(e.recordedAt)!,
});

export interface Record_ {
  card: Card | null;
  clearances: Clearance[];
  clearanceRows: ClearanceEntity[];
  injuries: Injury[];
}

export async function load(em: Em, athleteIds: readonly string[]): Promise<Map<string, Record_>> {
  const ids = [...new Set(athleteIds)];
  const out = new Map<string, Record_>(
    ids.map((id) => [id, { card: null, clearances: [], clearanceRows: [], injuries: [] }]),
  );
  if (ids.length === 0) return out;
  const where = { athleteId: { $in: ids as never[] } };
  for (const c of await em.find(CardRow, where)) out.get(c.athleteId)!.card = c;
  for (const c of await em.find(ClearanceRow, where, {
    orderBy: { issuedOn: "desc", recordedAt: "desc" },
  })) {
    out.get(c.athleteId)!.clearances.push(toClearance(c));
    out.get(c.athleteId)!.clearanceRows.push(c);
  }
  for (const i of await em.find(InjuryRow, where, { orderBy: { occurredOn: "desc" } }))
    out.get(i.athleteId)!.injuries.push(toInjury(i));
  return out;
}

function statusOf(
  r: Record_,
  day = today(),
): { status: StatusWire; clearance: string; expiresOn: string | null } {
  const pre = r.clearances.find((c) => c.kind === "pre_participation");
  return {
    status: injuryStatus(r.injuries, r.clearances, day),
    clearance: eligibilityClearance(r.clearances, day),
    expiresOn: pre?.expiresOn ?? null,
  };
}

/** `day` lets the clearance cron (and its test) publish the status as of the run's day. */
export async function publishStatus(
  tenantId: string,
  athleteId: string,
  cause: "clearance" | "injury" | "card" | "profile",
  day = today(),
) {
  const { rec, plan } = await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => ({
    rec: (await load(em, [athleteId])).get(athleteId)!,
    plan: (await em.findOne(ProfileRow, { athleteId: athleteId as never }))?.emergencyPlan ?? null,
  }));
  const s = statusOf(rec, day);
  // ACA-3992: every subscriber (Studio's board roster, people, scheduling, safety) shows these
  // words to coaches: the status words and a coach-safe restriction, never the injury's label.
  const words = publishedStatus(s.status);
  await medicalStatusChanged.publish({
    version: 1,
    dedupeKey: newPublicId("event"),
    tenantId,
    athleteId,
    status: words.status,
    statusNote: words.note,
    clearance: s.clearance,
    clearanceExpiresOn: s.expiresOn,
    // ACA-2151 (D6): emergency information only — never a condition or medication.
    hasAlert: hasEmergencyAlert(rec.card, plan),
    cause,
    occurredAt: new Date().toISOString(),
  });
}

/** The status word and clearance of one athlete right now (NL8 compares before and after). */
async function statusSnapshot(tenantId: string, athleteId: string): Promise<StatusSnapshot> {
  const r = await withTenant(await getOrm(), { tenantID: tenantId }, (em) => load(em, [athleteId]));
  const s = statusOf(r.get(athleteId)!);
  return { status: s.status.status, clearance: s.clearance };
}

/**
 * NL8: when an injury or a clearance changed the athlete's status word, the guardians, an adult
 * athlete and the coaches of their teams hear the word only (rules: `status-notices.ts`). Best
 * effort, after the write committed; `recordId` is null on an idempotent replay (already told).
 */
async function tellAvailability(
  a: Caller,
  x: CareAthlete,
  recordId: string | null,
  before: StatusSnapshot,
): Promise<void> {
  if (!recordId) return;
  try {
    const after = await statusSnapshot(a.tenantID, x.id);
    if (!statusWordChange(before, after)) return;
    const { people } = await safety.careContext({ allStaff: true });
    const recipientUserIds = statusRecipients(
      {
        guardianUserIds: x.guardianUserIds,
        athleteUserId: x.athleteUserId,
        age: x.age,
        teamIds: x.teams.map((t) => t.teamId),
      },
      people,
      a.userID,
    );
    await sendIntents(
      (r, o) => notifications.emitIntents(r, o),
      statusNotices({
        recordId,
        athleteId: x.id,
        before,
        after,
        recipientUserIds,
        at: new Date().toISOString(),
      }),
      "medical",
    );
  } catch (e) {
    warn("medical: availability notice not sent", {
      error: e instanceof Error ? e.constructor.name : "error",
    });
  }
}

/**
 * The medical cache as the opening marker (ACA-3500 f3): each read slides the expiry by
 * `OPENING_GAP_SECONDS`; a key that was already there means the reading is still open. The value
 * is the opening's start (f4, for the `OPENING_CAP_SECONDS` cap): the swap writes `now`, and an
 * open opening gets its start back. A value that is not a time counts as no opening (a new line).
 */
const openingMarks: OpeningMarks = {
  touch: async (key, now) => {
    const slide = { expiry: expireInSeconds(OPENING_GAP_SECONDS) };
    const prev = await readOpenings.getAndSet(key, String(now), slide);
    if (prev === undefined) return null;
    const started = Number(prev);
    if (!Number.isFinite(started)) return null;
    await readOpenings.set(key, prev, slide);
    return started;
  },
  restart: async (key, now) => {
    await readOpenings.set(key, String(now), { expiry: expireInSeconds(OPENING_GAP_SECONDS) });
  },
  forget: async (key) => {
    await readOpenings.delete(key);
  },
};

/**
 * `record.viewed` on the chain for EVERY read; the family's log for non-guardian content reads,
 * once per opening (ACA-3500 f3, `recordMedicalRead`): the card screen re-reads every 60 s, and
 * the family sees one "Who viewed" line per viewer, per record, per opening, not one a minute.
 * ACA-4042: a typed note only ever arrives in a POST body; a GET read never takes one (its query
 * carries the session id and the listed `reasonKind` only), so the reads pass none.
 */
async function auditRead(
  a: Caller,
  x: CareAthlete,
  access: MedicalProfileDecision,
  target: "medical_profile" | "medical_card",
  picked: MedicalReadReason | null = null,
  note?: string,
): Promise<void> {
  const basis =
    access.basis === "on_duty"
      ? "On duty for this session"
      : access.basis === "medical_staff"
        ? "Medical staff"
        : access.reason;
  // F-11: a client's note is a capped, marked note after the server's basis, never the reason.
  // ACA-3500: a picked reason is the server's own words for its code, right after the basis.
  const why = readReason(basisWithReadReason(basis, picked), note);
  const guardian = x.guardianUserIds.includes(a.userID) || x.athleteUserId === a.userID;
  await recordMedicalRead(
    {
      audit: () =>
        recordAudit(a, a.tenantID, {
          action: "record.viewed",
          scopePath: x.scopePath,
          target: {
            type: target,
            id: x.id,
            label: x.firstName,
            athleteId: x.id,
            eventId: access.eventId,
          },
          reason: `${why} (${access.scope})`,
        }),
      familyLine: async () => {
        await medicalAccessed.publish({
          version: 1,
          dedupeKey: newPublicId("event"),
          tenantId: a.tenantID,
          athleteId: x.id,
          actorUserId: a.userID,
          actorName: await callerName(a),
          actorRole: a.grants.find((g) => g.role)?.role ?? "staff",
          reason: why,
          eventId: access.eventId,
          occurredAt: new Date().toISOString(),
        });
      },
    },
    openingMarks,
    openingKey({
      tenantId: a.tenantID,
      actorUserId: a.userID,
      athleteId: x.id,
      target,
      eventId: access.eventId,
      basis: access.basis,
      reasonKind: picked,
    }),
    !guardian && (access.scope === "full" || access.scope === "emergency"),
  );
}

/** D6: how much of the card an answer holds (the client says "held back", never "none recorded"). */
const shownScope = (d: MedicalProfileDecision): "full" | "emergency" | "none" =>
  d.scope === "full" || d.scope === "emergency"
    ? d.cardScope === "full"
      ? "full"
      : "emergency"
    : "none";

const accessWire = (d: MedicalProfileDecision) => ({
  allowed: d.allowed,
  basis: d.basis,
  // D6: what is held back is `cardScope` (the clients word it in the reader's language).
  reason: d.reason,
  eventId: d.eventId,
  window: d.window ? { ...d.window } : null,
});

// --- the medical card (safety's contract) -------------------------------------------------------

export const medicalCard = api(
  {
    expose: true,
    sensitive: true,
    tags: ["safety-read"],
    auth: true,
    method: "GET",
    path: "/medical/cards/:athleteId",
  },
  async (req: {
    athleteId: string;
    eventId?: Query<string>;
    /**
     * ACA-3500 / ACA-3960: the listed reason a medical staff reader picked, as on the profile read
     * (the card is part of the same record). Required for them with `care.medicalReadReason` on.
     */
    reasonKind?: Query<string>;
  }): Promise<MedicalCardViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("medical", a.tenantID);
      const x = await athleteOr404(req.athleteId);
      const access = await decide(a, x, { eventId: req.eventId ?? null });
      const guardian = x.guardianUserIds.includes(a.userID);
      // Nobody without any basis learns that the athlete exists here. A basis: a coach of one of
      // the athlete's teams, or a coach assigned to one of the athlete's sessions (ACA-2202).
      if (
        !guardian &&
        access.scope === "none" &&
        !access.assigned &&
        !x.teams.some((t) => allowedOn(a, "medical.card.read", teamObj(t)))
      )
        throw coded.notFound("medical_athlete_not_found", "athlete not found");
      // ACA-3500 / ACA-3960: a medical staff read of someone else's child names a listed reason
      // here as on the profile; without one (flag on, or the flag store unreadable) it is refused
      // before the card is read or anything is logged. Guardians and the on-duty coach never are.
      const picked = await pickedReadReason(a, x, access, req.reasonKind);
      const card =
        access.scope === "full" || access.scope === "emergency"
          ? await withTenant(await getOrm(), a, (em) =>
              em.findOne(CardRow, { athleteId: x.id as never }),
            )
          : null;
      await auditRead(a, x, access, "medical_card", picked);
      // D6 + ACA-3195 (`cardPartFor`): the scope decides what leaves; outside full / emergency
      // nothing of the card does (an emergency number included).
      const part = cardPartFor(access, cardFields(card));
      return {
        athleteId: x.id,
        athleteName: nameOf(x),
        access: accessWire(access),
        card: part
          ? {
              athleteId: x.id,
              ...part,
              updatedAt: iso(card?.updatedAt) ?? new Date(0).toISOString(),
              updatedBy: card?.updatedBy ?? "",
              version: card?.version ?? 0,
            }
          : null,
        cardScope: shownScope(access),
        canEdit: guardian,
        readReason: picked,
      };
    }),
);

interface CardInput {
  allergies: { name: string; severity: string; action: string }[];
  conditions: { name: string; notes: string }[];
  medications: string[];
  emergencyContacts: { name: string; relationship: string; phone: string }[];
  bloodType: string | null;
}

function cleanCard(c: CardInput): CardInput {
  const why = validateMedicalCard(c as never);
  if (why) throw coded.invalidArgument("medical_invalid_argument", why);
  if (c.allergies.some((x) => !["mild", "moderate", "severe", "anaphylaxis"].includes(x.severity)))
    throw coded.invalidArgument(
      "medical_choose_how_severe_each_allergy_is",
      "Choose how severe each allergy is",
    );
  return {
    allergies: c.allergies.map((x) => ({
      name: x.name.trim(),
      severity: x.severity,
      action: x.action.trim(),
    })),
    conditions: c.conditions.map((x) => ({ name: x.name.trim(), notes: x.notes.trim() })),
    medications: c.medications.map((m) => m.trim()).filter(Boolean),
    emergencyContacts: c.emergencyContacts.map((x) => ({
      name: x.name.trim(),
      relationship: x.relationship.trim(),
      phone: x.phone.trim(),
    })),
    bloodType: c.bloodType?.trim() || null,
  };
}

const STALE = "someone else changed this medical record — reload and try again";

function checkVersion(expected: number, current: number): void {
  if (!Number.isInteger(expected) || expected < 0)
    throw coded.invalidArgument(
      "medical_expectedversion_must_be_version_form_loaded",
      "expectedVersion must be the version the form loaded",
    );
  if (expected !== current)
    throw coded.aborted("medical_someone_else_changed_this_record_reload", STALE);
}

/** One writer per athlete's record at a time, so two saves can't both pass the version check. */
async function lockRecord(em: Em, a: Caller, athleteId: string): Promise<void> {
  await em.execute("select pg_advisory_xact_lock(hashtext(?))", [
    `medical:${a.tenantID}:${athleteId}`,
  ]);
}

/** Replace the card, only from the version the caller's form loaded (0 = no card yet). */
async function writeCard(
  em: Em,
  a: Caller,
  athleteId: string,
  c: CardInput,
  expectedVersion: number,
): Promise<void> {
  const cur = await em.findOne(CardRow, { athleteId: athleteId as never });
  checkVersion(expectedVersion, cur?.version ?? 0);
  if (cur)
    Object.assign(cur, {
      ...c,
      version: cur.version + 1,
      updatedAt: new Date(),
      updatedBy: a.userID,
    });
  else
    em.create(CardRow, {
      athleteId: athleteId as never,
      tenantId: a.tenantID as never,
      ...(c as unknown as Pick<
        Card,
        "allergies" | "conditions" | "medications" | "emergencyContacts" | "bloodType"
      >),
      version: 1,
      updatedAt: new Date(),
      updatedBy: a.userID as never,
    });
}

/**
 * Guardians keep their child's card current (validated + audited, special category). The save
 * replaces the card, so it names the version the form loaded: a stale one is `aborted`.
 */
export const updateMedicalCard = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/medical/cards/:athleteId",
    tags: ["safety-always"],
  },
  async (
    req: CardInput & {
      idempotencyKey: Header<"Idempotency-Key">;
      athleteId: string;
      /** `card.version` as the form loaded it (0 when the card was never saved). */
      expectedVersion: number;
    },
  ): Promise<MedicalCardViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("medical", a.tenantID);
      const x = await athleteOr404(req.athleteId);
      if (!x.guardianUserIds.includes(a.userID))
        throw coded.notFound("medical_athlete_not_found", "athlete not found");
      const c = cleanCard(req);
      await idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "updateMedicalCard",
          key: req.idempotencyKey,
        },
        async () => {
          await withTenant(await getOrm(), a, async (em) => {
            await lockRecord(em, a, x.id);
            await writeCard(em, a, x.id, c, req.expectedVersion);
            // Saving the card answers the first-sign-in prompt (J3): only that, and when.
            await markCardPrompt(em, a, x.id, "confirmed");
          });
          await recordAudit(a, a.tenantID, {
            action: "medical_card.updated",
            scopePath: x.scopePath,
            target: { type: "medical_card", id: x.id, label: x.firstName, athleteId: x.id },
            changes: [
              { field: "allergies", after: c.allergies.length, class: "special" },
              { field: "conditions", after: c.conditions.length, class: "special" },
              { field: "emergencyContacts", after: c.emergencyContacts.length, class: "pii" },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return true;
        },
      );
      await publishStatus(a.tenantID, x.id, "card");
      return medicalCard({ athleteId: x.id });
    }),
);

// --- the profile --------------------------------------------------------------------------------

async function profileView(
  a: Caller,
  x: CareAthlete,
  access: MedicalProfileDecision,
): Promise<MedicalProfileViewWire> {
  // Legal v2.2 T02 / L04: while the clinical gate is closed nothing clinical is read back.
  const clinical = access.clinical && (await legalGate("legal.gates.clinicalNotes"));
  const read = await withTenant(await getOrm(), a, async (em) => {
    const rec = (await load(em, [x.id])).get(x.id)!;
    let profile: MedicalProfile | null = null;
    if (access.scope === "full" || access.scope === "emergency") {
      const p = await em.findOne(ProfileRow, { athleteId: x.id as never });
      const notes = clinical
        ? await withClinical(em, () => em.findOne(ClinicalRow, { athleteId: x.id as never }))
        : null;
      profile = profileForScope(
        {
          card: cardFields(rec.card) as never,
          immunisations: p?.immunisations ?? [],
          emergencyPlan: p?.emergencyPlan ?? null,
          clinicalNotes: notes?.notes ?? "",
          version: p?.version ?? 0,
          cardVersion: rec.card?.version ?? 0,
        },
        { ...access, clinical },
      );
    }
    const showHistory = access.scope === "full" || access.scope === "status";
    // RLS already hides clinical kinds outside `withClinical`; the filter is the second layer.
    const entryRows = showHistory
      ? await em.find(
          InjuryEntryRow,
          { injuryId: { $in: rec.injuries.map((i) => i.id) as never[] } },
          { orderBy: { enteredOn: "asc", recordedAt: "asc" } },
        )
      : [];
    const injuryEntries = injuryTimeline(entryRows.map(toEntry), clinical);
    const labels = new Map(rec.injuries.map((i) => [i.id as string, i.label]));
    const names = new Map(rec.clearanceRows.map((c) => [c.id as string, c.issuedByName]));
    const day = today();
    const s = statusOf(rec, day);
    const standing = clearanceStandings(rec.clearances, day);
    const view: Omit<MedicalProfileViewWire, "injuryEntries"> = {
      athleteId: x.id,
      athleteName: nameOf(x),
      access: { ...accessWire(access), scope: access.scope, clinical },
      cardScope: profile ? shownScope(access) : "none",
      profile: profile
        ? {
            card: profile.card as never,
            immunisations: profile.immunisations.map((i) => ({ ...i })),
            emergencyPlan: profile.emergencyPlan
              ? { ...profile.emergencyPlan, steps: [...profile.emergencyPlan.steps] }
              : null,
            clinicalNotes: profile.clinicalNotes,
            version: profile.version,
            cardVersion: profile.cardVersion,
          }
        : null,
      status: s.status,
      clearance: s.clearance,
      clearances: showHistory
        ? rec.clearances.map((c) => ({
            ...c,
            // Status-scope viewers see clearances without references.
            reference: access.scope === "full" ? c.reference : null,
            issuedByName: names.get(c.id) ?? "",
            injuryLabel: c.injuryId ? (labels.get(c.injuryId) ?? null) : null,
            ...standing.get(c.id)!,
          }))
        : [],
      injuries: showHistory ? rec.injuries.map((i) => ({ ...i })) : [],
      canEditProfile: can(a, "medical.profile.edit", x.scopePath),
      canManageClearances: can(a, "medical.clearance.manage", x.scopePath),
      // Only for viewers who also get the clearance history (an emergency-scope viewer gets neither).
      clearanceExpiresOn: showHistory ? s.expiresOn : null,
      // ACA-3500: only the profile read sets it (the reason it logged); a write's answer has none.
      readReason: null,
    };
    return { view, entries: injuryEntries.map((e) => ({ ...e })) };
  });
  // ACA-3992: a status-only reader (coach, console staff, the on-duty coach) never reads an
  // injury's label: status words, neutral injury rows, no clearance naming its injury.
  const parts = diagnosisPartsFor(
    { status: read.view.status, injuries: read.view.injuries, clearances: read.view.clearances },
    seesDiagnosis(access.scope),
  );
  // A scan / photo is signed here, inside this reason-gated, audited read, for the clinical reader
  // only (after the transaction: no database work waits on the files service).
  const injuryEntries = await entriesWithMedia(read.entries, clinical, signMedicalMedia);
  return { ...read.view, ...parts, injuryEntries };
}

/** A timeline entry's `medical_media` file, signed through its owner (files `ownedFileUrl`). */
async function signMedicalMedia(f: { fileId: string; entryId: string }): Promise<string> {
  const signed = await files.ownedFileUrl({
    fileId: f.fileId,
    ownerId: f.entryId,
    purpose: "medical_media",
  });
  return signed.url;
}

/**
 * ACA-3500: the reason a profile read carries. Medical staff reading someone else's child pick one
 * of the listed reasons (`reasonKind`); with `care.medicalReadReason` on, a read without one is
 * refused before anything is read or logged, and the phone asks on that refusal. A code that is not
 * listed is refused for everyone.
 */
async function pickedReadReason(
  a: Caller,
  x: CareAthlete,
  access: MedicalProfileDecision,
  code: string | undefined,
): Promise<MedicalReadReason | null> {
  const needed = medicalReadReasonNeeded(access, {
    isGuardian: x.guardianUserIds.includes(a.userID),
    isSelf: x.athleteUserId === a.userID,
  });
  const outcome = await readReasonOutcome(code, needed, medicalReadReasonGate.flag);
  if (outcome.ok) return outcome.picked;
  if (outcome.refusal === "unknown")
    throw coded.invalidArgument("medical_read_reason_unknown", "Pick one of the listed reasons");
  throw coded.failedPrecondition(
    "medical_read_reason_required",
    "Pick why you are opening this profile. It is logged with your name.",
  );
}

/**
 * The id a write made, as its idempotent run answered it (the same id on a replay). A replay of a
 * write stored before acknowledgements carried an id answers `true`: no id then.
 */
const idOf = (made: unknown): string | null => (typeof made === "string" ? made : null);

/** A `reasonKind` a write carries must be a listed one: checked before anything is written. */
function checkWriteReasonKind(code: string | undefined): void {
  if (code && !isMedicalReadReason(code))
    throw coded.invalidArgument("medical_read_reason_unknown", "Pick one of the listed reasons");
}

/**
 * ACA-3500 (rule-4 review, SHOULD-FIX): a write's answer. Without a picked reason it is an
 * acknowledgement only: the ids and the status words (never a diagnosis), so a save, a no-op resave
 * or an idempotent replay included, is never a reasonless read of the child's record. With
 * `reasonKind` the profile comes back, read and logged (`record.viewed`, the family's Who viewed)
 * with that reason exactly as the profile read logs it.
 */
async function writeAnswer(
  a: Caller,
  x: CareAthlete,
  recordId: string | null,
  reasonKind: string | undefined,
): Promise<MedicalWriteAckWire> {
  const rec = await withTenant(await getOrm(), a, async (em) =>
    (await load(em, [x.id])).get(x.id)!,
  );
  const s = statusOf(rec);
  const ack = {
    athleteId: x.id,
    recordId,
    status: listStatus(s.status, false),
    clearance: s.clearance,
  };
  if (!reasonKind) return { ...ack, view: null };
  const access = await decide(a, x, {});
  if (access.scope === "none") return { ...ack, view: null };
  const picked = await pickedReadReason(a, x, access, reasonKind);
  await auditRead(a, x, access, "medical_profile", picked);
  return { ...ack, view: { ...(await profileView(a, x, access)), readReason: picked } };
}

/** Every call is audited as `record.viewed`; coaches pass the session for the window. */
export const medicalProfile = api(
  {
    expose: true,
    tags: ["safety-read"],
    auth: true,
    method: "GET",
    path: "/medical/profiles/:athleteId",
    sensitive: true,
  },
  async (req: {
    athleteId: string;
    eventId?: Query<string>;
    /** ACA-3500: the listed reason a medical staff reader picked (`@academorix/domain` read-reason). */
    reasonKind?: Query<string>;
  }): Promise<MedicalProfileViewWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("medicalRecords", a.tenantID);
      const x = await athleteOr404(req.athleteId);
      const access = await decide(a, x, { eventId: req.eventId ?? null });
      if (access.scope === "none")
        throw coded.notFound("medical_athlete_not_found", "athlete not found");
      const picked = await pickedReadReason(a, x, access, req.reasonKind);
      await auditRead(a, x, access, "medical_profile", picked);
      return { ...(await profileView(a, x, access)), readReason: picked };
    }),
);

export const updateMedicalProfile = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PUT",
    path: "/medical/profiles/:athleteId",
    tags: ["safety-always"],
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    athleteId: string;
    card?: CardInput;
    immunisations: ImmunisationWire[];
    emergencyPlan: EmergencyPlanWire | null;
    clinicalNotes: string;
    /** `profile.version` as the form loaded it (0 when the profile was never saved). */
    expectedVersion: number;
    /** `profile.cardVersion` as the form loaded it; required when `card` is sent. */
    expectedCardVersion?: number;
    /** ACA-3500: a listed read reason; only then does the answer carry the profile (`writeAnswer`). */
    reasonKind?: string;
  }): Promise<MedicalWriteAckWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("medicalRecords", a.tenantID);
      const x = await athleteOr404(req.athleteId);
      if (!can(a, "medical.profile.edit", x.scopePath))
        throw coded.permissionDenied(
          "medical_missing_permission_medical_profile_edit",
          "missing permission medical.profile.edit",
        );
      checkWriteReasonKind(req.reasonKind);
      const card = req.card ? cleanCard(req.card) : null;
      if (card && req.expectedCardVersion === undefined)
        throw coded.invalidArgument(
          "medical_card_needs_version_form_loaded",
          "a card needs the version the form loaded",
        );
      const why =
        validateImmunisations(req.immunisations) ?? validateEmergencyPlan(req.emergencyPlan);
      if (why) throw coded.invalidArgument("medical_invalid_argument", why);
      if (req.clinicalNotes.length > 10_000)
        throw coded.invalidArgument(
          "medical_keep_clinical_notes_under_10_000",
          "Keep clinical notes under 10,000 characters",
        );
      // Legal v2.2 T02 / L04: while the clinical gate is closed the save leaves the stored notes as
      // they are (the form was given none to show); new notes are refused before anything is written.
      const clinicalOpen = await legalGate("legal.gates.clinicalNotes");
      if (!clinicalOpen && req.clinicalNotes.trim() !== "")
        await legalGate.require("legal.gates.clinicalNotes");
      await idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "updateMedicalProfile",
          key: req.idempotencyKey,
        },
        async () => {
          await withTenant(await getOrm(), a, async (em) => {
            await lockRecord(em, a, x.id);
            const p = await em.findOne(ProfileRow, { athleteId: x.id as never });
            // Both checks before either write: a refused save changes nothing at all.
            checkVersion(req.expectedVersion, p?.version ?? 0);
            if (card) await writeCard(em, a, x.id, card, req.expectedCardVersion!);
            const next = {
              immunisations: req.immunisations.map((i) => ({
                name: i.name.trim(),
                givenOn: i.givenOn,
                dueOn: i.dueOn,
              })),
              emergencyPlan: req.emergencyPlan
                ? {
                    summary: req.emergencyPlan.summary.trim(),
                    steps: req.emergencyPlan.steps.map((s) => s.trim()).filter(Boolean),
                    hospital: req.emergencyPlan.hospital?.trim() || null,
                  }
                : null,
              version: (p?.version ?? 0) + 1,
              updatedAt: new Date(),
              updatedBy: a.userID as never,
            };
            if (p) Object.assign(p, next);
            else
              em.create(ProfileRow, {
                athleteId: x.id as never,
                tenantId: a.tenantID as never,
                ...next,
              });
            if (clinicalOpen)
              await withClinical(em, async () => {
                const n = await em.findOne(ClinicalRow, { athleteId: x.id as never });
                if (n)
                  Object.assign(n, {
                    notes: req.clinicalNotes,
                    updatedAt: new Date(),
                    updatedBy: a.userID,
                  });
                else
                  em.create(ClinicalRow, {
                    athleteId: x.id as never,
                    tenantId: a.tenantID as never,
                    notes: req.clinicalNotes,
                    updatedAt: new Date(),
                    updatedBy: a.userID as never,
                  });
                await em.flush();
              });
            else await em.flush();
          });
          // Values never enter the chain: counts and the fact of a change only.
          await recordAudit(a, a.tenantID, {
            action: "medical_profile.updated",
            scopePath: x.scopePath,
            target: { type: "medical_profile", id: x.id, label: x.firstName, athleteId: x.id },
            changes: [
              { field: "immunisations", after: req.immunisations.length, class: "special" },
              { field: "emergencyPlan", after: !!req.emergencyPlan, class: "special" },
              ...(clinicalOpen
                ? [{ field: "clinicalNotes", after: "updated", class: "special" }]
                : []),
              ...(card ? [{ field: "card", after: "updated", class: "special" }] : []),
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return true;
        },
      );
      await publishStatus(a.tenantID, x.id, card ? "card" : "profile");
      return writeAnswer(a, x, null, req.reasonKind);
    }),
);

export const recordClearance = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/medical/clearances",
    tags: ["safety-always"],
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    athleteId: string;
    kind: string;
    outcome: string;
    restrictions?: string | null;
    issuedOn: string;
    expiresOn?: string | null;
    reference?: string | null;
    injuryId?: string | null;
    /** ACA-3500: a listed read reason; only then does the answer carry the profile (`writeAnswer`). */
    reasonKind?: string;
  }): Promise<MedicalWriteAckWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("medicalRecords", a.tenantID);
      const x = await athleteOr404(req.athleteId);
      if (!can(a, "medical.clearance.manage", x.scopePath))
        throw coded.permissionDenied(
          "medical_missing_permission_medical_clearance_manage",
          "missing permission medical.clearance.manage",
        );
      checkWriteReasonKind(req.reasonKind);
      const before = await statusSnapshot(a.tenantID, x.id);
      let recorded: string | null = null;
      const madeId = await idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "recordClearance",
          key: req.idempotencyKey,
        },
        async () => {
          await withTenant(await getOrm(), a, async (em) => {
            const open = await em.find(InjuryRow, { athleteId: x.id as never, status: "open" });
            if (req.injuryId) fromPublicId("injury", req.injuryId);
            const why = validateClearance(
              req as never,
              latestDayAnywhere(),
              open.map((i) => ({ id: i.id as never })),
            );
            if (why) throw coded.invalidArgument("medical_invalid_argument", why);
            const c = em.create(ClearanceRow, {
              id: newPublicId("clearance") as never,
              tenantId: a.tenantID as never,
              athleteId: x.id as never,
              kind: req.kind,
              outcome: req.outcome,
              restrictions: req.restrictions?.trim() || null,
              issuedOn: req.issuedOn,
              expiresOn:
                req.expiresOn ??
                defaultExpiry(req.kind as keyof typeof CLEARANCE_KINDS, req.issuedOn),
              issuedBy: a.userID as never,
              issuedByName: await callerName(a),
              reference: req.reference?.trim() || null,
              injuryId: (req.injuryId ?? null) as never,
              recordedAt: new Date(),
            });
            recorded = c.id as string;
            if (req.kind === "return_to_play" && req.outcome !== "not_cleared") {
              const inj = open.find((i) => i.id === req.injuryId)!;
              inj.status = "resolved";
              inj.resolvedBy = c.id;
              inj.resolvedOn = req.issuedOn;
            }
            await recordAudit(a, a.tenantID, {
              action: "clearance.recorded",
              scopePath: x.scopePath,
              target: {
                type: "clearance",
                id: c.id,
                label: NEUTRAL_AUDIT_LABEL.clearance,
                athleteId: x.id,
              },
              changes: [
                { field: "kind", after: req.kind, class: "special" },
                { field: "outcome", after: req.outcome, class: "special" },
              ],
              idempotencyKey: req.idempotencyKey,
            });
          });
          return recorded;
        },
      );
      await publishStatus(a.tenantID, x.id, "clearance");
      await tellAvailability(a, x, recorded, before);
      return writeAnswer(a, x, idOf(madeId), req.reasonKind);
    }),
);

export const recordInjury = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/medical/injuries",
    tags: ["safety-always"],
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    athleteId: string;
    label: string;
    occurredOn: string;
    incidentId?: string | null;
    /** ACA-3500: a listed read reason; only then does the answer carry the profile (`writeAnswer`). */
    reasonKind?: string;
  }): Promise<MedicalWriteAckWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("medicalRecords", a.tenantID);
      const x = await athleteOr404(req.athleteId);
      if (!can(a, "medical.clearance.manage", x.scopePath))
        throw coded.permissionDenied(
          "medical_missing_permission_medical_clearance_manage",
          "missing permission medical.clearance.manage",
        );
      checkWriteReasonKind(req.reasonKind);
      const why = validateInjury(req, latestDayAnywhere());
      if (why) throw coded.invalidArgument("medical_invalid_argument", why);
      const before = await statusSnapshot(a.tenantID, x.id);
      let recorded: string | null = null;
      const madeId = await idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "recordInjury",
          key: req.idempotencyKey,
        },
        async () => {
          await withTenant(await getOrm(), a, async (em) => {
            const i = em.create(InjuryRow, {
              id: newPublicId("injury") as never,
              tenantId: a.tenantID as never,
              athleteId: x.id as never,
              label: req.label.trim(),
              occurredOn: req.occurredOn,
              incidentId: req.incidentId ?? null,
              status: "open",
              resolvedBy: null,
              resolvedOn: null,
              recordedBy: a.userID as never,
              recordedAt: new Date(),
            });
            recorded = i.id as string;
            await recordAudit(a, a.tenantID, {
              action: "injury.recorded",
              scopePath: x.scopePath,
              // ACA-4003: the injury's label is its diagnosis: it goes in the (special) diff only.
              target: {
                type: "injury",
                id: i.id,
                label: NEUTRAL_AUDIT_LABEL.injury,
                athleteId: x.id,
              },
              changes: [{ field: "label", after: i.label, class: "special" }],
              idempotencyKey: req.idempotencyKey,
            });
          });
          return recorded;
        },
      );
      await publishStatus(a.tenantID, x.id, "injury");
      await tellAvailability(a, x, recorded, before);
      return writeAnswer(a, x, idOf(madeId), req.reasonKind);
    }),
);

/**
 * One step on an injury's recovery timeline (row 12.5). Clinical kinds (diagnosis, treatment,
 * scan / photo) need `medical.profile.edit` and are written inside `withClinical`; restriction
 * and recovery updates are coach-safe and need `medical.clearance.manage`. Append-only.
 */
export const addInjuryEntry = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/medical/injuries/:injuryId/entries",
    tags: ["safety-always"],
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    injuryId: string;
    kind: string;
    body: string;
    fileId?: string | null;
    enteredOn: string;
    /** ACA-3500: a listed read reason; only then does the answer carry the profile (`writeAnswer`). */
    reasonKind?: string;
  }): Promise<MedicalWriteAckWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("medicalRecords", a.tenantID);
      fromPublicId("injury", req.injuryId);
      checkWriteReasonKind(req.reasonKind);
      if (req.fileId) fromPublicId("file", req.fileId);
      const injury = await withTenant(await getOrm(), a, (em) =>
        em.findOne(InjuryRow, { id: req.injuryId as never }),
      );
      if (!injury) throw coded.notFound("medical_injury_not_found", "injury not found");
      const x = await athleteOr404(injury.athleteId);
      const why = validateInjuryEntry(req, latestDayAnywhere(), injury);
      if (why) throw coded.invalidArgument("medical_invalid_argument", why);
      const clinical = INJURY_ENTRY_KINDS[req.kind as InjuryEntryKind].clinical;
      const perm = clinical ? "medical.profile.edit" : "medical.clearance.manage";
      if (!can(a, perm, x.scopePath))
        throw coded.permissionDenied("medical_missing_permission", `missing permission ${perm}`);
      // Legal v2.2 T02 / L04: no new clinical entry (diagnosis, treatment, scan) while the gate is closed.
      if (clinical) await legalGate.require("legal.gates.clinicalNotes");
      const madeId = await idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "addInjuryEntry",
          key: req.idempotencyKey,
        },
        async () => {
          const entryId = newPublicId("injuryEntry");
          if (req.fileId) {
            // A scan / photo must be a `medical_media` upload; attaching it (only the caller's own,
            // finished upload) lets medical staff open it, and only inside the reason-gated,
            // audited, family-logged profile read (ACA-3992 f5) — never `medical.profile.read` alone.
            const [f] = (await files.fileInfo({ fileIds: [req.fileId] })).files;
            if (!f || f.purpose !== "medical_media")
              throw coded.invalidArgument(
                "medical_attach_scan_or_photo_uploaded",
                "Attach a scan or photo uploaded for this injury",
              );
            await files.attachFiles({ fileIds: [req.fileId], ownerId: entryId, readers: [] });
          }
          await withTenant(await getOrm(), a, async (em) => {
            const write = async () => {
              em.create(InjuryEntryRow, {
                id: entryId as never,
                tenantId: a.tenantID as never,
                injuryId: injury.id,
                kind: req.kind,
                body: req.body.trim(),
                fileId: (req.fileId ?? null) as never,
                enteredOn: req.enteredOn,
                recordedBy: a.userID as never,
                recordedAt: new Date(),
              });
              await em.flush();
            };
            if (clinical) await withClinical(em, write);
            else await write();
            // Values never enter the chain: the kind and the fact of a change only.
            await recordAudit(a, a.tenantID, {
              action: "injury.updated",
              scopePath: x.scopePath,
              target: {
                type: "injury",
                id: injury.id,
                label: NEUTRAL_AUDIT_LABEL.injury,
                athleteId: x.id,
              },
              changes: [{ field: "timeline", after: req.kind, class: "special" }],
              idempotencyKey: req.idempotencyKey,
            });
          });
          return entryId;
        },
      );
      return writeAnswer(a, x, idOf(madeId), req.reasonKind);
    }),
);

// --- rosters ------------------------------------------------------------------------------------

export const medicalRoster = api(
  {
    expose: true,
    tags: ["safety-read"],
    auth: true,
    method: "GET",
    path: "/medical/roster",
    sensitive: true,
  },
  async (q: { q?: Query<string>; teamId?: Query<string> }): Promise<MedicalRosterWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("medical", a.tenantID);
      const console_ = can(a, "medical.status.read", null);
      let athletes: CareAthlete[];
      if (console_)
        athletes = (
          await safety.careContext(q.teamId ? { teamIds: [q.teamId] } : { allAthletes: true })
        ).athletes;
      else {
        const rel = await safety.relations();
        const teams = q.teamId
          ? rel.coachedTeamIds.filter((t) => t === q.teamId)
          : rel.coachedTeamIds;
        if (teams.length === 0)
          throw coded.permissionDenied(
            "medical_missing_permission_medical_status_read",
            "missing permission medical.status.read",
          );
        athletes = (await safety.careContext({ teamIds: teams })).athletes;
      }
      athletes = athletes.filter((x) => canStatus(a, x));
      const needle = q.q?.trim().toLowerCase();
      if (needle) athletes = athletes.filter((x) => nameOf(x).toLowerCase().includes(needle));
      // The reader may open full profiles (one at a time, through the reason step); the roster
      // itself carries no clinical value for anyone (CTO ruling R1, 3 Dec).
      const clinical = can(a, "medical.profile.read", null);
      const rows = await withTenant(await getOrm(), a, async (em) => {
        const recs = await load(
          em,
          athletes.map((x) => x.id),
        );
        return athletes
          .map((x) => {
            const r = recs.get(x.id)!;
            const s = statusOf(r);
            // R1: counts and status words only (`rosterRow`); clinical detail opens per athlete.
            return rosterRow({
              athleteId: x.id,
              name: nameOf(x),
              teamName: x.teams[0]?.teamName ?? null,
              status: s.status,
              clearance: s.clearance,
              clearanceExpiresOn: s.expiresOn,
              injuries: r.injuries,
              canManageClearances: can(a, "medical.clearance.manage", x.scopePath),
            });
          })
          .sort((x, y) => x.name.localeCompare(y.name));
      });
      // ACA-3500 f6: ONE internal audit entry per list read (who, the team or the roster's reach,
      // how many athletes, when). No name, no id list, no search text, no family line (R1).
      const filtered = q.teamId
        ? athletes.flatMap((x) => x.teams).find((t) => t.teamId === q.teamId)
        : undefined;
      await recordAudit(
        a,
        a.tenantID,
        listReadAudit({
          list: "roster",
          team: q.teamId
            ? {
                teamId: q.teamId,
                teamName: filtered?.teamName ?? null,
                teamPath: filtered?.teamPath ?? null,
              }
            : null,
          reach: console_ ? "all" : "coached",
          academyRoot: academyRootOf(a),
          athleteCount: rows.length,
        }),
      );
      return {
        rows,
        counts: {
          injured: rows.filter((r) => r.status.status === "injured").length,
          cleared: rows.filter((r) => r.status.status === "cleared").length,
          clearanceExpired: rows.filter((r) => r.clearance === "expired").length,
          noClearance: rows.filter((r) => r.clearance === "unknown").length,
        },
        clinical,
      };
    }),
);

/** Coach roster / Studio: status words for a team the caller coaches (or console staff). */
export const teamMedicalStatus = api(
  {
    expose: true,
    tags: ["safety-read"],
    auth: true,
    method: "GET",
    path: "/medical/teams/:teamId/status",
    sensitive: true,
  },
  async ({ teamId }: { teamId: string }): Promise<{ athletes: TeamMedicalStatusWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("medical", a.tenantID);
      fromPublicId("team", teamId);
      const ctx = await safety.careContext({ teamIds: [teamId] });
      const team = ctx.athletes.flatMap((x) => x.teams).find((t) => t.teamId === teamId);
      if (
        !team ||
        !(
          allowedOn(a, "medical.status.read", teamObj(team)) ||
          can(a, "medical.status.read", team.teamPath)
        )
      )
        throw coded.notFound("medical_team_not_found", "team not found");
      const statuses = await withTenant(await getOrm(), a, async (em) => {
        const recs = await load(
          em,
          ctx.athletes.map((x) => x.id),
        );
        return new Map(ctx.athletes.map((x) => [x.id, statusOf(recs.get(x.id)!)]));
      });
      // R1 (CTO 3 Dec): a list carries no clinical value for ANY reader, medical staff included,
      // exactly like `medicalRoster`. An injury's label is a diagnosis, so the team's status words
      // never name it (`teamStatusRow`); a medic opens one athlete at a time through the read
      // reason step. Status words are not a read of a child's record: no `record.viewed` per
      // athlete and no family line, as with the roster. ACA-3500 f6: the read itself leaves ONE
      // internal audit entry (who, the team, how many athletes, when), never a name or an id list.
      await recordAudit(
        a,
        a.tenantID,
        listReadAudit({
          list: "team_status",
          team: { teamId, teamName: team.teamName, teamPath: team.teamPath },
          reach: "all",
          academyRoot: academyRootOf(a),
          athleteCount: ctx.athletes.length,
        }),
      );
      return {
        athletes: ctx.athletes
          .map((x) => {
            const s = statuses.get(x.id)!;
            return teamStatusRow({
              athleteId: x.id,
              name: nameOf(x),
              status: s.status,
              clearance: s.clearance,
            });
          })
          .sort((x, y) => x.name.localeCompare(y.name)),
      };
    }),
);

/**
 * Internal: status words + the eligibility input for athletes (people, Studio, scheduling,
 * commerce). ACA-3992: the words never name the injury (`publishedStatus`), whoever the caller is.
 */
export const statusFor = api(
  { expose: false, auth: true, method: "POST", path: "/internal/medical/status" },
  async (req: {
    athleteIds: string[];
  }): Promise<{ athletes: { athleteId: string; status: StatusWire; clearance: string }[] }> =>
    guard(async () => {
      const a = tenantCaller();
      for (const id of req.athleteIds) fromPublicId("athlete", id);
      return withTenant(await getOrm(), a, async (em) => {
        const recs = await load(em, req.athleteIds.slice(0, 500));
        return {
          athletes: [...recs].map(([athleteId, r]) => {
            const s = statusOf(r);
            return { athleteId, status: publishedStatus(s.status), clearance: s.clearance };
          }),
        };
      });
    }),
);

export type { ClearanceViewWire, InjuryEntryWire, InjuryWire };
