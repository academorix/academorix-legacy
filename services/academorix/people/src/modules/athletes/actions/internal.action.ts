import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import { ageOn } from "@academorix/domain";
import { api } from "encore.dev/api";
import { settings } from "~encore/clients";

import { consentDeciderAge } from "#lib/adult-consent";
import { requirePermission, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { retryOnConflict } from "@academorix/backend-kit/retry";
import { loadViewer } from "../services/access.service";
import {
  AthleteRow,
  DocumentRow,
  EnrollmentRow,
  AthleteConsentRow,
  GuardianLinkRow,
  GuardianRow,
  TeamRefRow,
  TrialSessionRow,
  type GuardianLinkEntity,
} from "../../../database/entities/entities";
import { recordAudit } from "../../people/functions/audit-publish.function";
import { liveAthlete, publishAthleteUpdated, snapshotPhotoConsent } from "../services/core.service";
import { getOrm } from "../../../database/orm";
import {
  NO_SELF_ACCESS,
  OWN_LOGIN_MIN_AGE_FLOOR,
  ownLoginAgeReached,
  selfLoginOf,
} from "../functions/self-access.function";

/*
 * Internal endpoints (expose: false): callable only from other services of this app.
 *
 *   syncTeam                      keeps people's read model of teams (structure) current;
 *                                 trial sessions arrive via `trial-session-changed`
 *   teamEnrollmentCounts          structure's archive guard ("a team with athletes can't go")
 *   teamRoster, athleteSummaries  names + placements for scheduling / attendance / commerce
 *   relationships                 the caller's children / coached teams / own athlete (iam
 *                                 conditions `own-children`, `own-teams`, `self` elsewhere)
 *   familyTeamPaths               team paths the caller's children / own athlete play on (live's
 *                                 family admission)
 *   linkAthleteLogin              give an athlete their own login (`self` access); the dev seed
 *                                 links its adult / older demo athletes
 *   unlinkAthleteLogin            take it away again (`athletes.edit`, audited)
 *   consentDecider                whether the caller is the athlete's own login, from the stored
 *                                 login (any status, any age): safety's Consent Centre and
 *                                 wearables' Footbar consent (hotfix #6, ACA-2584); and who decides
 *                                 a consent for the athlete today (wearables' Footbar consent, R6,
 *                                 main hotfix #4 h3): two booleans, never the birth date
 */

export interface TeamSyncWire {
  id: string;
  scopeId: string;
  scopePath: string;
  branchScopeId: string;
  branchPath: string;
  branchName: string;
  seasonId: string;
  seasonName: string;
  /** upcoming | active | closed | archived */
  seasonStatus: string;
  name: string;
  sportKey: string;
  ageGroup: string;
  level: string;
  capacity: number;
  /** active | archived */
  status: string;
  ageRule: { cutoff: string; minAge: number | null; maxAge: number } | null;
  coachUserIds: string[];
  plan: { id: string; name: string; price: { amountMinor: number; currency: string } } | null;
  registrationWindow: {
    id: string;
    name: string;
    capacity: number | null;
    registered: number;
    closesAt: string;
  } | null;
}

/** Upsert the read model of one team (the sync endpoint and `tenancy.team-changed`). */
export async function applyTeamRef(
  tenantId: string,
  t: TeamSyncWire,
  revision: number | null = null,
): Promise<boolean> {
  fromPublicId("team", t.id);
  fromPublicId("scope", t.scopeId);
  fromPublicId("scope", t.branchScopeId);
  fromPublicId("season", t.seasonId);
  if (!Number.isInteger(t.capacity) || t.capacity < 0)
    throw coded.invalidArgument(
      "people_capacity_must_be_whole_number",
      "capacity must be a whole number",
    );
  const orm = await getOrm();
  return withTenant(orm, { tenantID: tenantId }, async (em) => {
    const row = await em.findOne(TeamRefRow, { id: t.id as never }, { filters: { scope: false } });
    // An older structure revision redelivered late never overwrites a newer one.
    if (row && revision !== null && row.structureRevision > revision) return false;
    const data = {
      scopeId: t.scopeId as never,
      scopePath: t.scopePath,
      branchScopeId: t.branchScopeId as never,
      branchPath: t.branchPath,
      branchName: t.branchName,
      seasonId: t.seasonId as never,
      seasonName: t.seasonName,
      seasonStatus: t.seasonStatus,
      name: t.name,
      sportKey: t.sportKey,
      ageGroup: t.ageGroup,
      level: t.level,
      capacity: t.capacity,
      status: t.status,
      ageRule: t.ageRule,
      coachUserIds: t.coachUserIds,
      plan: t.plan,
      registrationWindow: t.registrationWindow,
      structureRevision: revision ?? row?.structureRevision ?? 0,
      updatedAt: new Date(),
    };
    if (row) em.assign(row, data);
    else em.create(TeamRefRow, { id: t.id as never, tenantId: tenantId as never, ...data });
    await em.flush();
    return true;
  });
}

/**
 * Upsert the read model of one team. Interim / dev-seed feed: production teams arrive from
 * `tenancy.team-changed` (see subscriptions.ts).
 */
export const syncTeam = api(
  { expose: false, method: "POST", path: "/internal/people/teams" },
  async (req: { tenantId: string; team: TeamSyncWire }): Promise<{ ok: boolean }> =>
    guard(async () => {
      // The team-changed delivery may insert the row concurrently (the dev seed calls both).
      await retryOnConflict(() => applyTeamRef(req.tenantId, req.team));
      return { ok: true };
    }),
);

export interface TrialSessionSyncWire {
  id: string;
  scopeId: string;
  scopePath: string;
  teamId: string | null;
  title: string;
  sportKey: string;
  branchName: string;
  venue: string;
  startsAt: string;
  endsAt: string;
  capacity: number;
  /** scheduled | cancelled */
  status: string;
}

/** Upsert the read model of one trial session (from `trial-session-changed`). */
export async function applyTrialSession(tenantId: string, s: TrialSessionSyncWire): Promise<void> {
  fromPublicId("event", s.id);
  const orm = await getOrm();
  await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const row = await em.findOne(
      TrialSessionRow,
      { id: s.id as never },
      { filters: { scope: false } },
    );
    const data = {
      scopeId: s.scopeId as never,
      scopePath: s.scopePath,
      teamId: (s.teamId ?? null) as never,
      title: s.title,
      sportKey: s.sportKey,
      branchName: s.branchName,
      venue: s.venue,
      startsAt: new Date(s.startsAt),
      endsAt: new Date(s.endsAt),
      capacity: s.capacity,
      status: s.status,
      updatedAt: new Date(),
    };
    if (row) em.assign(row, data);
    else em.create(TrialSessionRow, { id: s.id as never, tenantId: tenantId as never, ...data });
    await em.flush();
  });
}

/** Athletes counted against the plan (every non-archived one), for tenancy's plan usage. */
export const athleteUsage = api(
  { expose: false, auth: true, method: "POST", path: "/internal/people/athlete-usage" },
  async (): Promise<{ athletes: number }> =>
    guard(async () => {
      const a = tenantCaller();
      return withTenant(await getOrm(), a, async (em) => ({
        athletes: await em.count(
          AthleteRow,
          { status: { $ne: "archived" } },
          { filters: { scope: false } },
        ),
      }));
    }),
);

/** Guardian invites sent / accepted (go-live readiness: an invite SENT counts, a record alone doesn't). */
export const familyInviteCounts = api(
  { expose: false, auth: true, method: "POST", path: "/internal/people/family-invite-counts" },
  async (): Promise<{ pending: number; accepted: number }> =>
    guard(async () => {
      const a = tenantCaller();
      return withTenant(await getOrm(), a, async (em) => {
        const [r] = await em.execute<{ pending: number; accepted: number }[]>(
          `SELECT count(*) FILTER (WHERE status = 'sent' AND expires_at > now())::int AS pending,
                  count(*) FILTER (WHERE status = 'accepted')::int AS accepted
             FROM family_invites
            WHERE tenant_id = ?::uuid AND kind = 'guardian' AND channel = 'email'`,
          [fromPublicId("tenant", a.tenantID)],
        );
        return { pending: r?.pending ?? 0, accepted: r?.accepted ?? 0 };
      });
    }),
);

/** Active enrollments per team (structure's archive guard). */
export const teamEnrollmentCounts = api(
  { expose: false, method: "POST", path: "/internal/people/team-enrollment-counts" },
  async (req: {
    tenantId: string;
    teamIds: string[];
  }): Promise<{ counts: Record<string, number> }> =>
    guard(async () => {
      const orm = await getOrm();
      return withTenant(orm, { tenantID: req.tenantId }, async (em) => {
        const tenantUuid = fromPublicId("tenant", req.tenantId);
        const ids = req.teamIds.slice(0, 500).map((id) => fromPublicId("team", id));
        const rows = ids.length
          ? await em.execute<{ team_id: string; n: number }[]>(
              `SELECT team_id, count(*)::int AS n FROM enrollments
                WHERE tenant_id = ?::uuid AND ended_on IS NULL AND team_id = ANY (?::uuid[]) GROUP BY team_id`,
              [tenantUuid, `{${ids.join(",")}}`],
            )
          : [];
        const counts: Record<string, number> = {};
        for (const id of req.teamIds) counts[id] = 0;
        for (const r of rows) counts[toPublicId("team", r.team_id)] = r.n;
        return { counts };
      });
    }),
);

export interface RosterEntryWire {
  enrollmentId: string;
  athleteId: string;
  firstName: string;
  lastName: string;
  photoUrl: string | null;
  dateOfBirth: string;
  squadRole: string;
  jerseyNumber: number | null;
}

/** A team's active roster, for the caller's tenant (scheduling invitations, attendance sheets). */
export const teamRoster = api(
  { expose: false, auth: true, method: "POST", path: "/internal/people/team-roster" },
  async (req: { teamId: string }): Promise<{ roster: RosterEntryWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("team", req.teamId);
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const on = await em.find(
          EnrollmentRow,
          { teamId: req.teamId as never, endedOn: null },
          { filters: { scope: false } },
        );
        const athletes = on.length
          ? await em.find(
              AthleteRow,
              { id: { $in: on.map((e) => e.athleteId) as never[] }, status: { $ne: "archived" } },
              { filters: { scope: false } },
            )
          : [];
        const byId = new Map(athletes.map((x) => [x.id as string, x]));
        return {
          roster: on.flatMap((e) => {
            const x = byId.get(e.athleteId);
            return x
              ? [
                  {
                    enrollmentId: e.id,
                    athleteId: x.id,
                    firstName: x.firstName,
                    lastName: x.lastName,
                    photoUrl: x.photoUrl ?? null,
                    dateOfBirth: x.dateOfBirth,
                    squadRole: e.squadRole,
                    jerseyNumber: e.jerseyNumber ?? null,
                  },
                ]
              : [];
          }),
        };
      });
    }),
);

/**
 * Names of athletes in the caller's tenant (at most 200), with each athlete's scope node and the
 * nodes of the teams they are actively enrolled on (for a caller's permission check on that
 * athlete: wallet's revoke of a membership pass, front desk's approval requests).
 */
export const athleteSummaries = api(
  { expose: false, auth: true, method: "POST", path: "/internal/people/athlete-summaries" },
  async (req: {
    ids: string[];
  }): Promise<{
    athletes: {
      id: string;
      firstName: string;
      lastName: string;
      photoUrl: string | null;
      status: string;
      scopePath: string;
      teamPaths: string[];
    }[];
  }> =>
    guard(async () => {
      const a = tenantCaller();
      const ids = req.ids.slice(0, 200);
      for (const id of ids) fromPublicId("athlete", id);
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const rows = ids.length
          ? await em.find(
              AthleteRow,
              { id: { $in: ids as never[] } },
              { filters: { scope: false } },
            )
          : [];
        const enrolments = rows.length
          ? await em.find(
              EnrollmentRow,
              { athleteId: { $in: rows.map((x) => String(x.id)) }, endedOn: null },
              { filters: { scope: false } },
            )
          : [];
        return {
          athletes: rows.map((x) => ({
            id: x.id,
            firstName: x.firstName,
            lastName: x.lastName,
            photoUrl: x.photoUrl ?? null,
            status: x.status,
            scopePath: String(x.scopePath),
            teamPaths: [
              ...new Set(
                enrolments
                  .filter((e) => String(e.athleteId) === x.id)
                  .map((e) => String(e.scopePath)),
              ),
            ],
          })),
        };
      });
    }),
);

/** At most this many athletes per answer. */
const ATHLETE_FACTS_LIMIT = 5000;

export interface AthleteFactWire {
  athleteId: string;
  scopePath: string;
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  /** Every linked guardian said yes to photos (none linked = false): one refusing wins. */
  photoConsent: boolean;
  selfUserId: string | null;
  status: string;
  updatedAt: string;
  /**
   * The athlete's `facts_seq` (the `athlete-updated` ordering version), read BEFORE the data in
   * the same transaction: the data is at least as new as the seq says, so a reader that stores
   * it and orders by it never keeps an older state under a newer number (the event for a write
   * that landed in between has a greater seq and applies after it).
   */
  factsSeq: number;
  /** The nodes of the athlete's active enrolments (their teams). */
  teamPaths: string[];
  /** The active enrolments themselves (id + team node), so a consumer can follow ends by id. */
  enrolments: { id: string; path: string }[];
}

/**
 * Every athlete of the caller's academy with the facts `people.athlete-updated` carries — for
 * a service that starts keeping them after athletes already exist (community's first use in an
 * academy). The same answer the event would give for each athlete; at most 5,000.
 */
export const athleteFacts = api(
  { expose: false, auth: true, method: "POST", path: "/internal/people/athlete-facts" },
  async (): Promise<{ athletes: AthleteFactWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      return withTenant(await getOrm(), a, async (em) => {
        // The versions first (see `factsSeq`), then exactly those athletes' data: one id set for
        // both reads, so no athlete can be missing a version however many there are.
        const versions = (await em.execute(
          `SELECT id, facts_seq::text AS s FROM athletes ORDER BY id LIMIT ${ATHLETE_FACTS_LIMIT}`,
        )) as { id: string; s: string }[];
        const seqs = new Map(
          versions.map((r) => [toPublicId("athlete", r.id) as string, Number(r.s)]),
        );
        const rows = versions.length
          ? await em.find(
              AthleteRow,
              { id: { $in: [...seqs.keys()] as never[] } },
              { filters: { scope: false } },
            )
          : [];
        const links = rows.length
          ? await em.find(GuardianLinkRow, {
              athleteId: { $in: rows.map((x) => x.id) as never[] },
            })
          : [];
        const byAthlete = new Map<string, GuardianLinkEntity[]>();
        for (const l of links) {
          const cur = byAthlete.get(l.athleteId) ?? [];
          cur.push(l);
          byAthlete.set(l.athleteId, cur);
        }
        // ACA-2584: the Consent Centre's photo answer, from the mirror (`snapshotPhotoConsent`).
        const photos = rows.length
          ? await em.find(AthleteConsentRow, {
              athleteId: { $in: rows.map((x) => x.id) },
              kind: "photo",
            })
          : [];
        const photoOf = new Map(photos.map((r) => [r.athleteId, r]));
        const enrolments = rows.length
          ? await em.find(
              EnrollmentRow,
              { athleteId: { $in: rows.map((x) => x.id) as never[] }, endedOn: null },
              { filters: { scope: false } },
            )
          : [];
        const teamsOf = new Map<string, Set<string>>();
        const enrolmentsOf = new Map<string, { id: string; path: string }[]>();
        for (const e of enrolments) {
          const cur = teamsOf.get(e.athleteId as string) ?? new Set<string>();
          cur.add(String(e.scopePath));
          teamsOf.set(e.athleteId as string, cur);
          const list = enrolmentsOf.get(e.athleteId as string) ?? [];
          list.push({ id: e.id as string, path: String(e.scopePath) });
          enrolmentsOf.set(e.athleteId as string, list);
        }
        return {
          athletes: rows.flatMap((x) => {
            // No version known for it (cannot happen: the ids come from the version read): left
            // out, never given a made-up number a reader could order by.
            const factsSeq = seqs.get(x.id);
            if (factsSeq === undefined) return [];
            const said = byAthlete.get(x.id) ?? [];
            return {
              athleteId: x.id,
              scopePath: String(x.scopePath),
              firstName: x.firstName,
              lastName: x.lastName,
              dateOfBirth: x.dateOfBirth,
              photoConsent: snapshotPhotoConsent(
                photoOf.get(x.id) ?? null,
                said,
                new Date(),
                x.dateOfBirth,
              ),
              selfUserId: selfLoginOf(x),
              status: x.status,
              updatedAt: x.updatedAt.toISOString(),
              factsSeq,
              teamPaths: [...(teamsOf.get(x.id) ?? [])],
              enrolments: enrolmentsOf.get(x.id) ?? [],
            };
          }),
        };
      });
    }),
);

/**
 * The caller's own athlete record's age (the server's date of birth), or null when the caller has
 * no athlete record here. For the assistant's minors rule (DPIA C10); no other field leaves.
 */
export const selfAthleteAge = api(
  { expose: false, auth: true, method: "GET", path: "/internal/people/self-athlete-age" },
  async (): Promise<{ age: number | null }> =>
    guard(async () => {
      const a = tenantCaller();
      return withTenant(await getOrm(), a, async (em) => {
        const self = await em.findOne(AthleteRow, { userId: a.userID as never });
        if (!self) return { age: null };
        const age = ageOn(String(self.dateOfBirth).slice(0, 10), new Date());
        // NaN would cross the wire as null ("no athlete record" = adult rules): an unreadable
        // date answers 0 instead, so the minors rule (DPIA C10) fails closed.
        return { age: Number.isFinite(age) ? age : 0 };
      });
    }),
);

/**
 * Whether ANY of the given athletes is under 18, for the assistant's match-report retention (an
 * approved report is kept 7 years when it concerns an under-18, 2 otherwise). Tenant from the
 * caller's AuthData, run under RLS; answers one boolean and nothing else. An id with no athlete in
 * this academy (unknown, or another academy's: RLS hides it, so the two look the same) and an
 * unreadable date of birth both count as under 18: the safer, longer period. Same rule as
 * `isMinorAthlete` in the assistant (minors-rule.ts: not `>= 18`).
 */
export const anyAthleteUnder18 = api(
  { expose: false, auth: true, method: "POST", path: "/internal/people/any-athlete-under-18" },
  async (req: { athleteIds: string[] }): Promise<{ anyUnder18: boolean }> =>
    guard(async () => {
      const a = tenantCaller();
      const ids = [...new Set(req.athleteIds ?? [])];
      if (ids.length > 1000)
        throw coded.invalidArgument(
          "people_invalid_argument",
          "Ask about at most 1000 athletes at a time",
        );
      if (!ids.length) return { anyUnder18: false };
      return withTenant(await getOrm(), a, async (em) => {
        const rows = await em.find(
          AthleteRow,
          { id: { $in: ids as never[] } },
          { filters: { scope: false } },
        );
        if (rows.length < ids.length) return { anyUnder18: true };
        const now = new Date();
        return {
          anyUnder18: rows.some((r) => !(ageOn(String(r.dateOfBirth).slice(0, 10), now) >= 18)),
        };
      });
    }),
);

/** `consentDecider`'s answer for one athlete and the caller (hotfix #6). */
export interface ConsentDeciderWire {
  /**
   * The caller is this athlete's own login: read from the stored login itself, whatever the
   * athlete's status (active, suspended, archived) or age (also under 13), so a login that other
   * services no longer see as the athlete (`selfUserId` is null once archived or under 13) is still
   * known as theirs. Such a login never decides a consent as a guardian or as staff.
   */
  ownLogin: boolean;
  /**
   * R6 (ACA-2584; twin of main hotfix #4 h3, 2a494e4a73): a guardian's (or staff's) decision is
   * taken: the athlete is under 18 by a readable birth date (`consentDeciderAge` "child").
   */
  guardianDecides: boolean;
  /** R6: the athlete's own decision is taken: 18 or over by a readable birth date ("adult"). */
  selfDecides: boolean;
}

/**
 * Hotfix #6 (ACA-2584): whether the caller is this athlete's own login, for safety's Consent Centre
 * (`requireConsentDecider`) and wearables' Footbar consent (`requireConsentGiver`). The caller is
 * the propagated AuthData, never a request field; tenant from it, run under RLS with the scope
 * filter off (only the tenant policy applies, no status filter). An athlete this academy doesn't
 * have (unknown, or another academy's: RLS hides it) answers false.
 *
 * R6 (main hotfix #4 h3, 2a494e4a73): also who decides a consent for the athlete today, as main's
 * endpoint does: the guardian while the athlete is under 18, the athlete themself from the 18th
 * birthday, on UTC calendar days (`consentDeciderAge` in services/platform/service-kit, the rule
 * safety's Consent Centre uses). FAILS CLOSED: an athlete this academy doesn't have, or a missing /
 * unreadable birth date, answers false for both, so nobody's decision is taken. Two booleans; the
 * birth date never leaves people. For wearables' Footbar connect.
 */
export const consentDecider = api(
  { expose: false, auth: true, method: "POST", path: "/internal/people/consent-decider" },
  async (req: { athleteId: string }): Promise<ConsentDeciderWire> =>
    guard(async () => {
      const a = tenantCaller();
      return withTenant(await getOrm(), a, async (em) => {
        const row = await em.findOne(
          AthleteRow,
          { id: req.athleteId as never },
          { filters: { scope: false } },
        );
        const age = row ? consentDeciderAge(row.dateOfBirth) : "unknown";
        return {
          ownLogin: row?.userId != null && row.userId === a.userID,
          guardianDecides: age === "child",
          selfDecides: age === "adult",
        };
      });
    }),
);

/** The caller's relationships in the active tenant (for iam conditions elsewhere). */
export const relationships = api(
  { expose: false, auth: true, method: "GET", path: "/internal/people/relationships" },
  async (): Promise<{
    childIds: string[];
    teamIds: string[];
    athleteId: string | null;
    /** Athletes the caller is linked to with a link that is NOT active (pending or suspended). */
    inactiveChildIds: string[];
  }> =>
    guard(async () => {
      const a = tenantCaller();
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const v = await loadViewer(em, a);
        const inactive = await em.find(GuardianLinkRow, {
          userId: a.userID as never,
          status: { $ne: "active" },
        });
        return {
          childIds: [...v.childIds],
          teamIds: [...v.teamIds],
          athleteId: v.selfAthleteId,
          inactiveChildIds: [...new Set(inactive.map((l) => l.athleteId as string))].filter(
            (id) => !v.childIds.has(id),
          ),
        };
      });
    }),
);

/**
 * Team scope paths the caller's family is rostered on: the active enrollments of the caller's
 * actively linked children and of their own athlete record. Live uses it once per connection to
 * admit a guardian / athlete to match and schedule notices for those teams only (row 2.63).
 */
export const familyTeamPaths = api(
  { expose: false, auth: true, method: "GET", path: "/internal/people/family-team-paths" },
  async (): Promise<{ paths: string[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const v = await loadViewer(em, a);
        const ids = [...v.childIds, ...(v.selfAthleteId ? [v.selfAthleteId] : [])];
        if (!ids.length) return { paths: [] };
        const rows = await em.find(
          EnrollmentRow,
          { athleteId: { $in: ids as never[] }, endedOn: null },
          { filters: { scope: false } },
        );
        return { paths: [...new Set(rows.map((r) => String(r.scopePath)))] };
      });
    }),
);

export interface WalkInCandidateWire {
  kind: "athlete" | "guardian";
  id: string;
  name: string;
  /** Athletes: active team names; guardians: children's names + email. */
  terms: string[];
  /** Guardians: phone digits (the caller matches only the ending); athletes: null. */
  phoneDigits: string | null;
  /** Athletes: their payer (the first-membership payer, else the primary guardian). */
  payerUserId: string | null;
  /** Athletes: active team ids (today's session); guardians: []. */
  teamIds: string[];
  /** Guardians: their children. */
  children: { id: string; name: string }[];
}

/**
 * Walk-in lookup candidates for the front desk (added by agent-be-ops): active athletes and
 * the guardians linked to them, in the caller's tenant. The desk scores them itself with
 * `walkInLookup`; PII here is names, email and phone digits, never stored by the caller.
 */
export const walkInCandidates = api(
  { expose: false, auth: true, method: "POST", path: "/internal/people/walk-in-candidates" },
  async (): Promise<{ candidates: WalkInCandidateWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const noScope = { filters: { scope: false } };
        const athletes = await em.find(
          AthleteRow,
          { status: { $ne: "archived" } },
          { ...noScope, limit: 5000 },
        );
        const enrollments = await em.find(EnrollmentRow, { endedOn: null }, noScope);
        const teams = new Map(
          (await em.find(TeamRefRow, {}, noScope)).map((t) => [t.id as string, t.name]),
        );
        const links = await em.find(GuardianLinkRow, {});
        const guardians = await em.find(GuardianRow, {});
        const nameOf = new Map(
          athletes.map((x) => [x.id as string, `${x.firstName} ${x.lastName}`]),
        );
        const out: WalkInCandidateWire[] = athletes.map((x) => {
          const teamIds = enrollments
            .filter((e) => e.athleteId === x.id)
            .map((e) => e.teamId as string);
          const primary = links.find((l) => l.athleteId === x.id && l.isPrimary);
          return {
            kind: "athlete",
            id: x.id,
            name: `${x.firstName} ${x.lastName}`,
            terms: teamIds.map((t) => teams.get(t) ?? "").filter(Boolean),
            phoneDigits: null,
            payerUserId:
              (x.payerUserId as string | null) ?? (primary?.userId as string | undefined) ?? null,
            teamIds,
            children: [],
          };
        });
        for (const g of guardians) {
          const children = links
            .filter((l) => l.userId === g.userId && nameOf.has(l.athleteId))
            .map((l) => ({ id: l.athleteId as string, name: nameOf.get(l.athleteId)! }));
          if (!children.length) continue;
          out.push({
            kind: "guardian",
            id: g.userId,
            name: `${g.firstName} ${g.lastName}`,
            terms: [...children.map((c) => c.name), g.email],
            phoneDigits: g.phone?.replace(/\D/g, "") || null,
            payerUserId: g.userId,
            teamIds: [],
            children,
          });
        }
        return { candidates: out };
      });
    }),
);

export interface BillingAthleteWire {
  id: string;
  name: string;
  status: string;
  /** The athlete's own node (commerce bills a one-off invoice there when no membership says otherwise). */
  scopeId: string;
  scopePath: string;
  /** The payer asked for at registration (commerce's membership payer is the truth). */
  payerUserId: string | null;
  /** The primary guardian (else the first by contact order) — who pays when no payer is set. */
  primaryGuardianUserId: string | null;
  /**
   * The first guardian (primary first) whose link is `active`, that is a family that has accepted its invite: the only
   * guardian an opening balance may fall back to as payer. Null while every link is still pending or suspended.
   */
  claimedGuardianUserId: string | null;
  /** The first active placement's team and branch, for billing rows. */
  teamId: string | null;
  teamName: string | null;
  branchName: string | null;
  /** Every active placement's team (a team-bound plan must match one). */
  teamIds: string[];
}

/**
 * Names for billing screens (added by BE-1, pilot 2026-09-30): athletes (name, status, first
 * active team / branch, registration payer) and guardians (name + email) by id, in the caller's
 * tenant, at most 200 of each. Commerce owns no names; it asks here instead of copying PII.
 */
export const billingNames = api(
  { expose: false, auth: true, method: "POST", path: "/internal/people/billing-names" },
  async (req: {
    athleteIds: string[];
    userIds: string[];
  }): Promise<{
    athletes: BillingAthleteWire[];
    users: { userId: string; name: string; email: string }[];
  }> =>
    guard(async () => {
      const a = tenantCaller();
      const athleteIds = [...new Set(req.athleteIds)].slice(0, 200);
      const userIds = [...new Set(req.userIds)].slice(0, 200);
      for (const id of athleteIds) fromPublicId("athlete", id);
      for (const id of userIds) fromPublicId("user", id);
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const noScope = { filters: { scope: false } } as const;
        const athletes = athleteIds.length
          ? await em.find(AthleteRow, { id: { $in: athleteIds as never[] } }, noScope)
          : [];
        const enrollments = athleteIds.length
          ? await em.find(
              EnrollmentRow,
              { athleteId: { $in: athleteIds as never[] }, endedOn: null },
              { ...noScope, orderBy: { startedOn: "asc" } },
            )
          : [];
        const teamIds = [...new Set(enrollments.map((e) => e.teamId as string))];
        const teams = teamIds.length
          ? await em.find(TeamRefRow, { id: { $in: teamIds as never[] } }, noScope)
          : [];
        const teamBy = new Map(teams.map((t) => [t.id as string, t]));
        const guardians = userIds.length
          ? await em.find(GuardianRow, { userId: { $in: userIds as never[] } })
          : [];
        const links = athleteIds.length
          ? await em.find(
              GuardianLinkRow,
              { athleteId: { $in: athleteIds } },
              { orderBy: { isPrimary: "desc", order: "asc" } },
            )
          : [];
        return {
          athletes: athletes.map((x) => {
            const en = enrollments.find((e) => e.athleteId === x.id);
            const t = en ? teamBy.get(en.teamId as string) : undefined;
            return {
              id: x.id,
              name: `${x.firstName} ${x.lastName}`.trim(),
              status: x.status,
              scopeId: x.scopeId,
              scopePath: x.scopePath,
              payerUserId: x.payerUserId ?? null,
              primaryGuardianUserId: links.find((l) => l.athleteId === x.id)?.userId ?? null,
              claimedGuardianUserId:
                links.find((l) => l.athleteId === x.id && l.status === "active")?.userId ?? null,
              teamId: en?.teamId ?? null,
              teamName: t?.name ?? null,
              branchName: t?.branchName ?? null,
              teamIds: enrollments
                .filter((e) => e.athleteId === x.id)
                .map((e) => e.teamId as string),
            };
          }),
          users: guardians.map((g) => ({
            userId: g.userId,
            name: `${g.firstName} ${g.lastName}`.trim(),
            email: g.email,
          })),
        };
      });
    }),
);

/**
 * `minor.ownLogin.minAge` (spec 057 V.26): 13–18, default 13. A stored value below 13 (written when
 * the floor was 8) reads as 13 and one above 18 as 18 (G-1: clamped, never loosened); anything that
 * is not a whole number is the default.
 */
export const ownLoginMinAge = (v: unknown): number =>
  Number.isInteger(v)
    ? Math.min(18, Math.max(OWN_LOGIN_MIN_AGE_FLOOR, v as number))
    : OWN_LOGIN_MIN_AGE_FLOOR;

/**
 * Link an athlete to their own login (older and adult athletes: `self` access — their own
 * schedule, documents, medical profile). Staff with `athletes.edit` only; a login already linked
 * to another athlete, or an athlete linked to another login, is `already_exists`. Idempotent for
 * the same pair. An athlete younger than the academy's `minor.ownLogin.minAge` is
 * `failed_precondition`, and so (hotfix #6, the own-login invite's rules) are an athlete who has
 * left (`people_own_login_athlete_not_active`) and a login that is already one of the athlete's
 * guardians (`people_own_login_not_a_guardian`). Publishes `athlete-updated` so read models learn
 * `selfUserId`.
 */
export const linkAthleteLogin = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/people/athletes/link-login",
    tags: ["writes-as-caller"],
  },
  async (req: { athleteId: string; userId: string }): Promise<{ linked: boolean }> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("athlete", req.athleteId);
      fromPublicId("user", req.userId);
      // Read before the transaction: no RPC while the row is locked.
      const minAge = ownLoginMinAge(
        (await settings.effectiveInternal({ scope: "tenant" })).entries.find(
          (e) => e.key === "minor.ownLogin.minAge",
        )?.value,
      );
      const orm = await getOrm();
      const changed = await withTenant(orm, a, async (em) => {
        const athlete = await em.findOne(AthleteRow, { id: req.athleteId });
        if (!athlete) throw coded.notFound("people_athlete_not_found", "athlete not found");
        requirePermission(a, "athletes.edit", athlete.scopePath);
        if (athlete.userId === req.userId) return null;
        if (athlete.userId)
          throw coded.alreadyExists(
            "people_this_athlete_already_has_login",
            "this athlete already has a login",
          );
        // The academy's age, and never below 13 whatever it says (G-1); an unreadable date of birth is refused too.
        if (!ownLoginAgeReached(athlete.dateOfBirth) || ageOn(athlete.dateOfBirth) < minAge)
          throw coded.failedPrecondition(
            "people_athletes_get_their_own_login",
            `Athletes get their own login from age ${minAge} at this academy`,
          );
        // Hotfix #6: an athlete who has left gets no new login (the own-login invite's rule). A
        // login linked while archived is one no other service sees as the athlete, so it could
        // decide their consents as someone else. Reactivate them first.
        if ((NO_SELF_ACCESS as readonly string[]).includes(athlete.status))
          throw coded.failedPrecondition(
            "people_own_login_athlete_not_active",
            "Only an athlete who is still with the academy can get their own login",
          );
        // Hotfix #6: one of this athlete's guardians (any link status) can't also be their own
        // login (the own-login invite's rule): the child's consents would then be decided by the
        // child's own account.
        if (
          await em.findOne(GuardianLinkRow, {
            athleteId: athlete.id as never,
            userId: req.userId as never,
          })
        )
          throw coded.failedPrecondition(
            "people_own_login_not_a_guardian",
            "The athlete's own login needs the athlete's own address, not a guardian's",
          );
        const other = await em.findOne(AthleteRow, { userId: req.userId });
        if (other)
          throw coded.alreadyExists(
            "people_that_login_belongs_to_another_athlete",
            "that login belongs to another athlete",
          );
        athlete.userId = req.userId;
        athlete.updatedAt = new Date();
        await em.flush();
        return athlete.scopePath;
      });
      if (changed !== null) {
        await publishAthleteUpdated(a.tenantID, req.athleteId);
        await liveAthlete(a.tenantID, { id: req.athleteId, scopePath: changed });
      }
      return { linked: changed !== null };
    }),
);

/** Why an own login was unlinked: a code, never free text (an audit record holds no names). */
export const UNLINK_REASONS = ["wrong_account", "athlete_request", "other"] as const;

/**
 * Internal: take an athlete's own login away (the wrong account was linked, the athlete asked).
 * `athletes.edit` at the athlete's scope; clears `athletes.user_id`, so the login no longer
 * reaches the record (`self`). Audited as `athlete_login.unlinked` with ids and a reason code
 * only. The audit is published first, under a key of athlete + login, so a retry after a failed
 * write publishes it again without duplicating it, and the unlink can never happen unrecorded.
 * Idempotent: an athlete with no login answers `{ unlinked: false }`.
 */
export const unlinkAthleteLogin = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/people/athletes/unlink-login",
    tags: ["writes-as-caller"],
  },
  async (req: {
    athleteId: string;
    reason?: "wrong_account" | "athlete_request" | "other" | null;
  }): Promise<{ unlinked: boolean }> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("athlete", req.athleteId);
      if (req.reason != null && !(UNLINK_REASONS as readonly string[]).includes(req.reason))
        throw coded.invalidArgument(
          "people_unlink_reason_invalid",
          `reason is one of ${UNLINK_REASONS.join(", ")}`,
        );
      const orm = await getOrm();
      const changed = await withTenant(orm, a, async (em) => {
        const athlete = await em.findOne(AthleteRow, { id: req.athleteId });
        if (!athlete) throw coded.notFound("people_athlete_not_found", "athlete not found");
        requirePermission(a, "athletes.edit", athlete.scopePath);
        const was = athlete.userId as string | null;
        if (!was) return null;
        await recordAudit(a, a.tenantID, {
          action: "athlete_login.unlinked",
          scopePath: athlete.scopePath,
          target: { type: "athlete", id: req.athleteId, athleteId: req.athleteId },
          changes: [{ field: "userId", before: was, after: null, class: "internal" }],
          reason: req.reason ?? null,
          idempotencyKey: `athlete-login-unlinked:${req.athleteId}:${was}`,
        });
        athlete.userId = null;
        athlete.updatedAt = new Date();
        await em.flush();
        return { scopePath: athlete.scopePath };
      });
      if (changed === null) return { unlinked: false };
      await publishAthleteUpdated(a.tenantID, req.athleteId);
      await liveAthlete(a.tenantID, { id: req.athleteId, scopePath: changed.scopePath });
      return { unlinked: true };
    }),
);

export interface ContactLanguageWire {
  userId: string;
  /** en | ar — the guardian's chosen language for messages from this academy. */
  language: string;
}

/**
 * Internal (for notifications' email rendering): the language each user asked this academy to
 * write to them in — the guardian's `communication.language`, the most recently updated link
 * when a guardian has several children. Users who aren't guardians here are simply absent.
 * Tenant from AuthData only.
 */
export const contactLanguages = api(
  { expose: false, auth: true, method: "POST", path: "/internal/people/contact-languages" },
  async (req: { userIds: string[] }): Promise<{ languages: ContactLanguageWire[] }> =>
    guard(async () => {
      const a = tenantCaller();
      const ids = [...new Set(req.userIds)].slice(0, 500).map((id) => fromPublicId("user", id));
      if (ids.length === 0) return { languages: [] };
      const tenantUuid = fromPublicId("tenant", a.tenantID);
      const rows = await withTenant(await getOrm(), a, (em) =>
        em.execute<{ user_id: string; language: string | null }[]>(
          `SELECT DISTINCT ON (user_id) user_id::text AS user_id, communication->>'language' AS language
             FROM guardian_links WHERE tenant_id = ?::uuid AND user_id = ANY(?::uuid[])
            ORDER BY user_id, updated_at DESC`,
          [tenantUuid, `{${ids.join(",")}}`],
        ),
      );
      return {
        languages: rows.flatMap((r) =>
          r.language ? [{ userId: toPublicId("user", r.user_id), language: r.language }] : [],
        ),
      };
    }),
);

/*
 * Resident pricing (owner decision 2026-10-18): does the athlete hold a staff-verified, in-date,
 * unarchived identity document of an accepted type? The answer is yes / no plus the document's id
 * and expiry — never the number. Commerce asks before every invoice, so an expired or revoked
 * proof stops the discount at the next one.
 */
export const residencyProof = api(
  { expose: false, auth: true, method: "POST", path: "/internal/people/residency-proof" },
  async (req: {
    athleteId: string;
    types: string[];
  }): Promise<{ verified: boolean; documentId: string | null; expiresOn: string | null }> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("athlete", req.athleteId);
      const today = new Date().toISOString().slice(0, 10);
      const docs = await withTenant(await getOrm(), a, (em) =>
        em.find(DocumentRow, {
          athleteId: req.athleteId as never,
          type: { $in: req.types.slice(0, 10) },
          verifiedAt: { $ne: null },
          rejectedAt: null,
          archivedAt: null,
        }),
      );
      const ok = docs.find((d) => !d.expiresOn || String(d.expiresOn).slice(0, 10) >= today);
      return {
        verified: !!ok,
        documentId: ok?.id ?? null,
        expiresOn: ok?.expiresOn ? String(ok.expiresOn).slice(0, 10) : null,
      };
    }),
);

/** `POST /internal/people/athlete-guardians` request (ACA-2769). */
export interface ReleasingGuardiansRequest {
  /** The child at the desk (`ath_…`). */
  athleteId: string;
}

/** The child's currently linked guardians: user ids only. */
export interface ReleasingGuardiansWire {
  /** Every CURRENTLY linked guardian (status `active`): whose codes may release the child. */
  userIds: string[];
  /**
   * Of those, the guardians the academy lets collect the child themself (`canPickUp` on their
   * link; ACA-2769 d1b). A guardian whose pickup is off here is never released: not by a code made
   * out to them, not from the list, not on the person path.
   */
  collectorUserIds: string[];
}

/**
 * Who is a CURRENTLY linked guardian of one child in the caller's academy (status `active`; never
 * pending, suspended or ended), ids only. safety's verifyPickup asks this at the desk (ACA-2769,
 * SAFEGUARDING): people is the source of truth, so a code from a guardian whose link ended is
 * refused even when safety's copy is stale (an "unlinked" delayed, lost or out of order). Also who
 * of them may collect the child themself (`canPickUp`, read here at decision time, never from
 * safety's copy). Bound by the caller's AuthData (RLS); an unknown or other academy's child answers
 * empty lists.
 */
export const releasingGuardiansInternal = api(
  { expose: false, auth: true, method: "POST", path: "/internal/people/athlete-guardians" },
  async (req: ReleasingGuardiansRequest): Promise<ReleasingGuardiansWire> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("athlete", req.athleteId);
      const rows = await withTenant(await getOrm(), a, (em) =>
        em.find(GuardianLinkRow, { athleteId: req.athleteId as never, status: "active" }),
      );
      return {
        userIds: [...new Set(rows.map((r) => r.userId as string))],
        collectorUserIds: [
          ...new Set(rows.filter((r) => r.canPickUp === true).map((r) => r.userId as string)),
        ],
      };
    }),
);

/**
 * Every active guardian ↔ child link in one academy (ids only), for system jobs that address
 * families — the weekly family digest (spec 057 V.42) reaches guardians with no invoice too.
 */
export const guardianChildrenInternal = api(
  { expose: false, method: "POST", path: "/internal/people/guardian-children" },
  async (req: {
    tenantId: string;
    /** One guardian only (usr_…): their children, for the sibling order (spec 058 E.35). */
    userId?: string;
    /**
     * The links that are NOT active instead (pending or suspended), ids only: for a service that
     * must stop addressing a guardian whose link was suspended (community follows, M5).
     */
    inactive?: boolean;
    /**
     * Billing day 1 (review M1): active AND pending links (a guardian the desk added who hasn't
     * claimed the invite yet), never suspended — who may be named the payer of a desk booking.
     * Ignored with `inactive`.
     */
    includePending?: boolean;
  }): Promise<{
    links: { userId: string; athleteId: string; enrolledOn: string | null; active: boolean }[];
  }> =>
    guard(async () => {
      if (req.userId) fromPublicId("user", req.userId);
      return withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
        const rows = await em.find(GuardianLinkRow, {
          status: req.inactive
            ? { $ne: "active" }
            : req.includePending
              ? { $in: ["active", "pending_claim", "pending_confirmation"] }
              : "active",
          ...(req.userId ? { userId: req.userId as never } : {}),
        });
        // The athlete's record date stands for the enrolment date; archived athletes aren't live.
        const athletes = req.userId
          ? new Map(
              (
                await em.find(
                  AthleteRow,
                  { id: { $in: rows.map((r) => r.athleteId) as never[] } },
                  { filters: { scope: false } },
                )
              ).map((x) => [x.id as string, x]),
            )
          : null;
        return {
          links: rows.map((r) => {
            const x = athletes?.get(r.athleteId);
            return {
              userId: r.userId,
              athleteId: r.athleteId,
              enrolledOn: x ? x.createdAt.toISOString().slice(0, 10) : null,
              active: req.inactive ? false : athletes ? !!x && x.status !== "archived" : true,
            };
          }),
        };
      });
    }),
);

/**
 * Billing day 1 (re-review M): may this user pay for this child's booking? `guardian`: a guardian
 * link that is active or pending (never suspended); `self`: the athlete's own login (an adult or
 * older athlete booking for themself), never under 13 (G-1: a login linked earlier pays for
 * nothing). Ids only.
 */
export const payerAllowed = api(
  { expose: false, method: "POST", path: "/internal/people/payer-allowed" },
  async (req: {
    tenantId: string;
    userId: string;
    athleteId: string;
  }): Promise<{ guardian: boolean; self: boolean }> =>
    guard(async () => {
      fromPublicId("user", req.userId);
      fromPublicId("athlete", req.athleteId);
      return withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
        const link = await em.findOne(GuardianLinkRow, {
          userId: req.userId as never,
          athleteId: req.athleteId as never,
          status: { $in: ["active", "pending_claim", "pending_confirmation", "former"] },
        });
        // ACA-2775: a former guardian pays only when the adult athlete shares payments with them.
        if (link && (link.status !== "former" || link.shared.includes("payments")))
          return { guardian: true, self: false };
        const self = await em.findOne(
          AthleteRow,
          { id: req.athleteId as never, userId: req.userId as never },
          { filters: { scope: false } },
        );
        return { guardian: false, self: !!self && ownLoginAgeReached(self.dateOfBirth) };
      });
    }),
);
