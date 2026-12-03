import {
  CREDENTIAL_LABELS,
  assignmentBlockedMessage,
  canBeInCharge,
  checkRatio,
  checkStaffAssignment,
  consentGrantCurrent,
  consentInForce,
  credentialStatus,
  latestCredentials,
  leaderboardNameGranted,
  photoBlockedMessage,
  requiredCredentialsFor,
  skillsChallengesGranted,
  videoAnalysisGranted,
  filmingGranted,
  checkDocumentOpen,
  documentOpenLine,
  DOCUMENT_OPEN_RESOURCE,
  type CredentialKind,
} from "@academorix/domain";
import { fromPublicId, newPublicId, toPublicId, tryFromPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";
import { error, warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";

import { tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { ownLoginOf } from "#lib/own-login";
import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import {
  medicalAccessed,
  medicalStatusChanged,
  type MedicalAccessedV1,
  type MedicalStatusChangedV1,
} from "../../../../../medical/src/infra/topics";
import {
  athleteRegistered,
  enrollmentChanged,
  guardianLinked,
  type AthleteRegisteredV1,
  type EnrollmentChangedV1,
  type GuardianLinkedV1,
} from "../../../../../../academorix/people/src/infra/topics";
import { recordSystemAudit } from "../../safety/functions/audit-publish.function";
import {
  type PickupAccessEnded,
  auditPickupAccessEnded,
  cancelIssuedCodes,
  endGuardianPickupFor,
  linkEnded,
  recordLinkVersion,
  staleLinkEvent,
} from "../../safety/functions/pickup-access-end";
import {
  AI_ACCESS_MAX,
  aiAccessLine,
  aiAccessTargets,
  isAiAccessSource,
} from "../../family_safety/functions/ai-access.function";
import {
  VIDEO_ACCESS_MAX,
  VIDEO_ACCESS_RESOURCE,
  videoAccessLine,
} from "../functions/video-access.function";
import {
  ageOf,
  athletesById,
  ERASED_NAME,
  childIdsOf,
  MIN,
  primaryRole,
  coachesTeam,
  guardiansOf,
  loadSettings,
  type notify,
  publishAlert,
  recordMedicalAccess,
  rememberTenant,
  renameGuardianPickupRows,
  selfAthleteOf,
  staffOfUser,
  today,
  type Em,
} from "../services/core.service";
import {
  AccessRow,
  AthleteRow,
  AthleteTeamRow,
  AuthorisationRow,
  CredentialRow,
  DirectoryRow,
  DslRow,
  GuardianRow,
  StaffRow,
  type Athlete,
} from "../../../database/entities/entities";
import { familyConsentAllowed } from "../../family_safety/actions/family-consent.action";
import { getOrm } from "../../../database/orm";
import {
  CREDENTIAL_KINDS,
  consentEntries,
  consentSet,
  credentialsOf,
  latestMediaConsents,
  type MediaConsentDecision,
  photoInForce,
} from "../functions/views.function";
import { unversionedPhotoPolicy } from "../../safety_admin/services/consent-policy.service";
import { notifications, tenancy } from "~encore/clients";
import { authAs } from "#lib/synthetic-auth";
import { callerName } from "../../safety/functions/caller-name";
import { standingsOf } from "../../safety/services/staff-standing.service";

/*
 * Internal endpoints (expose: false) and event handlers.
 *
 *   read-model feeds   syncAthlete / syncStaff / syncPerson — the owners (people, staff admin)
 *                      and the dev seed call them; people's events do the same. The safeguarding
 *                      lead rota has NO feed endpoint (ACA-3090): it is derived from iam's `dsl`
 *                      grants only (dsl_rota/actions/dsl-rota-check.ts); tests seed it through
 *                      the test-only `seedDslRota` (src/__tests__/dsl-rota-seed.ts)
 *   reads for others   careContext (medical, messaging, documents), relations, ratioCheck +
 *                      staffClearance (scheduling), staffCover (workforce insight board), all
 *                      under the caller's AuthData
 *   cron               credential expiry: reminders at 30 / 14 / 7 / 0 days, and assignment
 *                      blocking the day a required credential lapses
 */

// --- read-model feeds ----------------------------------------------------------------------------

export interface SyncAthleteRequest {
  athleteId: string;
  scopePath: string;
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  /**
   * Accepted for the feed's shape and never stored (ACA-3954): every snapshot, stale or not,
   * clears the read model's photo copy.
   */
  photoUrl?: string | null;
  status?: string;
  /** The athlete's own login, when they have one. */
  athleteUserId?: string | null;
  /**
   * people's `athletes.facts_seq` (athlete-updated `sourceSeq`). Once one was applied to an
   * athlete, the facts below change only for a strictly newer seq: an older / equal snapshot and
   * any write without a seq (athlete-registered, the sync endpoint) leave them alone.
   */
  sourceSeq?: number;
  guardians?: { userId: string; name?: string | null; isPrimary: boolean }[];
  teams?: { teamId: string; teamName: string; teamPath: string }[];
}

/**
 * The sync endpoint and the people events (athlete-registered / -updated, guardian-linked) write the
 * same athlete concurrently; their find-then-insert paths race on athlete_guardians' primary key.
 * A transaction-scoped advisory lock per athlete orders them (released at commit / rollback).
 */
export async function lockAthlete(em: Em, athleteId: string) {
  await em.execute(`SELECT pg_advisory_xact_lock(hashtextextended(?, 0))`, [
    `safety:athlete:${athleteId}`,
  ]);
}

export async function upsertAthlete(
  em: Em,
  tenantId: string,
  req: SyncAthleteRequest,
  opts: { addGuardiansOnly?: boolean } = {},
): Promise<Athlete> {
  fromPublicId("athlete", req.athleteId);
  await lockAthlete(em, req.athleteId);
  const now = new Date();
  let x = await em.findOne(AthleteRow, { id: req.athleteId as never });
  if (!x)
    x = em.create(AthleteRow, {
      id: req.athleteId as never,
      tenantId: tenantId as never,
      scopePath: req.scopePath,
      firstName: req.firstName,
      lastName: req.lastName,
      dateOfBirth: req.dateOfBirth,
      // ACA-3954 (CTO ruling 3 Dec, child data): no safety surface draws a child's photo (lists and
      // profiles show the character or initials), so the read model keeps none.
      photoUrl: null,
      status: req.status ?? "active",
      athleteUserId: (req.athleteUserId ?? null) as never,
      medicalAlert: false,
      sourceSeq: req.sourceSeq ?? null,
      updatedAt: now,
    });
  else if (x.sourceSeq != null && (req.sourceSeq === undefined || req.sourceSeq <= x.sourceSeq)) {
    // A newer (or any versioned) snapshot already stands: keep its facts. Guardians and teams
    // below are not part of the snapshot and still follow.
  } else
    Object.assign(x, {
      ...(req.sourceSeq !== undefined ? { sourceSeq: req.sourceSeq } : {}),
      scopePath: req.scopePath,
      firstName: req.firstName,
      lastName: req.lastName,
      dateOfBirth: req.dateOfBirth,
      status: req.status ?? x.status,
      athleteUserId: req.athleteUserId === undefined ? x.athleteUserId : req.athleteUserId,
      updatedAt: now,
    });
  // ACA-3954 (CTO ruling 3 Dec, child data): every snapshot clears a stored photo copy, whatever
  // its version. The photo is not a snapshot fact: a stale or unversioned snapshot that keeps the
  // facts above still clears it, so no row keeps a copy until a still-newer snapshot arrives.
  x.photoUrl = null;
  if (req.guardians) {
    const keep = new Set(req.guardians.map((g) => g.userId));
    if (!opts.addGuardiansOnly)
      for (const g of await em.find(GuardianRow, { athleteId: x.id as never }))
        if (!keep.has(g.userId)) {
          await unlinkGuardian(em, tenantId, x, g.userId);
          await recordLinkVersion(em, tenantId, x.id, g.userId, undefined, false);
        }
    for (const g of req.guardians) {
      // ACA-2769: an add-only snapshot (athlete-registered, possibly late or redelivered) never adds
      // back a guardian whose link was ended; only a newer guardian-linked "linked" does.
      if (opts.addGuardiansOnly && (await linkEnded(em, x.id, g.userId))) continue;
      await linkGuardian(em, tenantId, x, g.userId, g.isPrimary, g.name ?? null);
      if (!opts.addGuardiansOnly)
        await recordLinkVersion(em, tenantId, x.id, g.userId, undefined, true);
    }
  }
  if (req.teams) {
    const keep = new Set(req.teams.map((t) => t.teamId));
    for (const t of await em.find(AthleteTeamRow, { athleteId: x.id as never }))
      if (!keep.has(t.teamId)) em.remove(t);
    for (const t of req.teams)
      await upsertTeam(em, tenantId, x.id, t.teamId, t.teamName, t.teamPath);
  }
  return x;
}

export async function upsertTeam(
  em: Em,
  tenantId: string,
  athleteId: string,
  teamId: string,
  name: string,
  path: string,
) {
  fromPublicId("team", teamId);
  const cur = await em.findOne(AthleteTeamRow, {
    athleteId: athleteId as never,
    teamId: teamId as never,
  });
  if (cur)
    Object.assign(cur, {
      teamName: name || cur.teamName,
      teamPath: path || cur.teamPath,
      updatedAt: new Date(),
    });
  else
    em.create(AthleteTeamRow, {
      athleteId: athleteId as never,
      teamId: teamId as never,
      tenantId: tenantId as never,
      teamName: name,
      teamPath: path,
      updatedAt: new Date(),
    });
}

/** A guardian link, plus their own always-authorised row on the pickup list. */
async function linkGuardian(
  em: Em,
  tenantId: string,
  x: Athlete,
  userId: string,
  isPrimary: boolean,
  name: string | null,
) {
  fromPublicId("user", userId);
  const cur = await em.findOne(GuardianRow, { athleteId: x.id as never, userId: userId as never });
  if (cur) Object.assign(cur, { isPrimary, updatedAt: new Date() });
  else
    em.create(GuardianRow, {
      athleteId: x.id as never,
      userId: userId as never,
      tenantId: tenantId as never,
      isPrimary,
      updatedAt: new Date(),
    });
  if (name) await upsertDirectory(em, tenantId, userId, name, "guardian", false);
  const dir = await em.findOne(DirectoryRow, { userId: userId as never });
  const row = await em.findOne(AuthorisationRow, {
    athleteId: x.id as never,
    guardianUserId: userId as never,
  });
  if (row) {
    // An erased member's own row stays revoked (account erasure, ACA-2018): a later sync of the
    // kept guardian link must not make the erased person an authorised pickup again.
    if (dir?.name !== ERASED_NAME) row.revokedAt = null;
    if (dir) row.name = dir.name;
  } else
    em.create(AuthorisationRow, {
      id: newPublicId("pickupAuthorisation") as never,
      tenantId: tenantId as never,
      athleteId: x.id as never,
      name: dir?.name ?? "Guardian",
      relationship: "parent",
      phone: null,
      photoRef: null,
      isGuardian: true,
      guardianUserId: userId as never,
      validFrom: "2000-01-01",
      validUntil: null,
      days: null,
      addedBy: userId as never,
      addedAt: new Date(),
      revokedAt: dir?.name === ERASED_NAME ? new Date() : null,
    });
}

/**
 * The guardian's link to the child ended (removed, suspended, the people snapshot dropped them):
 * their guardian row goes, their own pickup row is revoked, and (ACA-2769) every live code they
 * issued for the child is cancelled and every person they added to the child's list is suspended
 * (pickup-access-end.ts), with one audit line of ids and counts.
 *
 * @param actor - who acts (endGuardianPickup's caller), or null for an event (audited as the system).
 */
async function unlinkGuardian(
  em: Em,
  tenantId: string,
  x: Pick<Athlete, "id" | "scopePath">,
  userId: string,
  actor: AuthData | null = null,
): Promise<PickupAccessEnded> {
  const cur = await em.findOne(GuardianRow, {
    athleteId: x.id as never,
    userId: userId as never,
  });
  if (cur) em.remove(cur);
  const row = await em.findOne(AuthorisationRow, {
    athleteId: x.id as never,
    guardianUserId: userId as never,
  });
  if (row && !row.revokedAt) row.revokedAt = new Date();
  const ended = await endGuardianPickupFor(em, tenantId, x.id, userId, actor);
  await auditPickupAccessEnded(tenantId, x.scopePath, x.id, userId, ended);
  return ended;
}

async function upsertDirectory(
  em: Em,
  tenantId: string,
  userId: string,
  name: string,
  kind: string,
  office: boolean,
) {
  const cur = await em.findOne(DirectoryRow, {
    tenantId: tenantId as never,
    userId: userId as never,
  });
  if (cur) Object.assign(cur, { name, kind, office, updatedAt: new Date() });
  else
    em.create(DirectoryRow, {
      tenantId: tenantId as never,
      userId: userId as never,
      name,
      kind,
      office,
      updatedAt: new Date(),
    });
  await renameGuardianPickupRows(em, userId, name);
}

/** `POST /internal/safety/pickup/guardian-ended` request (ACA-2769). */
export interface EndGuardianPickupRequest {
  /** The person whose guardian links ended in the caller's academy (`usr_…`). */
  userId: string;
  /** The children whose link with them just ended, each with people's `facts_seq` after the end. */
  athletes: EndGuardianPickupAthlete[];
}

/** One child whose link ended, with the seq of the end (null when people couldn't read it). */
export interface EndGuardianPickupAthlete {
  athleteId: string;
  seq: number | null;
}

/** What ended: counts only. */
export interface EndGuardianPickupWire {
  linksEnded: number;
  codesCancelled: number;
  peopleSuspended: number;
}

/**
 * people's `endGuardianLinks` and a return hold opening call this at once, without waiting for
 * `guardian-linked` (ACA-2769, SAFEGUARDING): for each child whose link ended the guardian row goes,
 * their own pickup row is revoked, their live codes for the child are cancelled and the people they
 * added are suspended; then every live code they issued anywhere in the academy is cancelled (the
 * hold). The "unlinked" events that follow find nothing left to do. Ids and counts only;
 * idempotent.
 */
export const endGuardianPickup = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/safety/pickup/guardian-ended",
    tags: ["writes-as-caller"],
  },
  async (req: EndGuardianPickupRequest): Promise<EndGuardianPickupWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (!tryFromPublicId("user", req.userId))
        throw coded.invalidArgument("invalid_input", "userId must be a user id (usr_…)");
      for (const c of req.athletes ?? []) fromPublicId("athlete", c.athleteId);
      await rememberTenant(a.tenantID);
      return withTenant(await getOrm(), a, async (em) => {
        let linksEnded = 0;
        let codesCancelled = 0;
        let peopleSuspended = 0;
        for (const c of [...(req.athletes ?? [])].sort((p, q) =>
          p.athleteId.localeCompare(q.athleteId),
        )) {
          await lockAthlete(em, c.athleteId);
          const seq = c.seq ?? undefined;
          if (!(await staleLinkEvent(em, c.athleteId, req.userId, seq, "unlinked")))
            await recordLinkVersion(em, a.tenantID, c.athleteId, req.userId, seq, false);
          const x = await em.findOne(AthleteRow, { id: c.athleteId as never });
          if (!x) continue;
          const had = await em.findOne(GuardianRow, {
            athleteId: x.id as never,
            userId: req.userId as never,
          });
          const ended = await unlinkGuardian(em, a.tenantID, x, req.userId, a);
          codesCancelled += ended.codesCancelled;
          peopleSuspended += ended.peopleSuspended;
          if (had) linksEnded++;
        }
        await em.flush();
        // The hold: whatever child a live code of theirs was for, it no longer releases anyone.
        // The one cancel path (ACA-2769 d1b), the same identity's endAccess calls for every end
        // cause (endIssuedPickupCodes): one `pickup_code.cancelled` audit per code, ids only.
        const elsewhere = await cancelIssuedCodes(em, a.tenantID, req.userId, a);
        return { linksEnded, codesCancelled: codesCancelled + elsewhere, peopleSuspended };
      });
    }),
);

/** Upsert an athlete with their guardians and teams (people, the dev seed, tests). */
export const syncAthlete = api(
  { expose: false, auth: true, method: "POST", path: "/internal/safety/athletes" },
  async (req: SyncAthleteRequest): Promise<{ id: string }> =>
    guard(async () => {
      const a = tenantCaller();
      await rememberTenant(a.tenantID);
      return withTenant(await getOrm(), a, async (em) => {
        const x = await upsertAthlete(em, a.tenantID, req);
        return { id: x.id };
      });
    }),
);

export interface SyncStaffRequest {
  staffId: string;
  userId?: string | null;
  name: string;
  title: string;
  teamIds?: string[];
  office?: boolean;
}

/**
 * Upsert a staff member (the sync endpoint and `tenancy.staff-changed`). The caller has recorded
 * the tenant (`rememberTenant`) before opening `em`'s transaction.
 */
export async function applyStaff(em: Em, tenantId: string, req: SyncStaffRequest) {
  fromPublicId("staff", req.staffId);
  let s = await em.findOne(StaffRow, { id: req.staffId as never });
  if (!s)
    s = em.create(StaffRow, {
      id: req.staffId as never,
      tenantId: tenantId as never,
      userId: (req.userId ?? null) as never,
      name: req.name,
      title: req.title,
      teamIds: req.teamIds ?? [],
      assignmentBlocked: null,
      updatedAt: new Date(),
    });
  else
    Object.assign(s, {
      userId: req.userId === undefined ? s.userId : req.userId,
      name: req.name,
      title: req.title,
      teamIds: req.teamIds ?? s.teamIds,
      updatedAt: new Date(),
    });
  if (req.userId)
    await upsertDirectory(em, tenantId, req.userId, req.name, "staff", req.office ?? false);
  return s;
}

/** Upsert a staff member (name, title, teams, login). Interim / dev-seed feed. */
export const syncStaff = api(
  { expose: false, auth: true, method: "POST", path: "/internal/safety/staff" },
  async (req: SyncStaffRequest): Promise<{ id: string }> =>
    guard(async () => {
      const a = tenantCaller();
      await rememberTenant(a.tenantID);
      return withTenant(await getOrm(), a, async (em) => ({
        id: (await applyStaff(em, a.tenantID, req)).id,
      }));
    }),
);

/** A person's display name and kind (the directory messaging and rosters read). */
export const syncPerson = api(
  { expose: false, auth: true, method: "POST", path: "/internal/safety/people" },
  async (req: {
    userId: string;
    name: string;
    kind: string;
    office?: boolean;
  }): Promise<{ ok: boolean }> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("user", req.userId);
      if (!["staff", "guardian", "athlete"].includes(req.kind))
        throw coded.invalidArgument("safety_unknown_kind", "unknown kind");
      return withTenant(await getOrm(), a, async (em) => {
        await upsertDirectory(em, a.tenantID, req.userId, req.name, req.kind, req.office ?? false);
        return { ok: true };
      });
    }),
);

/**
 * Who is on the academy's safeguarding lead rota (user ids only) — community's release gate and
 * the people its child-safety notices go to. The same rota Settings → Safeguarding shows.
 */
export const dslRotaMembers = api(
  { expose: false, auth: true, method: "GET", path: "/internal/safety/dsl-rota" },
  async (): Promise<{ userIds: string[] }> =>
    guard(async () => {
      const a = tenantCaller();
      return withTenant(await getOrm(), a, async (em) => ({
        userIds: (await em.find(DslRow, {})).map((r) => r.userId as string),
      }));
    }),
);

// ACA-3090 (CTO ruling 2 Dec): the former `syncDslRota` (POST /internal/safety/dsl-rota) let any
// internal caller overwrite the rota with a list it sent — a second source, next to the grants, for
// who hears of child-safety concerns. It is gone. The rota is written only from iam's `dsl` grants
// (`syncRotaMember` / `checkRotaFor` in dsl-rota-check.ts, and `enrolInRota` for a caller whose own
// session grants make them a lead); dsl-rota-write-surface.test.ts keeps it that way.

// --- reads for other services ------------------------------------------------------------------------

export interface CareAthleteWire {
  id: string;
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  age: number;
  scopePath: string;
  photoUrl: string | null;
  status: string;
  athleteUserId: string | null;
  guardianUserIds: string[];
  teams: { teamId: string; teamName: string; teamPath: string }[];
  /** The guardian's medical-sharing consent (the on-duty coach may see the card). */
  medicalSharing: boolean;
}

export interface CarePersonWire {
  userId: string;
  name: string;
  kind: string;
  office: boolean;
  staffId: string | null;
  title: string | null;
  teamIds: string[];
}

export interface CareContextWire {
  athletes: CareAthleteWire[];
  people: CarePersonWire[];
}

/**
 * The care read model for other services (medical, messaging, documents): athletes with their
 * guardians and teams, and people with names. Tenant from the caller; at most 500 athletes.
 */
export const careContext = api(
  { expose: false, auth: true, method: "POST", path: "/internal/safety/care-context" },
  async (req: {
    athleteIds?: string[];
    teamIds?: string[];
    userIds?: string[];
    /** Every active athlete (console-wide contact lists). */
    allAthletes?: boolean;
    /** Athletes this user guards, plus their own athlete record (account data export). */
    guardedBy?: string;
    /** Every staff member in the directory. */
    allStaff?: boolean;
  }): Promise<CareContextWire> =>
    guard(async () => {
      const a = tenantCaller();
      return withTenant(await getOrm(), a, async (em) => {
        const ids = new Set(req.athleteIds ?? []);
        for (const id of ids) fromPublicId("athlete", id);
        if (req.guardedBy) {
          fromPublicId("user", req.guardedBy);
          for (const g of await em.find(GuardianRow, { userId: req.guardedBy as never }))
            ids.add(g.athleteId);
          for (const x of await em.find(AthleteRow, { athleteUserId: req.guardedBy as never }))
            if (ownLoginOf(x.athleteUserId, x.dateOfBirth)) ids.add(x.id);
        }
        if (req.teamIds?.length)
          for (const t of await em.find(AthleteTeamRow, {
            teamId: { $in: req.teamIds as never[] },
          }))
            ids.add(t.athleteId);
        let athletes: Athlete[];
        if (req.allAthletes)
          athletes = await em.find(
            AthleteRow,
            { status: { $ne: "archived" } },
            { limit: 500, orderBy: { firstName: "asc" } },
          );
        else athletes = [...(await athletesById(em, [...ids].slice(0, 500))).values()];
        const aIds = athletes.map((x) => x.id as string);
        const guardians = await guardiansOf(em, aIds);
        const teams = aIds.length
          ? await em.find(AthleteTeamRow, { athleteId: { $in: aIds as never[] } })
          : [];
        const consents = await consentEntries(em, aIds);
        const users = new Set(req.userIds ?? []);
        for (const g of guardians.values()) for (const u of g) users.add(u);
        // G-1: an own login stored while an academy allowed 8 is no contact under 13.
        const ownLogin = (x: Athlete) => ownLoginOf(x.athleteUserId, x.dateOfBirth);
        for (const x of athletes) {
          const own = ownLogin(x);
          if (own) users.add(own);
        }
        const dir = users.size
          ? await em.find(DirectoryRow, { userId: { $in: [...users] as never[] } })
          : [];
        const staffRows = req.allStaff
          ? await em.find(StaffRow, {})
          : users.size
            ? await em.find(StaffRow, { userId: { $in: [...users] as never[] } })
            : [];
        const extraDir = req.allStaff ? await em.find(DirectoryRow, { kind: "staff" }) : [];
        const people = new Map<string, CarePersonWire>();
        for (const d of [...dir, ...extraDir])
          people.set(d.userId, {
            userId: d.userId,
            name: d.name,
            kind: d.kind,
            office: d.office,
            staffId: null,
            title: null,
            teamIds: [],
          });
        for (const s of staffRows)
          if (s.userId)
            people.set(s.userId, {
              userId: s.userId,
              name: s.name,
              kind: "staff",
              office: people.get(s.userId)?.office ?? false,
              staffId: s.id,
              title: s.title,
              teamIds: [...s.teamIds],
            });
        return {
          athletes: athletes.map((x) => ({
            id: x.id,
            firstName: x.firstName,
            lastName: x.lastName,
            dateOfBirth: x.dateOfBirth,
            age: ageOf(x),
            scopePath: x.scopePath,
            // ACA-3954: other services name a child from here for their lists; never the photo.
            photoUrl: null,
            status: x.status,
            athleteUserId: ownLogin(x),
            guardianUserIds: guardians.get(x.id) ?? [],
            teams: teams
              .filter((t) => t.athleteId === x.id)
              .map((t) => ({
                teamId: t.teamId as string,
                teamName: t.teamName,
                teamPath: t.teamPath,
              })),
            // In force (R4, CTO ruling 28 Nov): an unattributed legacy tick past its grace is no.
            medicalSharing: consentInForce(
              "medical_sharing",
              consentSet(consents, x.id).medical_sharing,
            ),
          })),
          people: [...people.values()],
        };
      });
    }),
);

/**
 * C9: of these athletes in the caller's academy, the ones whose current Consent Centre decision
 * allows Academorix AI (opt-in: no decision = not allowed; from 18, only the athlete's own; a yes
 * to an older AI consent text is "ask again", not allowed, ACA-2125). The assistant asks before sending
 * any child's data; ids in, ids out, nothing else. A child also needs the first-use family consent
 * (owner decision of 27 Nov 2026; family-consent.ts): `familyConsentRequired` lists the asked
 * children held back for that reason alone, so a capability about one child can say why.
 */
export const aiConsents = api(
  { expose: false, auth: true, method: "POST", path: "/internal/safety/ai-consents" },
  async (req: {
    athleteIds: string[];
  }): Promise<{ allowed: string[]; familyConsentRequired: string[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const ids = [...new Set(req.athleteIds)].filter((id) => tryFromPublicId("athlete", id));
      if (ids.length > 500)
        throw coded.invalidArgument(
          "safety_500_athletes_per_call_at_most",
          "500 athletes per call at most",
        );
      if (!ids.length) return { allowed: [], familyConsentRequired: [] };
      return withTenant(await getOrm(), a, async (em) => {
        const [entries, kids, family] = await Promise.all([
          consentEntries(em, ids),
          athletesById(em, ids),
          familyConsentAllowed(em, ids),
        ]);
        // From 18 only the athlete's own decision counts (review R2): a guardian's "yes" lapses.
        // A yes to an older AI consent text is "ask again" (ACA-2125): not allowed until answered
        // again; nothing is deleted.
        const own = ids.filter((id) => {
          const x = kids.get(id);
          return !!x && consentGrantCurrent("ai", consentSet(entries, id, x).ai);
        });
        return {
          allowed: own.filter((id) => family.has(id)),
          familyConsentRequired: ids.filter((id) => kids.has(id) && !family.has(id)),
        };
      });
    }),
);

/**
 * The family access-log line for Academorix AI (plan ai-full-scope §11, ai-access.ts): the
 * assistant drafted from these children's data (`source`) for the caller. One line per child the
 * caller is not a guardian of (and not themself), deduplicated per member, child and source for
 * ten minutes; shown to the child's guardians and console staff in the access log. Only the
 * closed list of sources: there is no safeguarding or medical source (the AI never reads them).
 * Ids in, a count out. The member is the caller (their session), never a request field.
 */
export const recordAiAccess = api(
  { expose: false, auth: true, method: "POST", path: "/internal/safety/ai-access" },
  async (req: { athleteIds: string[]; source: string }): Promise<{ written: number }> =>
    guard(async () => {
      const a = tenantCaller();
      if (!isAiAccessSource(req.source))
        throw coded.invalidArgument("safety_unknown_source", "unknown source");
      const ids = [...new Set(req.athleteIds ?? [])].filter((id) => tryFromPublicId("athlete", id));
      if (ids.length > AI_ACCESS_MAX)
        throw coded.invalidArgument(
          "safety_athletes_per_call_at_most",
          `${AI_ACCESS_MAX} athletes per call at most`,
        );
      if (!ids.length) return { written: 0 };
      const source = req.source;
      const reason = aiAccessLine(source, await callerName(a));
      return withTenant(await getOrm(), a, async (em) => {
        const own = {
          childIds: await childIdsOf(em, a.userID),
          selfAthleteId: await selfAthleteOf(em, a.userID),
        };
        const known = await athletesById(em, aiAccessTargets(ids, own));
        const since = new Date(Date.now() - 10 * MIN);
        let written = 0;
        for (const x of known.values()) {
          const recent = await em.findOne(AccessRow, {
            actorUserId: a.userID as never,
            athleteId: x.id as never,
            resource: "ai_draft",
            reason,
            at: { $gt: since },
          });
          if (recent) continue;
          em.create(AccessRow, {
            id: newPublicId("accessLogEntry") as never,
            tenantId: a.tenantID as never,
            athleteId: x.id as never,
            actorUserId: a.userID as never,
            actorName: await callerName(a),
            actorRole: primaryRole(a),
            resource: "ai_draft",
            action: "view",
            at: new Date(),
            reason,
            eventId: null as never,
          });
          written++;
        }
        await em.flush();
        return { written };
      });
    }),
);

/**
 * The family access-log line for an owner's or admin's view of a team's match video (video-analysis,
 * `video.teamAccess.ownerAdminView`; video-access.ts): one line per child the caller is not a
 * guardian of (and not themself), deduplicated per member and child for ten minutes; shown to the
 * child's guardians and console staff in the access log. Ids in, a count out. The member is the
 * caller (their session), never a request field.
 */
export const recordVideoAccess = api(
  { expose: false, auth: true, method: "POST", path: "/internal/safety/video-access" },
  async (req: { athleteIds: string[] }): Promise<{ written: number }> =>
    guard(async () => {
      const a = tenantCaller();
      const ids = [...new Set(req.athleteIds ?? [])].filter((id) => tryFromPublicId("athlete", id));
      if (ids.length > VIDEO_ACCESS_MAX)
        throw coded.invalidArgument(
          "safety_athletes_per_call_at_most",
          `${VIDEO_ACCESS_MAX} athletes per call at most`,
        );
      if (!ids.length) return { written: 0 };
      const reason = videoAccessLine(await callerName(a));
      return withTenant(await getOrm(), a, async (em) => {
        const own = {
          childIds: await childIdsOf(em, a.userID),
          selfAthleteId: await selfAthleteOf(em, a.userID),
        };
        const known = await athletesById(em, aiAccessTargets(ids, own));
        const since = new Date(Date.now() - 10 * MIN);
        let written = 0;
        for (const x of known.values()) {
          const recent = await em.findOne(AccessRow, {
            actorUserId: a.userID as never,
            athleteId: x.id as never,
            resource: VIDEO_ACCESS_RESOURCE,
            reason,
            at: { $gt: since },
          });
          if (recent) continue;
          em.create(AccessRow, {
            id: newPublicId("accessLogEntry") as never,
            tenantId: a.tenantID as never,
            athleteId: x.id as never,
            actorUserId: a.userID as never,
            actorName: await callerName(a),
            actorRole: primaryRole(a),
            resource: VIDEO_ACCESS_RESOURCE,
            action: "view",
            at: new Date(),
            reason,
            eventId: null as never,
          });
          written++;
        }
        await em.flush();
        return { written };
      });
    }),
);

/**
 * The family access-log line for a staff member opening a child's document (ACA-3225, documents'
 * `openDocument`): one line for every open, since each open asked why, with the line the domain
 * builds from the closed list of reasons (`documentOpenLine`), never the note alone. Shown to the
 * child's guardians and console staff. None (`written: 0`) when the member is the child's guardian
 * or the child. A child this academy does not hold is not_found, so documents refuses the open
 * instead of showing an unlogged file. The member is the caller (their session), never a request
 * field.
 */
export const recordDocumentAccess = api(
  { expose: false, auth: true, method: "POST", path: "/internal/safety/document-access" },
  async (req: {
    athleteId: string;
    /** The document's type (`passport`, `medical_form` ...); its words lead the line. */
    documentType: string;
    reason: "checking_upload" | "family_asked" | "other";
    /** Kept only with "other": cleaned, capped and quoted after a fixed label. */
    note?: string | null;
  }): Promise<{ written: number }> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("athlete", req.athleteId);
      const refusal = checkDocumentOpen(req.reason, req.note);
      if (refusal) throw coded.invalidArgument("safety_unknown_reason", refusal);
      const line = documentOpenLine(req.reason, req.note, req.documentType);
      return withTenant(await getOrm(), a, async (em) => {
        const x = (await athletesById(em, [req.athleteId])).get(req.athleteId);
        if (!x) throw coded.notFound("safety_athlete_not_found", "athlete not found");
        const own = {
          childIds: await childIdsOf(em, a.userID),
          selfAthleteId: await selfAthleteOf(em, a.userID),
        };
        if (aiAccessTargets([x.id], own).length === 0) return { written: 0 };
        em.create(AccessRow, {
          id: newPublicId("accessLogEntry") as never,
          tenantId: a.tenantID as never,
          athleteId: x.id as never,
          actorUserId: a.userID as never,
          actorName: await callerName(a),
          actorRole: primaryRole(a),
          resource: DOCUMENT_OPEN_RESOURCE,
          action: "view",
          at: new Date(),
          reason: line,
          eventId: null as never,
        });
        await em.flush();
        return { written: 1 };
      });
    }),
);

/**
 * Auto stories (plan ai-full-scope §17, spec 055 "Media Consent"): of these athletes in the caller's
 * academy, the ones whose current photo consent is a yes. The assistant asks before a child is
 * tagged, named or shown in a story draft; ids in, ids out, nothing else.
 *
 * `declined` (ACA-867, CTO 2 Dec 2026): the ones whose latest photo decision is a "no", so Media
 * day reads Declined instead of waiting. Everyone in neither list has no answer in force (never
 * asked, or a yes that lapsed and must be asked again). Ids only, like `allowed`.
 */
export const photoConsents = api(
  { expose: false, auth: true, method: "POST", path: "/internal/safety/photo-consents" },
  async (req: { athleteIds: string[] }): Promise<{ allowed: string[]; declined: string[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const ids = [...new Set(req.athleteIds)].filter((id) => tryFromPublicId("athlete", id));
      if (ids.length > 500)
        throw coded.invalidArgument(
          "safety_500_athletes_per_call_at_most",
          "500 athletes per call at most",
        );
      if (!ids.length) return { allowed: [], declined: [] };
      return withTenant(await getOrm(), a, async (em) => {
        const entries = await consentEntries(em, ids);
        const policy = await unversionedPhotoPolicy(a.tenantID);
        const allowed = ids.filter((id) => photoInForce(entries, id, policy));
        const yes = new Set(allowed);
        return {
          allowed,
          declined: ids.filter((id) => {
            if (yes.has(id)) return false;
            const photo = consentSet(entries, id, undefined, policy).photo;
            return photo.at !== null && !photo.granted;
          }),
        };
      });
    }),
);

/**
 * Phase 5a (ADR 0041): of these athletes in the caller's academy, the ones video analysis may
 * identify and measure (`videoAnalysisGranted`: a current `video_analysis` yes plus a `video` yes,
 * or an adult athlete's own `video_analysis` yes; opt-in: no decision = not allowed). The
 * video-analysis service asks before an athlete can be identified in match video or receive a
 * measured number; ids in, ids out, nothing else.
 */
export const videoConsents = api(
  { expose: false, auth: true, method: "POST", path: "/internal/safety/video-consents" },
  async (req: { athleteIds: string[] }): Promise<{ allowed: string[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const ids = [...new Set(req.athleteIds)].filter((id) => tryFromPublicId("athlete", id));
      if (ids.length > 500)
        throw coded.invalidArgument(
          "safety_500_athletes_per_call_at_most",
          "500 athletes per call at most",
        );
      if (!ids.length) return { allowed: [] };
      return withTenant(await getOrm(), a, async (em) => {
        const entries = await consentEntries(em, ids);
        const athletes = await athletesById(em, ids);
        // A child also needs the first-use family consent (owner decision of 27 Nov 2026).
        const family = await familyConsentAllowed(em, ids);
        return {
          allowed: ids.filter((id) => {
            const x = athletes.get(id);
            return !!x && family.has(id) && videoAnalysisGranted(entries, id, ageOf(x) >= 18);
          }),
        };
      });
    }),
);

/**
 * The Vision home (ACA-2830, board VisionAddStream "Before your first stream"): of the caller's academy's athletes
 * (archived ones aside), how many video analysis may identify and measure, by the same rule as `videoConsents`.
 * Two counts and nothing else: no id, no name, no answer per athlete leaves this endpoint.
 */
export const videoAnalysisConsentCount = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/safety/video-analysis-consent-count",
  },
  async (): Promise<{ athletes: number; withConsent: number }> =>
    guard(async () => {
      const a = tenantCaller();
      return withTenant(await getOrm(), a, async (em) => {
        const rows = await em.find(
          AthleteRow,
          { status: { $ne: "archived" } },
          { fields: ["id"], limit: 20_000 },
        );
        const ids = rows.map((r) => r.id);
        let withConsent = 0;
        for (let i = 0; i < ids.length; i += 500) {
          const chunk = ids.slice(i, i + 500);
          const entries = await consentEntries(em, chunk);
          const athletes = await athletesById(em, chunk);
          const family = await familyConsentAllowed(em, chunk);
          withConsent += chunk.filter((id) => {
            const x = athletes.get(id);
            return !!x && family.has(id) && videoAnalysisGranted(entries, id, ageOf(x) >= 18);
          }).length;
        }
        return { athletes: ids.length, withConsent };
      });
    }),
);

/**
 * Venue cameras (ACA-2830): of these athletes in the caller's academy, the ones who may be in a camera
 * recording at all (`filmingGranted`: a child's current `video` yes from a guardian plus the first-use
 * family consent; an adult's own `video` or `video_analysis` yes). Facilities' automatic consent gate
 * arms a camera only when every checked-in athlete is in the answer. Ids in, ids out, nothing else;
 * an id of another academy is simply not found (RLS), so it is never allowed.
 */
export const filmingConsents = api(
  { expose: false, auth: true, method: "POST", path: "/internal/safety/filming-consents" },
  async (req: { athleteIds: string[] }): Promise<{ allowed: string[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const ids = [...new Set(req.athleteIds)].filter((id) => tryFromPublicId("athlete", id));
      if (ids.length > 500)
        throw coded.invalidArgument(
          "safety_500_athletes_per_call_at_most",
          "500 athletes per call at most",
        );
      if (!ids.length) return { allowed: [] };
      return withTenant(await getOrm(), a, async (em) => {
        const entries = await consentEntries(em, ids);
        const athletes = await athletesById(em, ids);
        // A child also needs the first-use family consent (owner decision of 27 Nov 2026).
        const family = await familyConsentAllowed(em, ids);
        return {
          allowed: ids.filter((id) => {
            const x = athletes.get(id);
            // The same family-consent rule as `videoConsents` (it answers for adults as the family rule says).
            return !!x && family.has(id) && filmingGranted(entries, id, ageOf(x) >= 18);
          }),
        };
      });
    }),
);

/**
 * Skills challenges (video.skillsChallenges): of these athletes in the caller's academy, the ones
 * whose first name may appear on a team leaderboard other families see (a current
 * `leaderboard_name` yes; opt-in). The video-analysis service asks only while the academy shows
 * names; ids in, ids out, nothing else.
 */
export const leaderboardConsents = api(
  { expose: false, auth: true, method: "POST", path: "/internal/safety/leaderboard-consents" },
  async (req: { athleteIds: string[] }): Promise<{ allowed: string[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const ids = [...new Set(req.athleteIds)].filter((id) => tryFromPublicId("athlete", id));
      if (ids.length > 500)
        throw coded.invalidArgument(
          "safety_500_athletes_per_call_at_most",
          "500 athletes per call at most",
        );
      if (!ids.length) return { allowed: [] };
      return withTenant(await getOrm(), a, async (em) => {
        const entries = await consentEntries(em, ids);
        return { allowed: ids.filter((id) => leaderboardNameGranted(entries, id)) };
      });
    }),
);

/**
 * Skills challenges (video.skillsChallenges): of these athletes in the caller's academy, the ones
 * who may record attempts, be scored and appear on a team leaderboard (`skillsChallengesGranted`:
 * a current `skills_challenges` yes plus a `video` yes, or an adult athlete's own
 * `skills_challenges` yes; opt-in). The video-analysis service asks when an attempt starts, before
 * it is scored and on every leaderboard read; ids in, ids out, nothing else.
 */
export const skillsConsents = api(
  { expose: false, auth: true, method: "POST", path: "/internal/safety/skills-consents" },
  async (req: { athleteIds: string[] }): Promise<{ allowed: string[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const ids = [...new Set(req.athleteIds)].filter((id) => tryFromPublicId("athlete", id));
      if (ids.length > 500)
        throw coded.invalidArgument(
          "safety_500_athletes_per_call_at_most",
          "500 athletes per call at most",
        );
      if (!ids.length) return { allowed: [] };
      return withTenant(await getOrm(), a, async (em) => {
        const entries = await consentEntries(em, ids);
        const athletes = await athletesById(em, ids);
        // A child also needs the first-use family consent (owner decision of 27 Nov 2026).
        const family = await familyConsentAllowed(em, ids);
        return {
          allowed: ids.filter((id) => {
            const x = athletes.get(id);
            return !!x && family.has(id) && skillsChallengesGranted(entries, id, ageOf(x) >= 18);
          }),
        };
      });
    }),
);

/** The caller's relationships (guardian of, self athlete, staff record, coached teams). */
/**
 * The Consent Centre's current photo, video, marketing and (ACA-3163) community video answers for
 * every athlete in the caller's academy (community's backfill and 15-minute re-read, the website's pictures;
 * `consent-changed` keeps them current). ACA-2584 (D-A): the resolved answer in force, exactly as
 * the Consent Centre reads and announces it (`latestMediaConsents`), ordered by
 * (`decisionsThrough`, `resolvedAt`). Marketing is what lets a child appear on the academy's public
 * social channels (spec 055 CD-22). Ids, kinds, answers and times only.
 */
export const mediaConsents = api(
  { expose: false, auth: true, method: "GET", path: "/internal/safety/media-consents" },
  async (): Promise<{
    decisions: MediaConsentDecision[];
  }> =>
    guard(async () => {
      const a = tenantCaller();
      const policy = await unversionedPhotoPolicy(a.tenantID);
      return withTenant(await getOrm(), a, async (em) => ({
        decisions: await latestMediaConsents(em, policy),
      }));
    }),
);

export const relations = api(
  { expose: false, auth: true, method: "GET", path: "/internal/safety/relations" },
  async (): Promise<{
    childIds: string[];
    selfAthleteId: string | null;
    staffId: string | null;
    coachedTeamIds: string[];
  }> =>
    guard(async () => {
      const a = tenantCaller();
      return withTenant(await getOrm(), a, async (em) => {
        const teams = await em.find(AthleteTeamRow, {});
        const coached = new Set<string>();
        for (const t of teams) if (coachesTeam(a, t.teamId, t.teamPath)) coached.add(t.teamId);
        return {
          childIds: [...(await childIdsOf(em, a.userID))],
          selfAthleteId: await selfAthleteOf(em, a.userID),
          staffId: (await staffOfUser(em, a.userID))?.id ?? null,
          coachedTeamIds: [...coached],
        };
      });
    }),
);

export interface RatioCheckResult {
  ok: boolean;
  blocksStart: boolean;
  requiredStaff: number;
  shortBy: number;
  ratioLabel: string;
  message: string;
}

/**
 * The ratio check scheduling asks before a session is started or planned: the tenant's rules,
 * the youngest athlete's rule when birth dates are known, else the team's age group.
 */
export const ratioCheck = api(
  { expose: false, auth: true, method: "POST", path: "/internal/safety/ratio-check" },
  async (req: {
    ageGroup: string | null;
    staffCount: number;
    athleteIds: string[];
  }): Promise<RatioCheckResult> =>
    guard(async () => {
      const a = tenantCaller();
      return withTenant(await getOrm(), a, async (em) => {
        const s = await loadSettings(em, a.tenantID);
        const kids = await athletesById(em, req.athleteIds);
        const dobs = req.athleteIds
          .map((id) => kids.get(id)?.dateOfBirth)
          .filter((d): d is string => !!d);
        const r = checkRatio(
          { ageGroup: req.ageGroup },
          req.staffCount,
          dobs.length === req.athleteIds.length
            ? dobs.map((dateOfBirth) => ({ dateOfBirth }))
            : req.athleteIds.length,
          s.ratioRules,
        );
        return {
          ok: r.ok,
          blocksStart: r.blocksStart,
          requiredStaff: r.requiredStaff,
          shortBy: r.shortBy,
          ratioLabel: r.ratioLabel,
          message: r.message,
        };
      });
    }),
);

/**
 * Which staff may be assigned today: required credentials valid + verified, and, when the academy
 * set `staff.officialPhoto.missing` to `block`, an approved official photo (tenancy). The same
 * credentials for everyone: staff under 18 and volunteers pass this gate exactly as staff
 * (ACA-1372, `requiredCredentialsFor` has no exemption). `canLead`: may be the adult in charge of
 * a session (18 or over and not a volunteer, `staff_standing`); scheduling refuses a session whose
 * staff would all answer no.
 */
export const staffClearance = api(
  { expose: false, auth: true, method: "POST", path: "/internal/safety/staff-clearance" },
  async (req: {
    staffIds: string[];
  }): Promise<{
    staff: { staffId: string; ok: boolean; blockedReason: string | null; canLead: boolean }[];
  }> =>
    guard(async () => {
      const a = tenantCaller();
      const day = today();
      const out = await withTenant(await getOrm(), a, async (em) => {
        const creds = await credentialsOf(em, req.staffIds);
        const names = new Map(
          (await em.find(StaffRow, { id: { $in: req.staffIds as never[] } })).map((s) => [
            s.id as string,
            s.name,
          ]),
        );
        const standing = await standingsOf(em, req.staffIds);
        return req.staffIds.map((id) => {
          const s = standing.get(id);
          const check = checkStaffAssignment(creds, id, day, requiredCredentialsFor(s));
          const name = names.get(id) ?? "This coach";
          return {
            id,
            name,
            ok: check.ok,
            reason: assignmentBlockedMessage(name, check),
            canLead: canBeInCharge(s, day),
          };
        });
      });
      // Staff official photos (2026-11-14): in `block` mode a staff member without an approved
      // photo isn't cleared either. Fails closed: no answer from tenancy, no assignment.
      const photos = req.staffIds.length
        ? await tenancy.staffPhotoClearance({ staffIds: req.staffIds })
        : { mode: "warn" as const, missingStaffIds: [] };
      const missing = new Set(photos.mode === "block" ? photos.missingStaffIds : []);
      return {
        staff: out.map((s) => {
          const reasons = [s.reason, missing.has(s.id) ? photoBlockedMessage(s.name) : null];
          const blocked = reasons.filter((r): r is string => !!r);
          return {
            staffId: s.id,
            ok: s.ok && !missing.has(s.id),
            blockedReason: blocked.length ? blocked.join("; ") : null,
            canLead: s.canLead,
          };
        }),
      };
    }),
);

/** Most people one `staffCover` call answers about (the workforce board asks in batches of this size). */
export const STAFF_COVER_MAX = 500;

export interface StaffCoverWire {
  userId: string;
  /** A first-aid credential that is verified and in date (valid or expiring). */
  firstAid: boolean;
  /** On the academy's safeguarding lead rota. */
  safeguardingLead: boolean;
  /** Credentials that are expiring or expired: kind, status word and date only. */
  lapsing: { kind: CredentialKind; status: "expiring" | "expired"; expiresOn: string }[];
}

/**
 * Cover facts about people by USER id, for the Workforce insight board (W13, ACA-1358): a valid first-aid credential, a place on
 * the safeguarding lead rota, and which credentials are about to lapse. Words, booleans and dates only: never a reference, an
 * issuer, a document or a name. A user who is not on the staff directory answers false and nothing lapsing, never an error; a
 * user of another academy is not on this one's directory (RLS), so answers the same.
 */
export const staffCover = api(
  { expose: false, auth: true, method: "POST", path: "/internal/safety/staff-cover" },
  async (req: { userIds: string[] }): Promise<{ staff: StaffCoverWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const ids = [...new Set(req.userIds ?? [])];
      if (ids.length > STAFF_COVER_MAX)
        throw coded.invalidArgument(
          "safety_staff_cover_at_most",
          `ask about at most ${STAFF_COVER_MAX} people at a time`,
        );
      for (const id of ids) fromPublicId("user", id);
      return withTenant(await getOrm(), a, async (em) => {
        const people = ids.length
          ? await em.find(StaffRow, { userId: { $in: ids as never[] } })
          : [];
        const staffOf = new Map(people.map((s) => [s.userId as string, s.id as string]));
        const creds = await credentialsOf(em, [...staffOf.values()]);
        const dsl = new Set(
          (ids.length ? await em.find(DslRow, { userId: { $in: ids as never[] } }) : []).map(
            (r) => r.userId as string,
          ),
        );
        const day = today();
        return {
          staff: ids.map((userId) => {
            const staffId = staffOf.get(userId);
            const latest = staffId
              ? latestCredentials(creds, staffId)
              : new Map<CredentialKind, never>();
            const status = (kind: CredentialKind) => credentialStatus(latest.get(kind), day);
            const aid = status("first_aid");
            return {
              userId,
              firstAid: aid === "valid" || aid === "expiring",
              safeguardingLead: dsl.has(userId),
              lapsing: CREDENTIAL_KINDS.flatMap((kind) => {
                const st = status(kind);
                const c = latest.get(kind);
                return c && (st === "expiring" || st === "expired")
                  ? [{ kind, status: st, expiresOn: c.expiresOn }]
                  : [];
              }),
            };
          }),
        };
      });
    }),
);

/**
 * Credential status words per staff member, for the staff list's hover card (tenancy `adminStaff`).
 * One query for all the ids. Words only (valid / expiring / expired / missing / unverified): never an
 * issuer, a reference, a date or a document. The caller (tenancy) has already checked who may see the list.
 */
export const staffCredentialStatus = api(
  { expose: false, auth: true, method: "POST", path: "/internal/safety/staff-credential-status" },
  async (req: {
    staffIds: string[];
  }): Promise<{ staff: { staffId: string; credentials: { kind: string; status: string }[] }[] }> =>
    guard(async () => {
      const a = tenantCaller();
      return withTenant(await getOrm(), a, async (em) => {
        const creds = await credentialsOf(em, req.staffIds);
        const day = today();
        return {
          staff: req.staffIds.map((staffId) => {
            const latest = latestCredentials(creds, staffId as never);
            return {
              staffId,
              credentials: CREDENTIAL_KINDS.map((kind) => ({
                kind,
                status: credentialStatus(latest.get(kind), day),
              })),
            };
          }),
        };
      });
    }),
);

// --- people's events ------------------------------------------------------------------------------------

/** Handler of `safety-athletes` (exported for tests: `encore test` doesn't deliver Pub/Sub). */
export async function onAthleteRegistered(msg: AthleteRegisteredV1): Promise<void> {
  await rememberTenant(msg.tenantId);
  await withTenant(await getOrm(), { tenantID: msg.tenantId }, async (em) => {
    // Add-only: a pending guardian is absent here until they claim, and a late / redelivered event
    // must not unlink one guardian-linked already added. Removal arrives as guardian-linked "unlinked".
    await upsertAthlete(
      em,
      msg.tenantId,
      {
        athleteId: msg.athleteId,
        scopePath: msg.scopePath,
        firstName: msg.athlete.firstName,
        lastName: msg.athlete.lastName,
        dateOfBirth: msg.athlete.dateOfBirth,
        guardians: msg.guardians.map((g) => ({ userId: g.userId, isPrimary: g.isPrimary })),
      },
      { addGuardiansOnly: true },
    );
  });
}

export async function onGuardianLinked(msg: GuardianLinkedV1): Promise<void> {
  await withTenant(await getOrm(), { tenantID: msg.tenantId }, async (em) => {
    await lockAthlete(em, msg.athleteId);
    // ACA-2769: Pub/Sub has no order. An event older than (or the same as) one already applied is
    // ignored, so a stale "linked" can't re-link a removed guardian or un-revoke their pickup row.
    if (await staleLinkEvent(em, msg.athleteId, msg.userId, msg.seq, msg.kind)) return;
    // Recorded even before the athlete arrives: athlete-registered (add-only) then skips them.
    await recordLinkVersion(
      em,
      msg.tenantId,
      msg.athleteId,
      msg.userId,
      msg.seq,
      msg.kind === "linked",
    );
    const x = await em.findOne(AthleteRow, { id: msg.athleteId as never });
    if (!x) return; // the athlete arrives with athlete-registered; its guardians come with it
    if (msg.kind === "linked") await linkGuardian(em, msg.tenantId, x, msg.userId, false, null);
    else await unlinkGuardian(em, msg.tenantId, x, msg.userId);
  });
}

export async function onEnrollmentChanged(msg: EnrollmentChangedV1): Promise<void> {
  await withTenant(await getOrm(), { tenantID: msg.tenantId }, async (em) => {
    if (!(await em.findOne(AthleteRow, { id: msg.athleteId as never }))) return;
    if (msg.kind === "started")
      await upsertTeam(em, msg.tenantId, msg.athleteId, msg.teamId, "", msg.scopePath);
    else {
      const t = await em.findOne(AthleteTeamRow, {
        athleteId: msg.athleteId as never,
        teamId: msg.teamId as never,
      });
      if (t) em.remove(t);
    }
  });
}

/** Medical's status change carries the alert flag only (the card never leaves medical). */
export async function onMedicalStatus(msg: MedicalStatusChangedV1): Promise<void> {
  await withTenant(await getOrm(), { tenantID: msg.tenantId }, async (em) => {
    const x = await em.findOne(AthleteRow, { id: msg.athleteId as never });
    if (x) x.medicalAlert = msg.hasAlert;
  });
}

/**
 * Each medical opening lands in the family's "who viewed" log (ACA-3500): medical publishes one
 * line per opening and has already sealed `record.viewed` on the chain, so a line with another
 * reason is kept even minutes after the last one; only a repeat of the same line is dropped.
 */
export async function onMedicalAccessed(msg: MedicalAccessedV1): Promise<void> {
  await withTenant(await getOrm(), { tenantID: msg.tenantId }, async (em) => {
    const x = await em.findOne(AthleteRow, { id: msg.athleteId as never });
    if (!x) return;
    await recordMedicalAccess(
      em,
      { userId: msg.actorUserId, name: msg.actorName, role: msg.actorRole },
      msg.tenantId,
      x,
      msg.reason,
      msg.eventId,
    );
  });
}

export const _athletes = new Subscription(athleteRegistered, "safety-athletes", {
  handler: onAthleteRegistered,
});
export const _guardians = new Subscription(guardianLinked, "safety-guardians", {
  handler: onGuardianLinked,
});
export const _enrollments = new Subscription(enrollmentChanged, "safety-enrollments", {
  handler: onEnrollmentChanged,
});
export const _medicalStatus = new Subscription(medicalStatusChanged, "safety-medical-status", {
  handler: onMedicalStatus,
});
export const _medicalAccess = new Subscription(medicalAccessed, "safety-medical-access", {
  handler: onMedicalAccessed,
});

// --- credential expiry cron ------------------------------------------------------------------------------

const REMINDER_DAYS = [30, 14, 7, 0];

export async function knownTenants(): Promise<string[]> {
  const orm = await getOrm();
  // guard-queries: global known_tenants lists every academy (ids only); each academy is then read inside withTenant.
  const rows = await orm.em
    .fork()
    .getConnection()
    .execute<{ tenant_id: string }[]>("SELECT tenant_id::text AS tenant_id FROM known_tenants");
  return rows.map((r) => toPublicId("tenant", r.tenant_id));
}

/** One tenant: reminders at 30 / 14 / 7 / 0 days (once each) and assignment blocking. */
export async function runCredentialsFor(
  tenantId: string,
  day = today(),
): Promise<{ reminders: number; blocked: number }> {
  const intents: Parameters<typeof notify>[0][number][] = [];
  const blockedNow: { staffId: string; name: string; userId: string | null; message: string }[] =
    [];
  const r = await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const staff = await em.find(StaffRow, {});
    const creds = await credentialsOf(
      em,
      staff.map((s) => s.id),
    );
    const rows = staff.length
      ? await em.find(CredentialRow, { staffId: { $in: staff.map((s) => s.id) as never[] } })
      : [];
    let reminders = 0;
    for (const s of staff) {
      // Latest per kind only: an old, superseded certificate never nags.
      const latest = new Map<string, (typeof rows)[number]>();
      for (const c of rows.filter((x) => x.staffId === s.id)) {
        const cur = latest.get(c.kind);
        if (!cur || c.expiresOn > cur.expiresOn) latest.set(c.kind, c);
      }
      for (const c of latest.values()) {
        const days = Math.round((Date.parse(c.expiresOn) - Date.parse(day)) / 86_400_000);
        if (days < 0) continue;
        const due = [...REMINDER_DAYS].sort((x, y) => x - y).find((d) => days <= d);
        if (due === undefined || c.remindedDays.includes(due) || !s.userId) continue;
        c.remindedDays = [...c.remindedDays, due];
        reminders++;
        const label = CREDENTIAL_LABELS[c.kind as CredentialKind] ?? c.kind;
        intents.push({
          category: "account",
          kind: "access_changed",
          dedupeKey: `credential_expiry:${c.id}:${due}`,
          recipientUserId: s.userId,
          athleteId: null,
          title: due === 0 ? `${label} expires today` : `${label} expires in ${due} days`,
          body: `Renew your ${label.toLowerCase()} so you can keep working with athletes.`,
          createdAt: new Date().toISOString(),
          data: { summary: `${label} expires on ${c.expiresOn}` },
        } as never);
      }
      const check = checkStaffAssignment(creds, s.id, day);
      const message = assignmentBlockedMessage(s.name, check);
      if (message && s.assignmentBlocked !== message)
        blockedNow.push({ staffId: s.id, name: s.name, userId: s.userId ?? null, message });
      s.assignmentBlocked = message;
    }
    return { reminders, blocked: blockedNow.length };
  });
  for (const b of blockedNow) {
    await publishAlert(tenantId, {
      kind: "assignment_blocked",
      refId: b.staffId,
      dedupeKey: `assignment_blocked:${b.staffId}:${day}`,
      athleteId: null,
      eventId: null,
      staffId: b.staffId,
      severity: null,
      recipientUserIds: b.userId ? [b.userId] : [],
    });
    await recordSystemAudit(tenantId, "Credential expiry", {
      action: "credential.expired",
      scopePath: "",
      target: { type: "credential", id: b.staffId, label: b.name },
      reason: b.message,
      dedupeKey: `credential.expired:${b.staffId}:${day}`,
    });
  }
  if (intents.length) await notifyAs(tenantId, intents);
  return r;
}

/** Notifications take the tenant from AuthData; a cron has none, so it speaks as the system. */
async function notifyAs(tenantId: string, intents: Parameters<typeof notify>[0]) {
  try {
    await notifications.emitIntents(
      {
        intents: intents.map((i) => ({
          ...i,
          athleteId: i.athleteId ?? null,
          data: i.data as never,
        })),
      },
      { authData: authAs({ tenantID: tenantId, name: "Safety" }) },
    );
  } catch (e) {
    warn("safety: credential reminders not handed off", {
      error: e instanceof Error ? e.message : String(e),
    });
  }
}

export const runCredentialExpiry = api(
  { expose: false, method: "POST", path: "/internal/safety/credential-expiry/run" },
  async (req: {
    day?: string;
  }): Promise<{ tenants: number; reminders: number; blocked: number }> => {
    const out = { tenants: 0, reminders: 0, blocked: 0 };
    for (const t of await knownTenants())
      try {
        const r = await runCredentialsFor(t, req.day);
        out.tenants++;
        out.reminders += r.reminders;
        out.blocked += r.blocked;
      } catch (e) {
        error("credential expiry failed for a tenant", {
          tenant: t,
          error: e instanceof Error ? e.message : "unknown",
        });
      }
    return out;
  },
);

export const credentialExpiryDaily = api(
  { expose: false, method: "POST", path: "/internal/safety/credential-expiry/daily" },
  async (): Promise<{ tenants: number; reminders: number; blocked: number }> =>
    runCredentialExpiry({}),
);
