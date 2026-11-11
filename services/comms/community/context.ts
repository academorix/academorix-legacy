import {
  ADULT_AGE,
  ageOn,
  COMMUNITY_RULES_VERSION,
  isWithin,
  type CommunityActor,
  type CommunityAudienceKind,
  type CommunitySettings,
  type CommunityViewer,
} from "@academorix/domain";
import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { APIError } from "encore.dev/api";
import { safety, tenancy } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { can } from "../../lib/authz";
import { allowedOn } from "../../lib/relations";
import { AthleteFactRow, BlockRow, ReportRow, RulesRow, type AthleteFact } from "./entities";
import { requireCommunity } from "./gate";
import { getOrm } from "./orm";
import { settingsFor } from "./settings-read";

/*
 * What every community request knows about its caller. Nothing here comes from the request
 * body: the tenant and grants are AuthData's, the guardian / athlete links are safety's care
 * read model, ages and photo consent are this service's `athlete_facts` (fed by
 * `people.athlete-updated`), settings are the academy's.
 */

export type Em = EntityManager;
export type Caller = AuthData & { tenantID: string };

export interface Ctx {
  a: Caller;
  settings: CommunitySettings;
  viewer: CommunityViewer;
  actor: CommunityActor;
  /** Team nodes a guardian or athlete may post to (their own teams), when the academy allows. */
  familyPostPaths: readonly string[];
  /** Nodes the caller may post to right now (staff: their grants; families: their teams). */
  postPaths: readonly string[];
  /** Nodes the caller may start a live session on. */
  livePaths: readonly string[];
  /** `community.participate`: react and comment (families also post when the academy allows). */
  participates: boolean;
  /** Members who blocked the caller (their posts refuse the caller's comments). */
  blockedBy: ReadonlySet<string>;
  /** `type:uuid` of items the caller has an open report on: hidden from them. */
  reported: ReadonlySet<string>;
  canOversee: boolean;
}

const FAMILY_ROLES = new Set(["guardian", "athlete"]);

/** Paths of the caller's staff grants: a guardian's or athlete's role grant never widens reach. */
export function staffPathsOf(a: Pick<AuthData, "grants">): string[] {
  return [
    ...new Set(a.grants.filter((g) => !FAMILY_ROLES.has(g.role ?? "")).map((g) => g.scopePath)),
  ];
}

/** Staff permission on one audience node (coaches hold it on their own teams only). */
export function staffAllowed(
  a: AuthData,
  permission: "community.post" | "community.live",
  scopePath: string,
): boolean {
  return (
    can(a, permission, scopePath) ||
    allowedOn(a, permission, {
      type: "scope",
      id: scopePath,
      scopePath,
      ownerIds: [scopePath],
    })
  );
}

export const canModerate = (a: AuthData, scopePath: string) =>
  can(a, "community.moderate", scopePath);

interface Pre {
  a: Caller;
  settings: CommunitySettings;
  childIds: string[];
  selfAthleteId: string | null;
  familyPaths: string[];
  familyPostPaths: string[];
  selfAge: number | null;
  isStaff: boolean;
}

/** The facts read from other services, before the transaction opens. */
async function before(a: Caller): Promise<Pre> {
  await requireCommunity(a.tenantID);
  if (!can(a, "community.view", null))
    throw APIError.permissionDenied("missing permission community.view");
  const [settings, rel] = await Promise.all([settingsFor(a.tenantID), safety.relations()]);
  const own = [...rel.childIds, ...(rel.selfAthleteId ? [rel.selfAthleteId] : [])];
  const care = own.length ? await safety.careContext({ athleteIds: own.slice(0, 100) }) : null;
  const familyPaths = new Set<string>();
  const postPaths = new Set<string>();
  for (const x of care?.athletes ?? []) {
    familyPaths.add(x.scopePath);
    for (const t of x.teams) {
      familyPaths.add(t.teamPath);
      postPaths.add(t.teamPath);
    }
    if (x.teams.length === 0) postPaths.add(x.scopePath);
  }
  const self = care?.athletes.find((x) => x.id === rel.selfAthleteId);
  const isStaff = !!rel.staffId || rel.coachedTeamIds.length > 0 || staffPathsOf(a).length > 0;
  return {
    a,
    settings,
    childIds: rel.childIds,
    selfAthleteId: rel.selfAthleteId,
    familyPaths: [...familyPaths],
    familyPostPaths: [...postPaths],
    selfAge: self ? self.age : null,
    isStaff,
  };
}

async function inside(em: Em, pre: Pre): Promise<Ctx> {
  const { a } = pre;
  const me = a.userID as never;
  const [mine, against, rules, reports, selfFact] = await Promise.all([
    em.find(BlockRow, { userId: me }),
    em.find(BlockRow, { blockedUserId: me }),
    em.findOne(RulesRow, { userId: me }),
    em.find(ReportRow, { reporterUserId: me, state: "open" }),
    pre.selfAthleteId
      ? em.findOne(AthleteFactRow, { athleteId: pre.selfAthleteId as never })
      : Promise.resolve(null),
  ]);
  const kind = pre.isStaff ? "staff" : pre.selfAthleteId ? "athlete" : "guardian";
  // An athlete whose age is unknown is treated as under 18: the safe side of every rule.
  const age = pre.selfAge ?? (selfFact ? ageOn(selfFact.dateOfBirth as never, new Date()) : null);
  const minor = kind === "athlete" && (age === null || age < ADULT_AGE);
  const participates = can(a, "community.participate", null);
  const staffPaths = pre.isStaff ? staffPathsOf(a) : [];
  const familyMayPost =
    participates &&
    (kind === "guardian" ? pre.settings.guardiansMayPost : pre.settings.athletesMayPost);
  return {
    a,
    settings: pre.settings,
    postPaths:
      kind === "staff"
        ? staffPaths.filter((g) => staffAllowed(a, "community.post", g))
        : familyMayPost
          ? pre.familyPostPaths
          : [],
    livePaths:
      kind === "staff" ? staffPaths.filter((g) => staffAllowed(a, "community.live", g)) : [],
    viewer: {
      userId: a.userID,
      staffPaths,
      familyPaths: pre.familyPaths,
      childIds: pre.childIds,
      selfAthleteId: pre.selfAthleteId,
      blockedUserIds: new Set(mine.map((b) => b.blockedUserId as string)),
    },
    actor: {
      kind,
      minor,
      rulesAccepted: !!rules && rules.version >= COMMUNITY_RULES_VERSION,
    },
    familyPostPaths: pre.familyPostPaths,
    participates,
    blockedBy: new Set(against.map((b) => b.userId as string)),
    reported: new Set(reports.map((r) => `${r.targetType}:${r.targetId}`)),
    canOversee: can(a, "community.oversee", null),
  };
}

/** Run `fn` in the caller's tenant with their community context loaded. */
export async function run<T>(a: Caller, fn: (em: Em, c: Ctx) => Promise<T>): Promise<T> {
  const pre = await before(a);
  return withTenant(await getOrm(), a, async (em) => {
    await em.execute(
      "INSERT INTO known_tenants (tenant_id, first_seen_at) VALUES (?, now()) ON CONFLICT DO NOTHING",
      [fromPublicId("tenant", a.tenantID)],
    );
    return fn(em, await inside(em, pre));
  });
}

// --- audiences ---------------------------------------------------------------------------------------

export interface Audience {
  kind: CommunityAudienceKind;
  scopePath: string;
  label: string;
}

/** The audience node, from tenancy (the caller's own academy only; a foreign path is not_found). */
export async function resolveAudience(scopePath: string): Promise<Audience> {
  const n = await tenancy.resolveScopePath({ path: scopePath });
  return {
    kind: n.root ? "academy" : n.type === "team" ? "team" : "branch",
    scopePath: n.path,
    label: n.name,
  };
}

/** Whether the audience is no wider than the caller's own reach (see `communityCanPost`). */
export function audienceWithinReach(c: Ctx, scopePath: string): boolean {
  if (c.actor.kind === "staff") return c.viewer.staffPaths.some((g) => isWithin(scopePath, g));
  return c.familyPostPaths.includes(scopePath);
}

// --- athlete facts -------------------------------------------------------------------------------------

export interface TagFacts {
  /** athlete id → photo consent (an athlete without a fact row has none). */
  consent: Record<string, boolean>;
  /** Any tagged athlete is under 18 (an unknown athlete counts as one). */
  anyMinor: boolean;
  facts: Map<string, AthleteFact>;
}

export async function tagFacts(em: Em, athleteIds: readonly string[]): Promise<TagFacts> {
  const ids = [...new Set(athleteIds)];
  for (const id of ids) fromPublicId("athlete", id);
  const rows = ids.length
    ? await em.find(AthleteFactRow, { athleteId: { $in: ids as never[] } })
    : [];
  const by = new Map(rows.map((r) => [r.athleteId as string, r]));
  const now = new Date();
  const consent: Record<string, boolean> = {};
  let anyMinor = false;
  for (const id of ids) {
    const f = by.get(id);
    consent[id] = !!f && f.status !== "archived" && f.photoConsent === true;
    if (!f || ageOn(f.dateOfBirth as never, now) < ADULT_AGE) anyMinor = true;
  }
  return { consent, anyMinor, facts: by };
}

export const uuidOf = (kind: "communityPost" | "communityComment" | "communityLive", id: string) =>
  fromPublicId(kind, id);
export const publicOf = (
  kind: "communityPost" | "communityComment" | "communityLive",
  uuid: string,
) => toPublicId(kind, uuid);
