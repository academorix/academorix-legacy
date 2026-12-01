import {
  CONSENT_KINDS,
  checkEnrollment,
  DEFAULT_COMMUNICATION,
  isIsoDate,
  normalizeGuardianOrder,
  type AthleteStatus,
  type CommunicationPrefs,
  type Relationship,
  type SquadRole,
} from "@academorix/domain";
import { createHash } from "node:crypto";

import { DeadlockException } from "@mikro-orm/core";
import { warn } from "encore.dev/log";
import { fromPublicId, newPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import type { AcademorixPermission } from "@academorix/iam";
import { normalizeEmail } from "@academorix/identity";
import type { EntityManager } from "@mikro-orm/postgresql";
import { identity, safety, tenancy } from "~encore/clients";
import { coded } from "../../lib/errors";

import type { AuthData } from "../../lib/auth-data";
import { authAs } from "../../lib/synthetic-auth";
import { can } from "../../lib/authz";
import { announce, recordChange } from "../../lib/realtime/changes";
import { recordChanged } from "../../platform/live/events";
import {
  AthleteHandoverRow,
  AthleteRow,
  EnrollmentRow,
  AthleteConsentRow,
  GuardianLinkRow,
  GuardianRow,
  TeamRefRow,
  TenantRootRow,
  type Athlete,
  type EnrollmentEntity,
  type AthleteConsentEntity,
  type GuardianLinkEntity,
  type TeamRef,
} from "./entities";
import {
  athleteRegistered,
  athleteUpdated,
  enrollmentChanged,
  guardianLinked,
  type AthleteRegisteredV1,
} from "./events";
import { latestLegacy, linkLegacyRows } from "./consent-legacy-rows";
import { mirrorGranted } from "./consent-mirror";
import { isGuardianEndCause } from "./guardian-return-rule";
import { getOrm } from "./orm";
import { selfLoginOf } from "./self-access";
import { eligibilityFor, today } from "./views";
import { callerName } from "./caller-name";

/*
 * Write building blocks shared by the endpoints, the CSV import and the CRM flows (accepting
 * a registration or an offer places a child through the same code as the console's create
 * flow). Everything that talks to another service (identity for accounts, tenancy for the
 * root node) runs before the transaction; everything else runs inside one.
 */

export interface Actor {
  userId: string | null;
  name: string;
}
/** The person who acted, named per request from identity (AuthData carries ids only, ACA-2952). */
export const actorOf = async (a: AuthData): Promise<Actor> => ({
  userId: a.userID,
  name: await callerName(a),
});

export interface ScopeRef {
  scopeId: string;
  path: string;
}

// --- scope ---------------------------------------------------------------------------------

const covers = (grant: string, path: string) => path === grant || path.startsWith(`${grant}.`);

/**
 * Where a row with no team lands: the tenant root when the caller holds a grant there, else
 * the caller's own top node (so they keep seeing what they created). The root is cached in
 * `tenant_roots` (also fed by `scope-changed`). With `permission`, only nodes where the caller
 * holds it count: a branch manager with an unrelated root grant (the DSL rota) lands on their
 * branch, not on the root they can't write to.
 */
export async function homeScope(
  a: AuthData & { tenantID: string },
  permission?: AcademorixPermission,
): Promise<ScopeRef> {
  const covered = (path: string) => a.grantedPaths.some((g) => covers(g, path));
  const orm = await getOrm();
  const cached = await withTenant(orm, a, (em) =>
    em.findOne(TenantRootRow, { tenantId: a.tenantID as never }),
  );
  const cachedRef = cached ? { scopeId: cached.scopeId, path: cached.path } : null;
  if (cachedRef && covered(cachedRef.path) && (!permission || can(a, permission, cachedRef.path)))
    return cachedRef;
  const snap = await tenancy.context();
  const root = snap.scopes.find((n) => n.parentId === null);
  if (root) await rememberRoot(a.tenantID, root.id, root.path);
  const candidates = [
    ...(root ? [{ scopeId: root.id, path: root.path }] : []),
    ...snap.scopes
      .filter((n) => a.grantedPaths.includes(n.path))
      .sort((x, y) => x.path.split(".").length - y.path.split(".").length)
      .map((n) => ({ scopeId: n.id, path: n.path })),
  ].filter((c) => covered(c.path));
  // Without a node that carries the permission, keep the old choice: the caller's own check
  // then answers permission_denied rather than "no scope".
  const pick =
    candidates.find((c) => !permission || can(a, permission, c.path)) ?? candidates[0] ?? cachedRef;
  if (pick) return pick;
  throw coded.failedPrecondition(
    "people_no_scope_to_place_this_record",
    "no scope to place this record in",
  );
}

/** The root for system writes (the public registration link). */
export async function tenantRoot(tenantId: string): Promise<ScopeRef | null> {
  const orm = await getOrm();
  const r = await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.findOne(TenantRootRow, { tenantId: tenantId as never }),
  );
  return r ? { scopeId: r.scopeId, path: r.path } : null;
}

export async function rememberRoot(tenantId: string, scopeId: string, path: string) {
  const orm = await getOrm();
  await withTenant(orm, { tenantID: tenantId }, async (em) => {
    await em.execute(
      `INSERT INTO tenant_roots (tenant_id, scope_id, path, updated_at) VALUES (?, ?, ?, now())
       ON CONFLICT (tenant_id) DO UPDATE SET scope_id = EXCLUDED.scope_id, path = EXCLUDED.path, updated_at = now()`,
      [fromPublicId("tenant", tenantId), fromPublicId("scope", scopeId), path],
    );
  });
}

/** The branch scope an athlete belongs to once placed on `team`. */
export const branchScopeOf = (t: TeamRef): ScopeRef => ({
  scopeId: t.branchScopeId,
  path: t.branchPath,
});

// --- guardians ------------------------------------------------------------------------------

export interface GuardianInput {
  relationship: Relationship;
  /**
   * Who asked for the link (spec 052): `staff` typed the address (it must be claimed through an
   * invite), `family` asked for it themselves (registration / offer: a verified address confirms
   * it). Default `staff`.
   */
  via?: "staff" | "family";
  isPrimary?: boolean;
  custodyNote?: string | null;
  /** The academy's custody record: false = no parental authority (ACA-2776). Default true. */
  parentalAuthority?: boolean;
  canPickUp?: boolean;
  communication?: CommunicationPrefs;
}

export type GuardianIdentityInput =
  | { userId: string }
  | { firstName: string; lastName: string; email: string; phone?: string | null };

export interface ResolvedGuardian {
  userId: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string | null;
  /** A brand-new contact record in this academy. */
  isNew: boolean;
}

/**
 * An existing guardian of this academy (by user id), or a new one by email — the identity
 * account with that email is reused, else created passwordless (magic link / passkey).
 */
export async function resolveGuardian(
  tenantID: string,
  g: GuardianIdentityInput,
): Promise<ResolvedGuardian> {
  const orm = await getOrm();
  if ("userId" in g) {
    fromPublicId("user", g.userId);
    const row = await withTenant(orm, { tenantID }, (em) =>
      em.findOne(GuardianRow, { userId: g.userId as never }),
    );
    if (!row) throw coded.notFound("people_guardian_not_found", "guardian not found");
    return {
      userId: row.userId,
      firstName: row.firstName,
      lastName: row.lastName,
      email: row.email,
      phone: row.phone ?? null,
      isNew: false,
    };
  }
  const email = g.email.trim().toLowerCase();
  const { userId } = await identity.createUser({
    email,
    name: `${g.firstName.trim()} ${g.lastName.trim()}`,
    password: null,
    givenName: g.firstName.trim(),
    familyName: g.lastName.trim(),
    // Staff typed this address: it proves nothing until the invitee verifies it.
    verified: false,
  });
  const existing = await withTenant(orm, { tenantID }, (em) =>
    em.findOne(GuardianRow, { userId: userId as never }),
  );
  return {
    userId,
    firstName: g.firstName.trim(),
    lastName: g.lastName.trim(),
    email,
    phone: g.phone?.trim() || null,
    isNew: !existing,
  };
}

/**
 * The address key of a return hold (ACA-2769 c1, migration 33): SHA-256 of the academy's id and
 * the normalised address, so the same address gives a different key in every academy and the key
 * is never the address itself. Set only on a hold opened by an account deletion.
 */
export function returnHoldAddressKey(tenantId: string, email: string): string {
  return createHash("sha256")
    .update(`${fromPublicId("tenant", tenantId)}:${normalizeEmail(email)}`)
    .digest("hex");
}

/**
 * ACA-2769 c1 (SAFEGUARDING, CTO ruling 1 Dec 2026): a guardian who deleted their account and comes
 * back as a NEW account with the same address (after the erase, the old account no longer holds
 * it) is the same person to the academy. When this academy holds an open return of a deleted
 * account with the same address key, the new account gets an open hold too (the earlier end's time
 * and category, `account_deleted`), before any link of theirs is written: migration 32's trigger then
 * keeps every link pending and their invite waits for staff to confirm the return. A person who
 * already has a hold here (open, or closed by a confirmed return) keeps it as it is.
 */
export async function carryReturnHoldByAddress(
  em: EntityManager,
  tenantId: string,
  userId: string,
  email: string | null,
): Promise<void> {
  if (!email) return;
  const userUuid = fromPublicId("user", userId);
  await em.execute(
    `INSERT INTO guardian_return_holds (tenant_id, user_id, ended_at, end_cause, ended_by)
     SELECT h.tenant_id, ?::uuid, h.ended_at, h.end_cause, NULL
       FROM guardian_return_holds h
      WHERE h.tenant_id = ?::uuid AND h.address_key = ? AND h.cleared_at IS NULL
        AND h.user_id <> ?::uuid
      ORDER BY h.ended_at DESC
      LIMIT 1
     ON CONFLICT (tenant_id, user_id) DO NOTHING`,
    [userUuid, fromPublicId("tenant", tenantId), returnHoldAddressKey(tenantId, email), userUuid],
  );
}

/**
 * Upsert the academy's contact record for a guardian. One writer per guardian at a time (an
 * advisory lock held to the end of the transaction): two imports of the same family, or a slow
 * first attempt and its resume, would otherwise both find nothing and both insert.
 */
export async function saveGuardian(em: EntityManager, tenantId: string, g: ResolvedGuardian) {
  const now = new Date();
  await em.execute("select pg_advisory_xact_lock(hashtextextended(?, 0))", [
    `guardian:${tenantId}:${g.userId}`,
  ]);
  await carryReturnHoldByAddress(em, tenantId, g.userId, g.email);
  const row = await em.findOne(GuardianRow, { userId: g.userId as never });
  if (row) {
    row.firstName = g.firstName;
    row.lastName = g.lastName;
    row.email = g.email;
    if (g.phone) row.phone = g.phone;
    row.updatedAt = now;
    return row;
  }
  return em.create(GuardianRow, {
    tenantId: tenantId as never,
    userId: g.userId as never,
    firstName: g.firstName,
    lastName: g.lastName,
    email: g.email,
    phone: g.phone,
    createdAt: now,
    updatedAt: now,
  });
}

/**
 * The link's frozen consent columns (ACA-2584): people no longer records a consent on a guardian
 * link (the Consent Centre is the one store, read here through the mirror). A new link starts with
 * every kind undecided; an existing link keeps its history untouched.
 */
export function consentsFrom(prev?: GuardianLinkEntity) {
  const consents: Record<string, boolean> = { ...prev?.consents };
  const consentLog: Record<
    string,
    { by: string | null; at: string | null; byName?: string | null }
  > = { ...prev?.consentLog };
  for (const k of CONSENT_KINDS) {
    if (consents[k] === undefined) consents[k] = false;
    if (!consentLog[k]) consentLog[k] = { by: null, at: null };
  }
  return { consents, consentLog };
}

/** Link (or relink) a guardian and renumber the athlete's contact order. */
export async function linkGuardian(
  em: EntityManager,
  tenantId: string,
  athleteId: string,
  g: ResolvedGuardian,
  input: GuardianInput & { order?: number },
): Promise<GuardianLinkEntity> {
  await saveGuardian(em, tenantId, g);
  const now = new Date();
  const links = await em.find(GuardianLinkRow, { athleteId: athleteId as never });
  let link = links.find((l) => l.userId === g.userId);
  const { consents, consentLog } = consentsFrom(link);
  if (!link) {
    // ACA-2775: an athlete who took over at 18 decides who sees their record; a guardian added
    // afterwards starts `former` (no access) until the athlete shares with them.
    const handedOver = await em.findOne(AthleteHandoverRow, {
      athleteId: toPublicId("athlete", fromPublicId("athlete", athleteId)),
      stage: "handed_over",
    });
    const status = handedOver ? "former" : await newLinkStatus(em, g.userId, input.via ?? "staff");
    link = em.create(GuardianLinkRow, {
      tenantId: tenantId as never,
      athleteId: athleteId as never,
      userId: g.userId as never,
      relationship: input.relationship,
      isPrimary: !!input.isPrimary,
      order: links.length + 1,
      consents,
      consentLog,
      custodyNote: input.custodyNote ?? null,
      parentalAuthority: input.parentalAuthority ?? true,
      canPickUp: input.canPickUp ?? true,
      communication: toComm(input.communication ?? DEFAULT_COMMUNICATION),
      status,
      shared: [],
      createdAt: now,
      updatedAt: now,
    });
    links.push(link);
  } else {
    // ACA-2769 b1: re-linking a guardian whose access here ended starts the link over as a new
    // one would (no access until claimed); while their return is held, the trigger of migration
    // 32 keeps it `pending_claim` whatever this picks, and the invite waits for staff.
    if (link.status === "ended")
      link.status = await newLinkStatus(em, g.userId, input.via ?? "staff");
    link.relationship = input.relationship;
    if (input.isPrimary !== undefined) link.isPrimary = input.isPrimary;
    if (input.custodyNote !== undefined) link.custodyNote = input.custodyNote;
    if (input.parentalAuthority !== undefined) link.parentalAuthority = input.parentalAuthority;
    if (input.canPickUp !== undefined) link.canPickUp = input.canPickUp;
    if (input.communication) link.communication = toComm(input.communication);
    link.updatedAt = now;
  }
  if (input.isPrimary) for (const l of links) if (l.userId !== g.userId) l.isPrimary = false;
  renumber(links, input.order ? { userId: g.userId, toOrder: input.order } : undefined);
  return link;
}

export type LinkStatus =
  | "pending_claim"
  | "pending_confirmation"
  | "active"
  | "suspended"
  | "former"
  | "ended";

/**
 * A new link's status (spec 052). A guardian who already holds an active link here is a known,
 * claimed family: a sibling is active at once. Otherwise a staff-typed address waits for the
 * invite to be claimed, and the family's own request waits for a verified address.
 */
export async function newLinkStatus(
  em: EntityManager,
  userId: string,
  via: "staff" | "family",
): Promise<LinkStatus> {
  const claimed = await em.count(GuardianLinkRow, { userId: userId as never, status: "active" });
  if (claimed > 0) return "active";
  return via === "family" ? "pending_confirmation" : "pending_claim";
}

/** The athlete's guardians whose link grants access (the only ones events may carry). */
export async function activeGuardiansOf(
  tenantId: string,
  athleteId: string,
): Promise<{ userId: string; isPrimary: boolean }[]> {
  const links = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.find(
      GuardianLinkRow,
      { athleteId: athleteId as never, status: "active" },
      { orderBy: { order: "asc" } },
    ),
  );
  return links.map((l) => ({ userId: l.userId as string, isPrimary: l.isPrimary }));
}

export const toComm = (c: CommunicationPrefs) => ({
  channels: [...c.channels] as string[],
  language: c.language as string,
});

/** Apply `normalizeGuardianOrder` to the managed rows. */
export function renumber(
  links: GuardianLinkEntity[],
  move?: { userId: string; toOrder: number },
): void {
  const plan = normalizeGuardianOrder(
    links.map((l) => ({ userId: l.userId as never, order: l.order, isPrimary: !!l.isPrimary })),
    move,
  );
  for (const p of plan) {
    const l = links.find((x) => x.userId === p.userId)!;
    l.order = p.order;
    l.isPrimary = p.isPrimary;
  }
}

// --- enrollment -----------------------------------------------------------------------------

export interface EnrollInput {
  squadRole?: SquadRole;
  jerseyNumber?: number | null;
  startedOn?: string;
  ageOverride?: boolean;
  transferId?: string | null;
  attributes?: Record<string, number | string | boolean>;
  attributeSetVersion?: number;
}

/** Serialise enrollments on one team (capacity + jersey checks see each other). */
export async function lockTeam(em: EntityManager, teamId: string): Promise<TeamRef> {
  await em.execute(
    "SELECT 1 FROM team_refs WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid AND id = ? FOR UPDATE",
    [fromPublicId("team", teamId)],
  );
  const t = await em.findOne(TeamRefRow, { id: teamId as never }, { filters: { scope: false } });
  if (!t) throw coded.notFound("people_team_not_found", "team not found");
  return t;
}

export async function activeOnTeam(em: EntityManager, teamId: string) {
  return em.find(
    EnrollmentRow,
    { teamId: teamId as never, endedOn: null },
    { filters: { scope: false } },
  );
}

/**
 * Why the athlete can't join the team (capacity, duplicate, jersey, archived, age), or null.
 * An age miss with `ageOverride` passes only for callers holding `athletes.override_age` on
 * the team; anyone else asking for the override gets permission_denied.
 */
export async function enrollmentBlocker(
  em: EntityManager,
  a: AuthData,
  athlete: Pick<Athlete, "id" | "firstName" | "status" | "dateOfBirth">,
  team: TeamRef,
  input: EnrollInput,
): Promise<{ why: string | null; ageFail: string | null }> {
  const teamActive = await activeOnTeam(em, team.id);
  const athleteActive = athlete.id
    ? await em.find(
        EnrollmentRow,
        { athleteId: athlete.id as never, endedOn: null },
        { filters: { scope: false } },
      )
    : [];
  const why = checkEnrollment({
    athlete: { firstName: athlete.firstName, status: athlete.status as AthleteStatus },
    team: {
      id: team.id as never,
      name: team.name,
      status: team.status as "active" | "archived",
      capacity: team.capacity,
    },
    season: { name: team.seasonName, status: team.seasonStatus as never },
    teamEnrollments: teamActive.map((e) => ({
      athleteId: e.athleteId as never,
      jerseyNumber: e.jerseyNumber ?? null,
    })),
    athleteEnrollments: athleteActive.map((e) => ({ teamId: e.teamId as never })),
    jerseyNumber: input.jerseyNumber ?? null,
  });
  const age = eligibilityFor(athlete, team, []).checks.find(
    (c) => c.key === "age" && c.state === "fail",
  );
  if (why) return { why, ageFail: age?.detail ?? null };
  if (!age) return { why: null, ageFail: null };
  if (!input.ageOverride)
    return { why: `${athlete.firstName}: ${age.detail}`, ageFail: age.detail };
  if (!can(a, "athletes.override_age", team.scopePath))
    throw coded.permissionDenied(
      "people_only_owner_or_admin",
      "only the owner or an admin can enroll outside the age group",
    );
  return { why: null, ageFail: age.detail };
}

/** Create the enrollment row (checks done by the caller). Moves an unplaced athlete to the team's branch. */
export async function createEnrollment(
  em: EntityManager,
  tenantId: string,
  athlete: Athlete,
  team: TeamRef,
  input: EnrollInput,
  by: Actor,
  hadActive: boolean,
): Promise<EnrollmentEntity> {
  const now = new Date();
  const startedOn = input.startedOn ?? today(now);
  if (!isIsoDate(startedOn))
    throw coded.invalidArgument(
      "people_startedon_must_be_yyyy_mm_dd",
      "startedOn must be YYYY-MM-DD",
    );
  const e = em.create(EnrollmentRow, {
    id: newPublicId("enrollment"),
    tenantId: tenantId as never,
    scopeId: team.scopeId as never,
    scopePath: team.scopePath,
    athleteId: athlete.id as never,
    teamId: team.id as never,
    seasonId: team.seasonId as never,
    sportKey: team.sportKey,
    squadRole: input.squadRole ?? "player",
    jerseyNumber: input.jerseyNumber ?? null,
    startedOn,
    endedOn: null,
    endReason: null,
    transferId: (input.transferId ?? null) as never,
    attributeSetVersion: input.attributeSetVersion ?? 1,
    attributes: input.attributes ?? {},
    createdBy: (by.userId ?? null) as never,
    createdAt: now,
    updatedAt: now,
  });
  if (!hadActive) {
    athlete.scopeId = team.branchScopeId as never;
    athlete.scopePath = team.branchPath;
    athlete.updatedAt = now;
  }
  return e;
}

// --- after-commit side effects ----------------------------------------------------------------

export async function publishEnrollment(
  tenantId: string,
  e: EnrollmentEntity,
  kind: "started" | "ended",
): Promise<void> {
  const athlete = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.findOne(AthleteRow, { id: e.athleteId as never }, { filters: { scope: false } }),
  );
  await enrollmentChanged.publish({
    version: 1,
    dedupeKey: `enrollment.${kind}:${e.id}`,
    tenantId,
    scopePath: e.scopePath,
    kind,
    enrollmentId: e.id,
    athleteId: e.athleteId,
    teamId: e.teamId,
    seasonId: e.seasonId,
    sportKey: e.sportKey,
    on: kind === "started" ? e.startedOn : (e.endedOn ?? today()),
    endReason: e.endReason ?? null,
    transferId: (e.transferId as string | null) ?? null,
    occurredAt: new Date().toISOString(),
    athlete: athlete
      ? {
          firstName: athlete.firstName,
          lastName: athlete.lastName,
          dateOfBirth: athlete.dateOfBirth,
        }
      : null,
    jerseyNumber: e.jerseyNumber ?? null,
    squadRole: e.squadRole,
  });
  await announce(
    recordChanged.publish(
      recordChange(
        tenantId,
        e.scopePath,
        "enrollment",
        e.id,
        kind === "started" ? "create" : "update",
      ),
    ),
  );
  // A first placement or a branch transfer moves the athlete's scope path (snapshot field).
  await publishAthleteUpdated(tenantId, e.athleteId as string);
}

/** `athlete-updated` with the athlete's current facts (after-commit; redelivery-safe). */
/** Live: the athlete's rows (guardians, documents, invites, clearance) refresh (ids only). */
export function liveAthlete(
  tenantId: string,
  athlete: { id: string; scopePath: string },
): Promise<void> {
  return announce(
    recordChanged.publish(
      recordChange(tenantId, athlete.scopePath, "athlete", athlete.id, "update"),
    ),
  );
}

/**
 * The snapshot's `photoConsent` (ACA-2584): the Consent Centre's photo answer, from the mirror. A
 * paper form on file counts (the ruling makes paper count as on file); a migrated staff-recorded
 * yes counts as the Consent Centre reads it when it is mirrored. The mirror holds the answer IN
 * FORCE as safety resolved it (re-ask and grace, ACA-1883, R5): a migrated staff yes or an
 * unversioned photo yes past its grace reads false here (`mirrorGranted`), so development's cards
 * and avatars follow; the facts sweep republishes when the grace ends.
 *
 * Until an academy's old decisions are handed over (`consent-legacy-export.ts`, minutes after the
 * deploy) an athlete with no mirrored answer is read from the frozen links exactly as the hand-over
 * will keep them (D5: `linkLegacyRows` + `latestLegacy`, as `consentSummary` reads them), and only
 * a guardian's OWN standing yes counts: a staff-recorded yes or a tick nobody's name was recorded
 * with is never in force for development before safety resolved it.
 */
export function snapshotPhotoConsent(
  photo: Pick<AthleteConsentEntity, "granted" | "inForceUntil"> | null,
  links: readonly Pick<
    GuardianLinkEntity,
    "athleteId" | "userId" | "consents" | "consentLog" | "createdAt"
  >[],
  now: Date = new Date(),
  /** The athlete's date of birth: a legacy row from after their 18th birthday never counts (r8). */
  dateOfBirth: string | null = null,
): boolean {
  if (photo) return mirrorGranted(photo, now);
  const standing = latestLegacy(
    links.flatMap((l) =>
      linkLegacyRows({
        athleteId: l.athleteId,
        userId: l.userId,
        guardianName: "",
        consents: l.consents,
        consentLog: l.consentLog,
        linkedAt: l.createdAt.toISOString(),
      }),
    ),
    () => dateOfBirth,
  ).find((r) => r.kind === "photo");
  return standing?.granted === true && standing.basis === "person";
}

export async function publishAthleteUpdated(tenantId: string, athleteId: string): Promise<void> {
  const facts = await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    // Every writer of the snapshot's data (the athlete row, a guardian link) bumps
    // `athletes.facts_seq` under the athlete's row lock (DB triggers, migration 17). FOR SHARE
    // waits for an uncommitted writer and then blocks new ones until we commit, so the seq and
    // the data below belong to one committed state: ordering is commit order, not a clock.
    const seqRows = (await em.execute(
      `SELECT facts_seq::text AS seq FROM athletes WHERE id = ? FOR SHARE`,
      [fromPublicId("athlete", athleteId)],
    )) as { seq: string }[];
    if (seqRows.length === 0) return null;
    const x = await em.findOne(
      AthleteRow,
      { id: athleteId as never },
      { filters: { scope: false } },
    );
    if (!x) return null;
    const links = await em.find(GuardianLinkRow, { athleteId: athleteId as never });
    const photo = await em.findOne(AthleteConsentRow, { athleteId, kind: "photo" });
    return {
      x,
      sourceSeq: Number(seqRows[0]!.seq),
      photoConsent: snapshotPhotoConsent(photo, links, new Date(), x.dateOfBirth),
    };
  });
  if (!facts) return;
  const { x, photoConsent, sourceSeq } = facts;
  await athleteUpdated.publish({
    version: 1,
    dedupeKey: `athlete.updated:${x.id}:${sourceSeq}`,
    tenantId,
    athleteId: x.id,
    scopePath: x.scopePath,
    firstName: x.firstName,
    lastName: x.lastName,
    dateOfBirth: x.dateOfBirth,
    gender: x.gender,
    photoConsent,
    selfUserId: selfLoginOf(x),
    status: x.status,
    sourceSeq,
    occurredAt: new Date().toISOString(),
  });
  // Only after Pub/Sub accepted it: until then `facts_seq > facts_published_seq` stays true and
  // the sweep republishes. Moving the published seq alone doesn't raise the facts seq (trigger).
  await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute(
      `UPDATE athletes SET facts_published_seq = ? WHERE id = ? AND facts_published_seq < ?`,
      [sourceSeq, fromPublicId("athlete", x.id), sourceSeq],
    ),
  );
}

/**
 * Take the athlete rows' locks in one global order (uuid ascending) before writing their guardian
 * links: a link write locks its athlete row (the facts_seq trigger), so a writer touching several
 * athletes (decline of a multi-child invite) and the bulk scope rebase would otherwise deadlock.
 */
export async function lockAthletesInOrder(
  em: EntityManager,
  athleteIds: readonly string[],
): Promise<void> {
  if (athleteIds.length === 0) return;
  await em.execute(
    `SELECT id FROM athletes WHERE id IN (${athleteIds.map(() => "?::uuid").join(", ")}) ORDER BY id FOR UPDATE`,
    athleteIds.map((id) => fromPublicId("athlete", id)),
  );
}

/** Run a write once more when Postgres picked it as a deadlock victim (SQLSTATE 40P01). */
export async function retryOnDeadlock<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof DeadlockException) return fn();
    throw e;
  }
}

/**
 * Tenants with athletes whose snapshot is owed (ids only, oldest first), found through the partial
 * index by `athletes_owing_facts_tenants()` (migration 18): no marker table to keep in step.
 */
/**
 * ACA-1883: turn off mirrored yeses whose in-force time passed (`athlete_consents_lapse`), up to
 * `limit`; each raises its athlete's facts seq, so the owed-facts pass republishes the snapshot.
 */
export async function lapseMirroredConsents(limit: number): Promise<number> {
  const rows = await withGlobal(await getOrm(), (em) =>
    em.execute<{ athlete_consents_lapse: number }[]>(`SELECT athlete_consents_lapse(?::int)`, [
      limit,
    ]),
  );
  return Number(rows[0]?.athlete_consents_lapse ?? 0);
}

export async function tenantsOwingFacts(limit: number): Promise<string[]> {
  const rows = await withGlobal(await getOrm(), (em) =>
    em.execute<{ athletes_owing_facts_tenants: string }[]>(
      `SELECT athletes_owing_facts_tenants(?::int)`,
      [limit],
    ),
  );
  return rows.map((r) => toPublicId("tenant", r.athletes_owing_facts_tenants) as string);
}

/**
 * Athletes of one tenant whose snapshot is owed (a committed change nobody published yet: a
 * crash or a failing step between commit and publish, a half-done scope rebase), oldest first,
 * leaving out `skip` (ids that failed earlier in this run, so one bad row can't starve the rest).
 */
export async function athletesOwingFacts(
  tenantId: string,
  limit: number,
  skip: readonly string[] = [],
): Promise<string[]> {
  return withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const rows = await em.execute<{ id: string }[]>(
      `SELECT id FROM athletes WHERE facts_seq > facts_published_seq
          AND NOT (id = ANY(?::uuid[])) ORDER BY updated_at LIMIT ?`,
      [`{${skip.map((id) => fromPublicId("athlete", id)).join(",")}}`, limit],
    );
    return rows.map((r) => toPublicId("athlete", r.id) as string);
  });
}

/**
 * When the person's return to the academy was last confirmed (ACA-2769 b1): the time they accepted
 * a staff-confirmed invite (`guardian_return_holds.cleared_at`), or null when no return was ever
 * held or the hold is open. identity lets a family return through only when this is later than the
 * membership's end, so an old readmission never covers a later removal.
 */
export async function readmittedAtOf(tenantId: string, userId: string): Promise<string | null> {
  const rows = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute<{ cleared_at: Date | null }[]>(
      `SELECT cleared_at FROM guardian_return_holds WHERE tenant_id = ?::uuid AND user_id = ?::uuid`,
      [fromPublicId("tenant", tenantId), fromPublicId("user", userId)],
    ),
  );
  const at = rows[0]?.cleared_at;
  return at ? new Date(at).toISOString() : null;
}

/**
 * Whether the person's return to the caller's academy is held (ACA-2769 b1v): an open
 * `guardian_return_holds` row, read inside the caller's tenant (RLS). For the paths that would
 * bring a held person back other than as a guardian (an own login), which refuse them.
 */
export async function returnHeldIn(em: EntityManager, userId: string): Promise<boolean> {
  const rows = await em.execute<{ n: number }[]>(
    `SELECT 1 AS n FROM guardian_return_holds
      WHERE tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
        AND user_id = ?::uuid AND cleared_at IS NULL`,
    [fromPublicId("user", userId)],
  );
  return rows.length > 0;
}

/**
 * Open the person's return hold in the academy (ACA-2769 b1) from identity's record of the end,
 * when people did not open it at the removal, and put every link of theirs that could grant back to
 * `pending_claim`. An open hold is left as it is. ACA-2769: safety hears it at once, for those
 * children and the whole academy: no code the person issued releases a child any more.
 */
export async function holdReturn(
  tenantId: string,
  userId: string,
  end: { endedAt: string | null; endCause: string | null },
): Promise<void> {
  const cause = isGuardianEndCause(end.endCause) ? end.endCause : "removed";
  const held = await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const tenantUuid = fromPublicId("tenant", tenantId);
    const userUuid = fromPublicId("user", userId);
    await em.execute(
      `INSERT INTO guardian_return_holds (tenant_id, user_id, ended_at, end_cause, ended_by)
       VALUES (?::uuid, ?::uuid, COALESCE(?::timestamptz, now()), ?, NULL)
       ON CONFLICT (tenant_id, user_id) DO UPDATE
         SET ended_at = EXCLUDED.ended_at, end_cause = EXCLUDED.end_cause, ended_by = NULL,
             cleared_at = NULL, cleared_by = NULL
       WHERE guardian_return_holds.cleared_at IS NOT NULL`,
      [tenantUuid, userUuid, end.endedAt, cause],
    );
    const moved = await em.execute<{ athlete_id: string }[]>(
      `UPDATE guardian_links SET status = 'pending_claim', updated_at = now()
        WHERE tenant_id = ?::uuid AND user_id = ?::uuid
          AND status IN ('active', 'pending_confirmation')
        RETURNING athlete_id::text AS athlete_id`,
      [tenantUuid, userUuid],
    );
    const ids = moved.map((r) => toPublicId("athlete", r.athlete_id));
    const seqs = await factsSeqs(em, ids);
    return ids.map((athleteId) => ({ athleteId, seq: seqs.get(athleteId) ?? null }));
  });
  // The hold opened (or stood): the person's live codes stop releasing anyone. Fail-soft here:
  // verifyPickup's own issuer check (people's answer) refuses them meanwhile.
  await endGuardianPickupInSafety(
    tenantId,
    userId,
    held,
    authAs({ tenantID: tenantId, name: "Return hold" }),
  ).catch((e: unknown) =>
    warn("holdReturn: safety pickup end failed", {
      error: e instanceof Error ? e.constructor.name : "error",
    }),
  );
}

/**
 * Family membership (identity, synchronous) + `guardian-linked` (iam grants the role, safety and
 * scheduling follow). Only an `active` link (spec 052) — or a `pending_confirmation` one whose
 * address is now verified, which becomes active here — grants anything; `pending_claim` and
 * `suspended` links publish nothing. `childCount` counts active links only. Returns false when
 * nothing was granted.
 */
export async function afterGuardianLinked(
  tenantId: string,
  athleteId: string,
  userId: string,
  kind: "linked" | "unlinked",
): Promise<boolean> {
  const orm = await getOrm();
  if (kind === "linked") {
    const link = await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.findOne(GuardianLinkRow, { athleteId: athleteId as never, userId: userId as never }),
    ).catch(() => null);
    if (!link || (link.status !== "active" && link.status !== "pending_confirmation")) return false;
    // ACA-2769 b1: a guardian whose access here ended comes back only through a staff-confirmed
    // invite they accepted (the hold's `cleared_at`); identity refuses any other family return.
    const readmittedAt = await readmittedAtOf(tenantId, userId);
    // An unverified address gets no access: the membership stays pending and nothing is
    // published until identity.email-verified re-runs this (subscriptions.ts).
    const m = await identity
      .addMembership({ userId, tenantId, personas: ["family"], readmittedAt })
      .catch(() => undefined);
    // Held: the person's access ended before people knew (a removal from before migration 32, or
    // one whose people step failed). Hold their return now, so this link and every other one of
    // theirs waits for an invite staff confirm, and grant nothing.
    if (m?.heldByAcademy) {
      await holdReturn(tenantId, userId, { endedAt: m.endedAt, endCause: m.endCause });
      return false;
    }
    // Fail closed: continue only on a confirmed active membership.
    if (!m?.active) return false;
    if (link.status === "pending_confirmation")
      await withTenant(orm, { tenantID: tenantId }, (em) =>
        em.nativeUpdate(
          GuardianLinkRow,
          {
            athleteId: athleteId as never,
            userId: userId as never,
            status: "pending_confirmation",
          },
          { status: "active", updatedAt: new Date() },
        ),
      );
  }
  const { active, any } = await withTenant(orm, { tenantID: tenantId }, async (em) => ({
    active: await em.count(GuardianLinkRow, { userId: userId as never, status: "active" }),
    any: await em.count(GuardianLinkRow, { userId: userId as never }),
  }));
  // An invitee with no child left: drop the pending membership so verifying admits no one.
  if (kind === "unlinked" && any === 0)
    await identity.removePendingMembership({ userId, tenantId }).catch(() => undefined);
  // ACA-2769: the athlete's facts_seq and the link's status read as one committed state (FOR SHARE
  // waits for an uncommitted link writer). Followers apply only a newer seq per child and guardian.
  // An "unlinked" whose link is active again by now is superseded: the re-link publishes the
  // current state itself, so this one is not sent (it would carry the re-link's seq).
  const snap = await linkSnapshot(tenantId, athleteId, userId);
  if (kind === "unlinked" && snap?.status === "active") return true;
  await guardianLinked.publish({
    version: 1,
    dedupeKey: `guardian.${kind}:${athleteId}:${userId}:${Date.now()}`,
    tenantId,
    athleteId,
    userId,
    kind,
    childCount: active,
    ...(snap ? { seq: snap.seq } : {}),
    occurredAt: new Date().toISOString(),
  });
  return true;
}

/**
 * The athlete's `facts_seq` and one guardian's link status, read together under the athlete's
 * row share lock (ACA-2769): the seq a `guardian-linked` event carries. Null when the athlete is
 * not found. Ids only.
 */
async function linkSnapshot(
  tenantId: string,
  athleteId: string,
  userId: string,
): Promise<{ seq: number; status: string | null } | null> {
  const rows = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
    em.execute<{ seq: string; status: string | null }[]>(
      `SELECT a.facts_seq::text AS seq, gl.status
         FROM athletes a
         LEFT JOIN guardian_links gl ON gl.athlete_id = a.id AND gl.user_id = ?::uuid
        WHERE a.id = ?::uuid
        FOR SHARE OF a`,
      [fromPublicId("user", userId), fromPublicId("athlete", athleteId)],
    ),
  ).catch(() => []);
  const r = rows[0];
  return r ? { seq: Number(r.seq), status: r.status } : null;
}

/**
 * Tell safety at once that the person's guardian links ended or their return hold opened
 * (ACA-2769, SAFEGUARDING), without waiting for `guardian-linked`: safety drops each child's
 * guardian row, cancels their live codes, suspends the people they added, and cancels every live
 * code they issued anywhere in the academy. Ids and seqs only.
 *
 * @param tenantId - the academy.
 * @param userId - the person (`usr_…`).
 * @param athletes - the children whose link just ended, each with the seq of the end.
 * @param authData - who acts (omit inside a request: the caller's AuthData travels).
 * @returns safety's counts.
 */
export async function endGuardianPickupInSafety(
  tenantId: string,
  userId: string,
  athletes: { athleteId: string; seq: number | null }[],
  authData?: AuthData,
): Promise<{ linksEnded: number; codesCancelled: number; peopleSuspended: number }> {
  return safety.endGuardianPickup({ userId, athletes }, authData ? { authData } : undefined);
}

/** The athletes' `facts_seq` now (inside the writer's transaction: the seq of its write). */
export async function factsSeqs(
  em: EntityManager,
  athleteIds: readonly string[],
): Promise<Map<string, number>> {
  if (athleteIds.length === 0) return new Map();
  const rows = await em.execute<{ id: string; seq: string }[]>(
    `SELECT id::text AS id, facts_seq::text AS seq FROM athletes
      WHERE id IN (${athleteIds.map(() => "?::uuid").join(", ")})`,
    athleteIds.map((id) => fromPublicId("athlete", id)),
  );
  return new Map(rows.map((r) => [toPublicId("athlete", r.id), Number(r.seq)]));
}

export async function publishRegistered(
  msg: Omit<AthleteRegisteredV1, "version" | "dedupeKey" | "occurredAt">,
): Promise<void> {
  await athleteRegistered.publish({
    version: 1,
    dedupeKey: `athlete.registered:${msg.athleteId}:${msg.enrollment?.enrollmentId ?? "none"}`,
    occurredAt: new Date().toISOString(),
    ...msg,
  });
}

/** A new athlete row (not yet flushed). */
export function newAthleteRow(
  em: EntityManager,
  tenantId: string,
  scope: ScopeRef,
  p: {
    firstName: string;
    lastName: string;
    dateOfBirth: string;
    gender: string;
    medicalNotes?: string | null;
    payerUserId?: string | null;
  },
  by: Actor,
): Athlete {
  const now = new Date();
  return em.create(AthleteRow, {
    id: newPublicId("athlete"),
    tenantId: tenantId as never,
    scopeId: scope.scopeId as never,
    scopePath: scope.path,
    firstName: p.firstName.trim(),
    lastName: p.lastName.trim(),
    dateOfBirth: p.dateOfBirth,
    gender: p.gender,
    photoUrl: null,
    status: "active",
    personId: null,
    medicalNotes: p.medicalNotes ?? null,
    userId: null,
    payerUserId: (p.payerUserId ?? null) as never,
    createdBy: (by.userId ?? null) as never,
    createdAt: now,
    updatedAt: now,
  });
}

/** Name + DOB duplicate within the tenant. */
export async function duplicateOf(
  em: EntityManager,
  p: { firstName: string; lastName: string; dateOfBirth: string },
): Promise<Athlete | null> {
  const rows = await em.find(
    AthleteRow,
    { dateOfBirth: p.dateOfBirth },
    { filters: { scope: false } },
  );
  const k = (s: string) => s.trim().toLowerCase();
  return (
    rows.find((r) => k(r.firstName) === k(p.firstName) && k(r.lastName) === k(p.lastName)) ?? null
  );
}
