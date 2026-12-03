import {
  DEFAULT_AUTONOMY_POLICY,
  SELF_DECIDED_CONSENT_KINDS,
  ageOn,
  guardianDecides,
  includesValue,
  isWithin,
  type AutonomyPolicy,
  type NotificationIntent,
} from "@academorix/domain";
import { fromPublicId, newPublicId } from "@academorix/db";
import { holdsSafeguardingLead, holdsSafeguardingLeadSomewhere } from "@academorix/iam";
import type { EntityManager } from "@mikro-orm/postgresql";
import { appMeta } from "encore.dev";
import { readAppSecret } from "#lib/secrets";
import { warn } from "encore.dev/log";
import { createHmac } from "node:crypto";
import { files, iam, notifications, people, scheduling } from "~encore/clients";
import { coded } from "#lib/errors";
import { ownLoginOf } from "#lib/own-login";
import {
  ADULT_DECIDES_CONSENT,
  CONSENT_AGE_UNREADABLE,
  consentDeciderAge,
} from "../../../../../../platform/service-kit/adult-consent";
import { consentDataMinimumGate } from "../../safety/services/consent-minimum-flag";
import { athleteOwnLoginGate } from "../../safety/services/own-login-flag";

import type { AuthData } from "#lib/auth-data";
import { can } from "#lib/authz";
import { allowedOn } from "#lib/relations";
import { pushToStaff } from "#lib/staff-push";
import { recordAudit } from "../../safety/functions/audit-publish.function";
import { getOrm } from "../../../database/orm";
import {
  AccessRow,
  AthleteRow,
  AthleteTeamRow,
  AuthorisationRow,
  DirectoryRow,
  DslRow,
  GuardianRow,
  StaffRow,
  type Athlete,
} from "../../../database/entities/entities";
import type { Settings } from "../../safety_admin/listeners/settings-read.listener";
import { safetyAlert, type SafetyAlertV1 } from "../../../infra/topics";
import { pickupCodePepper as pepper } from "../../../infra/secrets";
import { callerName } from "../../safety/functions/caller-name";

/*
 * Shared helpers for safety's handlers: the read model, relationship checks, sessions (from
 * scheduling), notifications (through notifications' internal emitIntents), the access log,
 * code hashing and the tenant registry the crons walk.
 */

export type Em = EntityManager;
export type Caller = AuthData & { tenantID: string };

export const nowIso = () => new Date().toISOString();
export const today = () => nowIso().slice(0, 10);
export const MIN = 60_000;
export const DAY = 86_400_000;

// --- pickup code hashing ----------------------------------------------------------------------

function pepperValue(): string {
  const v = readAppSecret(pepper);
  if (v) return v;
  const env = appMeta().environment;
  if (env.cloud === "local" || env.type === "test") return "academorix-local-pickup-pepper";
  throw new Error("PickupCodePepper is not set for this environment");
}

export function hashCode(tenantId: string, code: string): string {
  return createHmac("sha256", pepperValue()).update(`${tenantId}:${code}`).digest("hex");
}

/** identity's one string for an erased member (`account-erase-job.ts`). */
export const ERASED_NAME = "Deleted user";

// --- tenants ----------------------------------------------------------------------------------

/** Tenants whose `known_tenants` row this process has committed (the insert is then skipped). */
const knownTenants = new Set<string>();

/**
 * Record the academy in `known_tenants` (global, ids and times only), committed at once. Call it
 * BEFORE opening the transaction it precedes, never inside one: it takes its own connection, and a
 * pooled connection asked for while a transaction holds another can starve the pool.
 *
 * The photo re-ask window (consent-policy.ts `reaskWindow`, ACA-1883) upserts the same row on its
 * own connection, and a write reads that policy inside its transaction (the session view's roster,
 * a consent answer). With the row inserted, uncommitted, by the write's own transaction, that
 * upsert waited for a commit that was waiting for it: an academy's first safety write hung for
 * good, holding its connection and the row (a desk check-in, a coach's stage mark). Committed
 * first, the row is never held by an open transaction.
 */
export async function rememberTenant(tenantId: string): Promise<void> {
  if (knownTenants.has(tenantId)) return;
  const own = (await getOrm()).em.fork().getConnection();
  await own.execute(
    "INSERT INTO known_tenants (tenant_id, first_seen_at) VALUES (?, now()) ON CONFLICT DO NOTHING",
    [fromPublicId("tenant", tenantId)],
  );
  knownTenants.add(tenantId);
}

// --- settings ---------------------------------------------------------------------------------

export {
  loadSettings,
  saveSettings,
  type Settings,
} from "../../safety_admin/listeners/settings-read.listener";

export function regionPolicy(s: Settings): AutonomyPolicy {
  return (
    s.autonomy.find((p) => p.region === s.region) ??
    s.autonomy.find((p) => p.region === "default") ??
    DEFAULT_AUTONOMY_POLICY
  );
}

// --- read model -------------------------------------------------------------------------------

export const fullName = (x: Pick<Athlete, "firstName" | "lastName">) =>
  `${x.firstName} ${x.lastName}`;
export const ageOf = (x: Pick<Athlete, "dateOfBirth">) => ageOn(x.dateOfBirth, new Date());

export async function athleteOr404(em: Em, id: string): Promise<Athlete> {
  fromPublicId("athlete", id);
  const x = await em.findOne(AthleteRow, { id: id as never });
  if (!x) throw coded.notFound("safety_athlete_not_found", "athlete not found");
  return x;
}

export async function athletesById(em: Em, ids: readonly string[]): Promise<Map<string, Athlete>> {
  const uniq = [...new Set(ids)];
  if (uniq.length === 0) return new Map();
  const rows = await em.find(AthleteRow, { id: { $in: uniq as never[] } });
  return new Map(rows.map((r) => [r.id as string, r]));
}

export async function guardiansOf(
  em: Em,
  athleteIds: readonly string[],
): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (athleteIds.length === 0) return out;
  const rows = await em.find(
    GuardianRow,
    { athleteId: { $in: [...new Set(athleteIds)] as never[] } },
    { orderBy: { isPrimary: "desc", updatedAt: "asc" } },
  );
  for (const r of rows) out.set(r.athleteId, [...(out.get(r.athleteId) ?? []), r.userId]);
  return out;
}

export async function childIdsOf(em: Em, userId: string): Promise<Set<string>> {
  const rows = await em.find(GuardianRow, { userId: userId as never });
  return new Set(rows.map((r) => r.athleteId as string));
}

/** The caller's own athlete record; none under 13 (G-1), even for a login stored earlier. */
export async function selfAthleteOf(em: Em, userId: string): Promise<string | null> {
  const x = await em.findOne(AthleteRow, { athleteUserId: userId as never });
  return x && ownLoginOf(x.athleteUserId, x.dateOfBirth) ? x.id : null;
}

export async function isGuardianOf(em: Em, userId: string, athleteId: string): Promise<boolean> {
  return !!(await em.findOne(GuardianRow, {
    athleteId: athleteId as never,
    userId: userId as never,
  }));
}

/** A guardian of the athlete, else not_found (another family's child is indistinguishable from none). */
export async function requireGuardian(em: Em, a: Caller, athleteId: string): Promise<Athlete> {
  fromPublicId("athlete", athleteId);
  if (!(await isGuardianOf(em, a.userID, athleteId)))
    throw coded.notFound("safety_athlete_not_found", "athlete not found");
  return athleteOr404(em, athleteId);
}

/**
 * Who may read and decide one athlete's consents: a guardian reads always and decides only while
 * the athlete is a child by a readable birth date; an adult athlete (18+) reads and decides every
 * kind for themself (SELF_DECIDED_CONSENT_KINDS, R6). Anyone else gets not_found (another family's
 * child is indistinguishable from none). R6 (ACA-2584, CTO ruling FIG-88, 28 Nov; main hotfix 1
 * Dec): from 18 a guardian's NEW decision on any kind is refused (`safety_adult_decides_consent`;
 * "ai" keeps its older code), and so is one for an athlete with no readable birth date (fails
 * closed, `consentDeciderAge`; its own code, `safety_consent_age_unreadable`); their answer from the athlete's childhood stands until the
 * athlete answers. With
 * `identity.athleteOwnLogin` on (ACA-2775, the 18th-birthday handover) the stricter rule applies on
 * top: from 18 a guardian (a former guardian after the handover) neither reads nor decides
 * (`safety_adult_decides_consents`); off, or a flag store that can't be read, R6 alone applies.
 */
export const ADULT_DECIDES_AI =
  "From 18 an athlete decides Academorix AI for themself, in their own Consent Centre";

/**
 * R6: the refusal of a guardian's (or a guardian's paper form's) new decision for an adult: the
 * English catalogue's words for `safety_adult_decides_consent` (development's wording, CTO 2 Dec);
 * one copy, in services/platform/service-kit/adult-consent.ts. An athlete of unknown age gets
 * `safety_consent_age_unreadable` (CONSENT_AGE_UNREADABLE) instead.
 */
export { ADULT_DECIDES_CONSENT };

/**
 * R6: refuse a new decision a guardian (or their paper form) would make for this athlete from 18,
 * or while their birth date is missing or unreadable (fails closed, `consentDeciderAge`, the same
 * rule main's hotfix uses). Each reason keeps its own code (CTO 2 Dec): an unknown age is
 * `safety_consent_age_unreadable`, 18 or over `safety_adult_decides_consent`.
 */
export function refuseGuardianDecisionForAdult(x: Pick<Athlete, "dateOfBirth">): void {
  const age = consentDeciderAge(x.dateOfBirth);
  if (age === "unknown")
    throw coded.failedPrecondition("safety_consent_age_unreadable", CONSENT_AGE_UNREADABLE);
  if (age === "adult")
    throw coded.failedPrecondition("safety_adult_decides_consent", ADULT_DECIDES_CONSENT);
}

/**
 * Where people's birth-date answer is read (ACA-3017). A test replaces `anyUnder18` in its own
 * process (as `ownLoginReads`); handlers never do.
 */
export const birthDateReads: {
  /** People's answer: whether this athlete is under 18 there (an unknown athlete counts as under 18). */
  anyUnder18: (athleteId: string) => Promise<boolean>;
} = {
  anyUnder18: async (athleteId) =>
    (await people.anyAthleteUnder18({ athleteIds: [athleteId] })).anyUnder18,
};

/**
 * ACA-3017 (flag `care.consentDataMinimum`): whether people, the owner of the birth date, says this
 * athlete is 18 or over although safety's copy still shows a child. The copy trails a staff
 * correction of the birth date (people's `athlete-updated` event lands a moment later), and in that
 * gap a guardian's decision would be accepted for an adult. Nothing is asked unless the copy says
 * child and the flag is on. People not answering throws, so the decision is refused (fails closed,
 * as `isAthleteOwnLogin`); an athlete people does not know answers under 18 (no refusal here).
 */
export async function peopleSaysAdult(
  athlete: Pick<Athlete, "id" | "dateOfBirth">,
): Promise<boolean> {
  if (!guardianDecides(ageOf(athlete))) return false;
  if (!(await consentDataMinimumGate.flag())) return false;
  try {
    return !(await birthDateReads.anyUnder18(athlete.id as string));
  } catch (e) {
    warn("consent: people did not answer the athlete's age; the guardian's decision is refused", {
      error: e instanceof Error ? e.name : "error",
    });
    throw e;
  }
}

/**
 * R6 for a writer (ACA-3017): refuse a guardian's new decision for an athlete of 18 or over, from
 * safety's copy (`refuseGuardianDecisionForAdult`) and, flag on, from people's birth date too, so a
 * staff correction to 18 refuses at once. Same refusal and code as the copy's.
 */
export async function refuseGuardianDecisionForAdultNow(
  athlete: Pick<Athlete, "id" | "dateOfBirth">,
): Promise<void> {
  refuseGuardianDecisionForAdult(athlete);
  if (await peopleSaysAdult(athlete))
    throw coded.failedPrecondition("safety_adult_decides_consent", ADULT_DECIDES_CONSENT);
}

/** ACA-2775: from 18 the athlete owns every consent; a guardian (now a former guardian) none. */
export const ADULT_DECIDES_CONSENTS =
  "From 18 an athlete decides their consents themself, in their own Consent Centre";

export async function requireConsentDecider(
  em: Em,
  a: Caller,
  athleteId: string,
  kind: string | null,
): Promise<{ athlete: Athlete; asSelf: boolean }> {
  fromPublicId("athlete", athleteId);
  if (await isGuardianOf(em, a.userID, athleteId)) {
    const athlete = await athleteOr404(em, athleteId);
    // Hotfix #6 (ACA-2584): the athlete's own login linked as their own guardian still reads as
    // one, but decides nothing as a guardian: the decision is their own, taken only from 18 (the
    // self branch below). Safety's copy of the login is null for an athlete under 13 or who has
    // left (a login linked while archived never reached it), so people is asked too, from the
    // stored login itself; if people does not answer, nothing is decided (fails closed).
    if (kind !== null && (await isAthleteOwnLogin(a, athlete)))
      return requireSelfDecider(em, a, athleteId, kind);
    // ACA-3017 (flag `care.consentDataMinimum`): a decision (kind set) for an athlete safety's copy
    // still shows as a child is checked against people's birth date, so a correction to 18 or over
    // refuses at once. Reads (kind null) and the flag off judge from the copy alone, as before.
    const adult =
      !guardianDecides(ageOf(athlete)) || (kind !== null && (await peopleSaysAdult(athlete)));
    // From 18 an athlete decides Academorix AI for themself, not their guardian (owner decision).
    if (kind === "ai" && adult)
      throw coded.failedPrecondition("safety_adult_decides_ai", ADULT_DECIDES_AI);
    // ACA-2775 (flag on): from 18 the consent owner is the athlete; a guardian neither reads nor
    // decides. The stricter rule, so it is checked before R6.
    if (adult && (await athleteOwnLoginGate.flag()))
      throw coded.failedPrecondition("safety_adult_decides_consents", ADULT_DECIDES_CONSENTS);
    // R6: from 18 the athlete decides every other kind too (an unknown or unreadable birth date
    // fails closed; ACA-3017, flag on: people's birth date counts too); the guardian still reads.
    if (kind !== null) {
      refuseGuardianDecisionForAdult(athlete);
      if (adult)
        throw coded.failedPrecondition("safety_adult_decides_consent", ADULT_DECIDES_CONSENT);
    }
    return { athlete, asSelf: false };
  }
  return requireSelfDecider(em, a, athleteId, kind);
}

/**
 * Where people's "is the caller this athlete's own login" answer is read (hotfix #6). A test
 * replaces `ownLogin` in its own process (as `athleteOwnLoginGate`); handlers never do.
 */
export const ownLoginReads: {
  /** People's answer from the athlete's stored login (any status, any age); throws when unreadable. */
  ownLogin: (a: Caller, athleteId: string) => Promise<boolean>;
} = {
  ownLogin: async (_a, athleteId) => (await people.consentDecider({ athleteId })).ownLogin === true,
};

/** People's answer; a people call that fails throws (the decision is refused: fails closed). */
async function isOwnLoginInPeople(a: Caller, athleteId: string): Promise<boolean> {
  try {
    return await ownLoginReads.ownLogin(a, athleteId);
  } catch (e) {
    warn("consent: people did not say whether the caller is the athlete's own login; refused", {
      error: e instanceof Error ? e.name : "error",
    });
    throw e;
  }
}

/**
 * Hotfix #6 (ACA-2584): whether the caller is this athlete's own login. Safety's copy of the login
 * first (null for an athlete under 13 or who has left), else people's answer from the stored login
 * itself (any status, any age). People not answering throws, so the caller's decision is refused
 * (fails closed). The one check every consent writer uses: `requireConsentDecider`,
 * `recordOwnConsents` (people's `setConsents`), `giveFamilyConsent` and `recordPaperConsentForm`.
 */
export async function isAthleteOwnLogin(
  a: Caller,
  athlete: Pick<Athlete, "id" | "athleteUserId">,
): Promise<boolean> {
  if (athlete.athleteUserId != null && athlete.athleteUserId === a.userID) return true;
  return isOwnLoginInPeople(a, athlete.id as string);
}

/** The athlete themself, from their own login: reads and decides only from 18, else not_found. */
async function requireSelfDecider(
  em: Em,
  a: Caller,
  athleteId: string,
  kind: string | null,
): Promise<{ athlete: Athlete; asSelf: boolean }> {
  if ((await selfAthleteOf(em, a.userID)) === athleteId) {
    const athlete = await athleteOr404(em, athleteId);
    if (
      !guardianDecides(ageOf(athlete)) &&
      (kind === null || includesValue(SELF_DECIDED_CONSENT_KINDS, kind))
    )
      return { athlete, asSelf: true };
    // ACA-2775: the consent owner flipped at 18; the athlete decides every kind (already so under
    // R6, whose SELF_DECIDED_CONSENT_KINDS is every kind; kept so the flag's rule stands alone).
    if (!guardianDecides(ageOf(athlete)) && (await athleteOwnLoginGate.flag()))
      return { athlete, asSelf: true };
  }
  throw coded.notFound("safety_athlete_not_found", "athlete not found");
}

export async function teamsOf(em: Em, athleteId: string) {
  return em.find(AthleteTeamRow, { athleteId: athleteId as never });
}

/** The teams of these athletes (whose sessions a family's safety views show). */
export async function teamIdsOfAthletes(em: Em, athleteIds: readonly string[]): Promise<string[]> {
  if (!athleteIds.length) return [];
  const rows = await em.find(AthleteTeamRow, { athleteId: { $in: [...athleteIds] as never[] } });
  return [...new Set(rows.map((r) => r.teamId as string))];
}

/** The caller coaches one of the athlete's teams (own-teams: their grant covers the team node). */
export async function coachesAthlete(em: Em, a: AuthData, athleteId: string): Promise<boolean> {
  for (const t of await teamsOf(em, athleteId))
    if (coachesTeam(a, t.teamId, t.teamPath)) return true;
  return false;
}

export function coachesTeam(a: AuthData, teamId: string, teamPath: string): boolean {
  return allowedOn(a, "attendance.take", {
    type: "team",
    id: teamId,
    scopePath: teamPath,
    ownerIds: [teamId],
  });
}

/** Console staff (the console role opens it) whose grants cover the athlete's home node. */
export function consoleCovers(a: AuthData, scopePath: string | null): boolean {
  if (!can(a, "console.access", null)) return false;
  return scopePath === null || a.grantedPaths.some((g) => isWithin(scopePath, g));
}

export function isConsole(a: AuthData): boolean {
  return can(a, "console.access", null);
}

export function rolesOf(a: AuthData): string[] {
  return [...new Set(a.grants.map((g) => g.role).filter((r): r is string => !!r))];
}

export const primaryRole = (a: AuthData) => rolesOf(a)[0] ?? "viewer";

export async function staffOfUser(em: Em, userId: string) {
  return em.findOne(StaffRow, { userId: userId as never });
}

/** Names for user ids: the directory, then the DSL rota, then a neutral fallback. */
export async function userNames(em: Em, ids: readonly string[]): Promise<Map<string, string>> {
  const uniq = [...new Set(ids.filter(Boolean))];
  const out = new Map<string, string>();
  if (uniq.length === 0) return out;
  for (const r of await em.find(DirectoryRow, { userId: { $in: uniq as never[] } }))
    out.set(r.userId, r.name);
  for (const r of await em.find(DslRow, { userId: { $in: uniq as never[] } }))
    if (!out.has(r.userId)) out.set(r.userId, r.name);
  for (const r of await em.find(StaffRow, { userId: { $in: uniq as never[] } }))
    if (r.userId && !out.has(r.userId)) out.set(r.userId, r.name);
  return out;
}

/** Remember the caller's display name (so others see it on logs, cases and roll-calls). */
export async function rememberCaller(em: Em, a: Caller, kind: "staff" | "guardian" | "athlete") {
  // One upsert, not find-then-create: parallel first writes by the same person raced on the
  // (tenant, user) key and the loser answered 500 (consent center, api-e2e).
  await em.execute(
    `INSERT INTO directory (tenant_id, user_id, name, kind, office, updated_at)
     VALUES (?, ?, ?, ?, false, now())
     ON CONFLICT (tenant_id, user_id) DO UPDATE SET name = EXCLUDED.name, updated_at = now()`,
    [fromPublicId("tenant", a.tenantID), fromPublicId("user", a.userID), await callerName(a), kind],
  );
  await renameGuardianPickupRows(em, a.userID, await callerName(a));
}

/**
 * A guardian's own rows on their children's pickup lists carry their name. The row is created
 * when the guardian link arrives (people's event has no name), as "Guardian" when the directory
 * doesn't know the person yet; once the name is known (a directory sync, or the guardian's own
 * call) every such row is renamed.
 */
export async function renameGuardianPickupRows(em: Em, userId: string, name: string) {
  if (!name.trim()) return;
  const rows = await em.find(AuthorisationRow, {
    guardianUserId: userId as never,
    isGuardian: true,
  });
  for (const r of rows) if (r.name !== name) r.name = name;
}

/** The DSL rota: users holding `safeguarding.cases.read` register themselves when they call. */
export async function dslRota(em: Em): Promise<{ userId: string; name: string }[]> {
  const rows = await em.find(DslRow, {}, { orderBy: { name: "asc" } });
  return rows.map((r) => ({ userId: r.userId as string, name: r.name }));
}

/**
 * Who a case from the academy community reads as raised by. The reporter's user id stays on the
 * case (`raised_by`); only the safeguarding lead rota sees their name (CD-26, `caseReporter`).
 */
export const COMMUNITY_RAISER = "Academy community";

/**
 * Whether the caller leads some node of the academy (rota membership, ACA-3088): the shared lead rule
 * over their session grants, each at its own node. Which cases they read is decided per case, at the
 * case's node, by `leadsCaseAt`; this answers only "is a lead somewhere".
 */
export function holdsDsl(a: AuthData): boolean {
  return holdsSafeguardingLeadSomewhere(a.grants, new Date(), { id: a.userID });
}

/**
 * Whether the caller is a safeguarding lead for the case at `scopePath` (ACA-3088, grants ∩ scope):
 * a root lead for every case, a branch lead for the cases inside their branch, a conditioned grant
 * only while iam's evaluator says its conditions hold for this case. The shared rule, never a copy.
 *
 * @param scopePath - the case's node (`caseNode`: its child's node, or the academy root).
 * @param caseId - the case's public id (what conditions are tested against; ids only).
 */
export function leadsCaseAt(a: AuthData, scopePath: string, caseId: string): boolean {
  return holdsSafeguardingLead(
    a.grants,
    { scopePath, object: { type: "case", id: caseId, ownerIds: [] } },
    new Date(),
    { id: a.userID },
  );
}

export async function enrolInRota(em: Em, a: Caller): Promise<void> {
  if (!holdsDsl(a)) return;
  // One upsert, like rememberCaller: a find-then-create raced on (tenant, user) under parallel calls.
  await em.execute(
    `INSERT INTO dsl_rota (tenant_id, user_id, name, updated_at) VALUES (?, ?, ?, now())
     ON CONFLICT (tenant_id, user_id) DO UPDATE SET name = EXCLUDED.name, updated_at = now()`,
    [fromPublicId("tenant", a.tenantID), fromPublicId("user", a.userID), await callerName(a)],
  );
}

// --- sessions (scheduling owns them) ------------------------------------------------------------

export type Session = Awaited<ReturnType<typeof scheduling.sessionInfo>>;

export async function sessionOr404(eventId: string): Promise<Session> {
  fromPublicId("event", eventId);
  try {
    return await scheduling.sessionInfo({ eventId });
  } catch (e) {
    if ((e as { code?: string }).code === "not_found")
      throw coded.notFound("safety_session_not_found", "session not found");
    throw e;
  }
}

/** Scheduling answers at most this many sessions by id per call. */
export const SESSIONS_PER_CALL = 300;

/**
 * Sessions by id, as `sessionOr404` gives them, in the order asked: one scheduling call per 300.
 * Unknown ids (and other academies') are left out.
 */
export async function sessionsByIds(eventIds: readonly string[]): Promise<Session[]> {
  const ids = [...new Set(eventIds)];
  const out: Session[] = [];
  for (let i = 0; i < ids.length; i += SESSIONS_PER_CALL)
    out.push(
      ...(await scheduling.sessionsInfo({ eventIds: ids.slice(i, i + SESSIONS_PER_CALL) }))
        .sessions,
    );
  return out;
}

/** The academy's root scope path: the first label every grant of the caller shares. */
export function academyRootOf(a: AuthData): string | null {
  const shortest = [...a.grantedPaths].sort((x, y) => x.split(".").length - y.split(".").length)[0];
  return shortest ? shortest.split(".")[0]! : null;
}

/** A grant on the whole academy (its root path). */
export function academyWide(a: AuthData): boolean {
  const root = academyRootOf(a);
  return !!root && a.grantedPaths.includes(root);
}

/** Scope paths of these sessions (one scheduling call per 300); a deleted session is absent. */
export async function sessionPaths(eventIds: readonly string[]): Promise<Map<string, string>> {
  return new Map((await sessionsByIds(eventIds)).map((s) => [s.event.id as string, s.scopePath]));
}

/**
 * Whether an emergency alert is in the caller's reach (the console list, one alert's view): a
 * grant on the whole academy, or at least one of its sessions under the caller's own grants.
 * `paths` from `sessionPaths` (read once for a page of alerts).
 */
export function alertInReach(
  a: AuthData,
  b: { eventIds: readonly string[] },
  paths: ReadonlyMap<string, string>,
): boolean {
  if (academyWide(a)) return true;
  return b.eventIds.some((id) => {
    const path = paths.get(id);
    return !!path && a.grantedPaths.some((g) => isWithin(path, g));
  });
}

export async function sessionsBetween(
  from: Date,
  to: Date,
  narrow: {
    teamIds?: string[];
    startingToday?: boolean;
    mine?: boolean;
    scheduledOnly?: boolean;
    first?: number;
  } = {},
): Promise<Session[]> {
  const r = await scheduling.sessionsBetween({
    from: from.toISOString(),
    to: to.toISOString(),
    ...narrow,
  });
  return r.sessions;
}

export function sessionRef(s: Session) {
  return {
    id: s.event.id,
    title: s.event.title,
    teamName: s.team.name,
    startsAt: s.event.startsAt,
    endsAt: s.event.endsAt,
    venue: s.event.venue ?? "",
  };
}

export function localTime(iso: string, timeZone: string | null | undefined): string {
  try {
    return new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: timeZone || "UTC",
    }).format(new Date(iso));
  } catch {
    return iso.slice(11, 16);
  }
}

/**
 * The calendar date (`YYYY-MM-DD`) of an instant in a time zone, e.g. the academy's local "today".
 * Falls back to UTC when the zone is missing or unknown.
 */
export function localDate(at: string | Date, timeZone: string | null | undefined): string {
  const d = typeof at === "string" ? new Date(at) : at;
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: timeZone || "UTC" }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

// --- notifications + events ----------------------------------------------------------------------

type IntentsRequest = {
  intents: {
    category: string;
    kind: string;
    dedupeKey: string;
    recipientUserId: string;
    athleteId: string | null;
    title: string;
    body: string;
    createdAt: string;
    data: Record<string, string | number | boolean | null>;
  }[];
  /** Only the emergency pushes are sent in notifications' call; the rest goes to its lanes. */
  pushesOnlyInline?: boolean;
};

async function emitThroughNotifications(
  req: IntentsRequest,
  opts?: { authData?: AuthData },
): Promise<unknown> {
  return notifications.emitIntents(req, opts);
}

/**
 * The hand-off to notifications. TESTS ONLY may replace `emit` (to make one hand-off fail);
 * production code never touches it.
 */
export const intentsPort: {
  emit: (req: IntentsRequest, opts?: { authData?: AuthData }) => Promise<unknown>;
} = {
  emit: emitThroughNotifications,
};

/** At most this many intents per hand-off (notifications' own batch size). */
export const INTENTS_PER_HANDOFF = 500;

/**
 * Hand intents to notifications in chunks of INTENTS_PER_HANDOFF and let a failure reach the
 * caller. Only the emergency broadcast uses it directly: an alert that didn't go out must not read
 * as sent. A failure in a later chunk is safe to retry from the start: every intent carries a
 * per-recipient dedupe key, so the chunks that went out are not sent twice.
 *
 * `pushesOnlyInline` (the emergency hand-off, ACA-2249): notifications sends only the emergency
 * pushes inside the call and leaves the emails and texts to its dispatch lanes, so the next chunk
 * is handed off as soon as this one's pushes are out.
 */
export async function emitIntentsOrThrow(
  intents: readonly NotificationIntent[],
  /** The academy's AuthData where no request carries one (the hand-off job). */
  authData?: AuthData,
  opts: { pushesOnlyInline?: boolean } = {},
): Promise<void> {
  for (let i = 0; i < intents.length; i += INTENTS_PER_HANDOFF)
    await emitChunk(intents.slice(i, i + INTENTS_PER_HANDOFF), authData, opts);
}

async function emitChunk(
  intents: readonly NotificationIntent[],
  authData: AuthData | undefined,
  opts: { pushesOnlyInline?: boolean },
): Promise<void> {
  await intentsPort.emit(
    {
      ...(opts.pushesOnlyInline ? { pushesOnlyInline: true } : {}),
      intents: intents.map((i) => ({
        category: i.category,
        kind: i.kind,
        dedupeKey: i.dedupeKey,
        recipientUserId: i.recipientUserId,
        athleteId: i.athleteId ?? null,
        title: i.title,
        body: i.body,
        createdAt: i.createdAt,
        data: i.data as unknown as Record<string, string | number | boolean | null>,
      })),
    },
    authData ? { authData } : undefined,
  );
}

/** Hand intents to notifications (best effort: a delivery outage never undoes a safety write). */
export async function notify(intents: readonly NotificationIntent[]): Promise<void> {
  try {
    await emitIntentsOrThrow(intents);
  } catch (e) {
    warn("safety: notification hand-off failed", {
      error: e instanceof Error ? e.message : String(e),
    });
  }
}

/**
 * Spec 054 B5: a reported incident pushes `staff.incident_reported_staff` to the `safety.manage`
 * holders whose grant covers the athlete's scope, never the reporter. The kind is mandatory and
 * urgent in the notifications domain (`isStaffIncident`): it can't be muted and goes through
 * quiet hours. Ids only, kind-only copy: no child's name, no injury detail.
 */
export async function notifyStaffOfIncident(input: {
  incidentId: string;
  scopePath: string;
  reportedBy: string;
}): Promise<void> {
  await pushToStaff(
    {
      holders: (req) => iam.permissionHolders(req),
      emit: (req) => notifications.emitIntents(req),
    },
    {
      kind: "incident_reported_staff",
      recordId: input.incidentId,
      data: { incidentId: input.incidentId },
      permissions: ["safety.manage"],
      scopePath: input.scopePath,
      exceptUserIds: [input.reportedBy],
    },
  );
}

export async function publishAlert(
  tenantId: string,
  input: Omit<SafetyAlertV1, "version" | "tenantId" | "occurredAt" | "dedupeKey"> & {
    dedupeKey?: string;
  },
): Promise<void> {
  await safetyAlert.publish({
    version: 1,
    tenantId,
    occurredAt: nowIso(),
    ...input,
    dedupeKey: input.dedupeKey ?? `${input.kind}:${input.refId}`,
  });
}

// --- access log ----------------------------------------------------------------------------------

export type AccessResource =
  | "profile"
  | "medical_card"
  | "photos"
  | "documents"
  | "incident"
  | "safeguarding_case"
  | "ai_draft"
  | "video_match";

const TARGET_BY_RESOURCE: Record<AccessResource, string> = {
  profile: "athlete",
  medical_card: "medical_card",
  photos: "pickup_person",
  documents: "document",
  incident: "incident",
  safeguarding_case: "safeguarding_case",
  ai_draft: "athlete",
  video_match: "athlete",
};

/**
 * Writes one access-log line unless the same viewer already has one for this child and resource in
 * the last 10 minutes (a screen refresh is not a new access). With `sameReasonOnly`, only a line with
 * the same reason counts as that line (the medical openings, `recordMedicalAccess`).
 *
 * @returns whether a line was written.
 */
async function writeAccessLine(
  em: Em,
  actor: { userId: string; name: string; role: string },
  tenantId: string,
  athlete: Pick<Athlete, "id">,
  resource: AccessResource,
  reason: string,
  eventId: string | null,
  sameReasonOnly: boolean,
): Promise<boolean> {
  const recent = await em.findOne(AccessRow, {
    actorUserId: actor.userId as never,
    athleteId: athlete.id as never,
    resource,
    ...(sameReasonOnly ? { reason } : {}),
    at: { $gt: new Date(Date.now() - 10 * MIN) },
  });
  if (recent) return false;
  em.create(AccessRow, {
    id: newPublicId("accessLogEntry") as never,
    tenantId: tenantId as never,
    athleteId: athlete.id as never,
    actorUserId: actor.userId as never,
    actorName: actor.name,
    actorRole: actor.role,
    resource,
    action: "view",
    at: new Date(),
    reason,
    eventId: (eventId ?? null) as never,
  });
  return true;
}

/**
 * The family's "Who viewed" line for a medical read (ACA-3500). Medical decides when a line is due:
 * once per opening (`recordMedicalRead`: one viewer, one record, one basis and picked reason), and
 * it has already sealed `record.viewed` on the chain. So this drops only a repeat of the SAME line
 * (a redelivered message, the same reason again within 10 minutes); another reason is another
 * opening, and the family sees it even when the first line is minutes old.
 */
export async function recordMedicalAccess(
  em: Em,
  actor: { userId: string; name: string; role: string },
  tenantId: string,
  athlete: Pick<Athlete, "id">,
  reason: string,
  eventId: string | null,
): Promise<void> {
  await writeAccessLine(em, actor, tenantId, athlete, "medical_card", reason, eventId, true);
}

/**
 * A staff read of a child's sensitive record: one access-log line per viewer / resource per
 * 10 minutes (screen refreshes aren't new accesses) and `record.viewed` on the audit chain.
 */
export async function recordAccess(
  em: Em,
  actor: { userId: string; name: string; role: string },
  tenantId: string,
  athlete: Pick<Athlete, "id" | "firstName" | "scopePath">,
  resource: AccessResource,
  reason: string,
  eventId: string | null,
  audit: AuthData | null,
  /** For a safeguarding case read: the case, which the audit event names instead of the child. */
  caseRef?: { id: string; reference: string },
): Promise<void> {
  if (!(await writeAccessLine(em, actor, tenantId, athlete, resource, reason, eventId, false)))
    return;
  if (!audit) return;
  if (resource === "safeguarding_case") {
    // A read of a safeguarding case names the CASE on the chain, never the child (ACA-2200): no
    // athlete id, no name, no free text. Without the case it writes nothing (fails closed).
    if (caseRef)
      await recordAudit(audit, tenantId, {
        action: "record.viewed",
        scopePath: athlete.scopePath,
        target: { type: "safeguarding_case", id: caseRef.id, label: caseRef.reference },
        reason: null,
      });
    return;
  }
  await recordAudit(audit, tenantId, {
    action: "record.viewed",
    scopePath: athlete.scopePath,
    target: {
      type: TARGET_BY_RESOURCE[resource],
      id: athlete.id,
      label: athlete.firstName,
      athleteId: athlete.id,
      eventId,
    },
    reason,
  });
}

/**
 * Files the caller uploaded for a record (an incident's photos, a concern's evidence): at most
 * `max`, each the caller's own clean-or-scanning upload of `purpose`. Deduplicated ids.
 */
export async function ownUploads(
  a: Pick<AuthData, "userID">,
  ids: readonly string[] | undefined,
  purpose: string,
  max = 5,
): Promise<string[]> {
  const out = [...new Set(ids ?? [])];
  if (out.length > max)
    throw coded.invalidArgument("safety_attach_up_to_files", `Attach up to ${max} files`);
  if (!out.length) return out;
  for (const id of out) fromPublicId("file", id);
  const { files: found } = await files.fileInfo({ fileIds: out });
  if (
    found.length !== out.length ||
    found.some((f) => f.purpose !== purpose || f.uploadedBy !== a.userID)
  )
    throw coded.invalidArgument(
      "safety_attach_files_you_uploaded_for_this",
      "Attach files you uploaded for this record",
    );
  return out;
}

export const iso = (d: Date | null | undefined) => (d ? new Date(d).toISOString() : null);
