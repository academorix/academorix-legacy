import {
  CONSENT_KINDS,
  checkEnrollment,
  DEFAULT_COMMUNICATION,
  isIsoDate,
  normalizeGuardianOrder,
  type AthleteStatus,
  type CommunicationPrefs,
  type ConsentKind,
  type Relationship,
  type SquadRole,
} from "@academorix/domain";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { APIError } from "encore.dev/api";
import { identity, tenancy } from "~encore/clients";

import type { AuthData } from "../lib/auth-data";
import { can } from "../lib/authz";
import {
  AthleteRow,
  EnrollmentRow,
  GuardianLinkRow,
  GuardianRow,
  TeamRefRow,
  TenantRootRow,
  type Athlete,
  type EnrollmentEntity,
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
import { getOrm } from "./orm";
import { eligibilityFor, today } from "./views";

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
export const actorOf = (a: AuthData): Actor => ({ userId: a.userID, name: a.displayName });

export interface ScopeRef {
  scopeId: string;
  path: string;
}

// --- scope ---------------------------------------------------------------------------------

const covers = (grant: string, path: string) => path === grant || path.startsWith(`${grant}.`);

/**
 * Where a row with no team lands: the tenant root when the caller holds a grant there, else
 * the caller's own top node (so they keep seeing what they created). The root is cached in
 * `tenant_roots` (also fed by `scope-changed`).
 */
export async function homeScope(a: AuthData & { tenantID: string }): Promise<ScopeRef> {
  const orm = await getOrm();
  const cached = await withTenant(orm, a, (em) =>
    em.findOne(TenantRootRow, { tenantId: a.tenantID as never }),
  );
  if (cached && a.grantedPaths.some((g) => covers(g, cached.path)))
    return { scopeId: cached.scopeId, path: cached.path };
  const snap = await tenancy.context();
  const root = snap.scopes.find((n) => n.parentId === null);
  if (root) await rememberRoot(a.tenantID, root.id, root.path);
  if (root && a.grantedPaths.some((g) => covers(g, root.path)))
    return { scopeId: root.id, path: root.path };
  const mine = snap.scopes
    .filter((n) => a.grantedPaths.includes(n.path))
    .sort((x, y) => x.path.split(".").length - y.path.split(".").length)[0];
  if (mine) return { scopeId: mine.id, path: mine.path };
  if (cached) return { scopeId: cached.scopeId, path: cached.path };
  throw APIError.failedPrecondition("no scope to place this record in");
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
  isPrimary?: boolean;
  consents?: Partial<Record<ConsentKind, boolean>>;
  custodyNote?: string | null;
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
    if (!row) throw APIError.notFound("guardian not found");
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

/** Upsert the academy's contact record for a guardian. */
export async function saveGuardian(em: EntityManager, tenantId: string, g: ResolvedGuardian) {
  const now = new Date();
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

export function consentsFrom(
  input: Partial<Record<ConsentKind, boolean>> | undefined,
  recorder: Actor,
  prev?: GuardianLinkEntity,
) {
  const at = new Date().toISOString();
  const consents: Record<string, boolean> = { ...prev?.consents };
  const consentLog: Record<
    string,
    { by: string | null; at: string | null; byName?: string | null }
  > = { ...prev?.consentLog };
  for (const k of CONSENT_KINDS) {
    if (consents[k] === undefined) consents[k] = false;
    if (!consentLog[k]) consentLog[k] = { by: null, at: null };
    const v = input?.[k];
    if (v !== undefined && (v !== consents[k] || !consentLog[k]!.at)) {
      consents[k] = v;
      consentLog[k] = { by: recorder.userId, at, byName: recorder.name };
    }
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
  recorder: Actor,
): Promise<GuardianLinkEntity> {
  await saveGuardian(em, tenantId, g);
  const now = new Date();
  const links = await em.find(GuardianLinkRow, { athleteId: athleteId as never });
  let link = links.find((l) => l.userId === g.userId);
  const { consents, consentLog } = consentsFrom(input.consents, recorder, link);
  if (!link) {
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
      canPickUp: input.canPickUp ?? true,
      communication: toComm(input.communication ?? DEFAULT_COMMUNICATION),
      createdAt: now,
      updatedAt: now,
    });
    links.push(link);
  } else {
    link.relationship = input.relationship;
    if (input.isPrimary !== undefined) link.isPrimary = input.isPrimary;
    if (input.custodyNote !== undefined) link.custodyNote = input.custodyNote;
    if (input.canPickUp !== undefined) link.canPickUp = input.canPickUp;
    if (input.communication) link.communication = toComm(input.communication);
    link.consents = consents;
    link.consentLog = consentLog;
    link.updatedAt = now;
  }
  if (input.isPrimary) for (const l of links) if (l.userId !== g.userId) l.isPrimary = false;
  renumber(links, input.order ? { userId: g.userId, toOrder: input.order } : undefined);
  return link;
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
  if (!t) throw APIError.notFound("team not found");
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
    throw APIError.permissionDenied("only the owner or an admin can enroll outside the age group");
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
  if (!isIsoDate(startedOn)) throw APIError.invalidArgument("startedOn must be YYYY-MM-DD");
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
}

/** `athlete-updated` with the athlete's current facts (after-commit; redelivery-safe). */
export async function publishAthleteUpdated(tenantId: string, athleteId: string): Promise<void> {
  const facts = await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const x = await em.findOne(
      AthleteRow,
      { id: athleteId as never },
      { filters: { scope: false } },
    );
    if (!x) return null;
    const links = await em.find(GuardianLinkRow, { athleteId: athleteId as never });
    return { x, photoConsent: links.length > 0 && links.every((l) => l.consents.photo === true) };
  });
  if (!facts) return;
  const { x, photoConsent } = facts;
  await athleteUpdated.publish({
    version: 1,
    dedupeKey: `athlete.updated:${x.id}:${x.updatedAt.getTime()}:${photoConsent}`,
    tenantId,
    athleteId: x.id,
    scopePath: x.scopePath,
    firstName: x.firstName,
    lastName: x.lastName,
    dateOfBirth: x.dateOfBirth,
    gender: x.gender,
    photoConsent,
    selfUserId: (x.userId as string | null) ?? null,
    status: x.status,
    occurredAt: new Date().toISOString(),
  });
}

/**
 * Family membership (identity, synchronous) + `guardian-linked` (iam grants the role).
 * Returns false when nothing was granted (membership not active: unverified or identity error).
 */
export async function afterGuardianLinked(
  tenantId: string,
  athleteId: string,
  userId: string,
  kind: "linked" | "unlinked",
): Promise<boolean> {
  if (kind === "linked") {
    // An unverified address gets no access (membership stays pending, no guardian-linked event,
    // so no role grant) until identity.email-verified re-runs this (subscriptions.ts).
    const m = await identity
      .addMembership({ userId, tenantId, personas: ["family"] })
      .catch(() => undefined);
    // Fail closed: continue only on a confirmed active membership (an identity error retries
    // through the next link or the email-verified event, never grants).
    if (!m?.active) return false;
  }
  const orm = await getOrm();
  const childCount = await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.count(GuardianLinkRow, { userId: userId as never }),
  );
  // Unverified invitee with no child left: drop the pending membership so verifying admits no one.
  if (kind === "unlinked" && childCount === 0)
    await identity.removePendingMembership({ userId, tenantId }).catch(() => undefined);
  await guardianLinked.publish({
    version: 1,
    dedupeKey: `guardian.${kind}:${athleteId}:${userId}:${Date.now()}`,
    tenantId,
    athleteId,
    userId,
    kind,
    childCount,
    occurredAt: new Date().toISOString(),
  });
  return true;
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
