import {
  ADULT_AGE,
  ageOn,
  COMMUNITY_RULES_VERSION,
  communityMediaConsent,
  isWithin,
  type CommunityActor,
  type CommunityAudienceKind,
  type CommunitySettings,
  type CommunityViewer,
} from "@academorix/domain";
import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { APIError } from "encore.dev/api";
import { people, safety, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { can, ownNodeOf } from "#lib/authz";
import { allowedOn } from "#lib/relations";
import { factsMode } from "../../data_lifecycle/functions/athlete-order.function";
import { centreAnswerNewer } from "../../feed/services/consent-order";
import {
  AthleteFactRow,
  BlockRow,
  ReportRow,
  RulesRow,
  type AthleteFact,
} from "../../../database/entities/entities";
import { communityOnForAcademy, requireCommunity } from "./gate.service";
import { getOrm } from "../../../database/orm";
import { settingsFor } from "../listeners/settings-read.listener";
import { readinessOf, tellPaused, type Readiness } from "../actions/readiness.action";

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
  /** Moderation contact and safeguarding lead in place; without them nothing new is posted. */
  readiness: Readiness;
  /**
   * The academy's copy of athlete facts is not there (deleted at switch-off, or the copy could
   * not be made on this request). Every tagged athlete then reads as "no consent", which says
   * nothing about consent: tagged items are hidden for this request, and nothing is held for it.
   */
  factsMissing: boolean;
}

/** Family roles, as iam stores them (`parent_guardian` is the guardian role's stored name). */
const FAMILY_ROLES = new Set(["guardian", "parent_guardian", "athlete"]);

/**
 * Paths of the caller's staff grants. A guardian's or athlete's role grant — given on the
 * academy root — never widens reach: without this a parent would see every team's posts.
 */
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

/**
 * Whether the caller is in a node's audience (ACA-2649): they hold `community.view` on the node or
 * on a node inside it (a branch member reads the academy's own posts), or a family member's team
 * or branch sits inside it. The record-node form of the door in `before`, which admits on a grant
 * anywhere: every write about an item checks the item's own node here, so a grant on one branch
 * never reaches another branch's posts, comments or live sessions.
 */
export function inAudience(c: Pick<Ctx, "a" | "viewer">, scopePath: string): boolean {
  if (!scopePath) return false;
  return (
    can(c.a, "community.view", scopePath) ||
    c.viewer.staffPaths.some((g) => isWithin(g, scopePath) && can(c.a, "community.view", g)) ||
    c.viewer.familyPaths.some((f) => isWithin(f, scopePath))
  );
}

/**
 * The node of a member record with no node of its own (their rules acceptance, their blocks): the
 * caller's own grant that carries `community.view`, else their family's first team or branch.
 */
export function memberNode(c: Pick<Ctx, "a" | "viewer">): string {
  return ownNodeOf(c.a, "community.view") || (c.viewer.familyPaths[0] ?? "");
}

/** A write to the caller's own member record: they must be in the audience of their own node. */
export function requireMember(c: Pick<Ctx, "a" | "viewer">): void {
  if (!inAudience(c, memberNode(c)))
    throw APIError.permissionDenied("missing permission community.view");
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
  /** A guardian of an athlete, or an athlete: a member whatever their grants say. */
  family: boolean;
  /** Moderation contact and safeguarding lead in place (release gate). */
  readiness: Readiness;
}

/** The facts read from other services, before the transaction opens. */
async function before(a: Caller): Promise<Pre> {
  await requireCommunity(a.tenantID);
  const [settings, rel] = await Promise.all([settingsFor(a.tenantID), safety.relations()]);
  const readiness = await readinessOf(a.tenantID, settings.moderationContact);
  // Owners and admins hear (once a day) that posting is paused and why.
  if (!readiness.ready) void tellPaused(a.tenantID, readiness.missing).catch(() => undefined);
  // Members are admitted by permission (staff, guardians) or by who they are in the academy's
  // records: an athlete has no role grant at all, and is still a member of their own teams.
  // people holds the guardian links and the athlete's own login; safety keeps a copy for care.
  // Either knowing the relationship is enough: a gap in one read model must not lock a parent
  // or an athlete out, and neither can name a relationship that was never recorded. But people
  // owns the link's status: a link it holds as suspended or pending is no access, whatever
  // safety's copy still says (PR 874 review, finding 11).
  const own = await people.relationships();
  const inactive = new Set(own.inactiveChildIds);
  rel.childIds = [...new Set([...rel.childIds, ...own.childIds])].filter((id) => !inactive.has(id));
  rel.selfAthleteId = rel.selfAthleteId ?? own.athleteId;
  const family = rel.childIds.length > 0 || !!rel.selfAthleteId;
  if (!can(a, "community.view", null) && !family)
    throw APIError.permissionDenied("missing permission community.view");
  const mine = [...rel.childIds, ...(rel.selfAthleteId ? [rel.selfAthleteId] : [])];
  const [care, enrolled] = mine.length
    ? await Promise.all([
        safety.careContext({ athleteIds: mine.slice(0, 100) }),
        people.familyTeamPaths(),
      ])
    : [null, { paths: [] as string[] }];
  const familyPaths = new Set<string>();
  const postPaths = new Set<string>();
  for (const x of care?.athletes ?? []) {
    familyPaths.add(x.scopePath);
    // A family posts to their own teams only (CD-8). A child on no team gives no post path: the
    // branch would put a parent's post in front of every family there (review S7, CD-27).
    for (const t of x.teams) {
      familyPaths.add(t.teamPath);
      postPaths.add(t.teamPath);
    }
  }
  for (const p of enrolled.paths) {
    familyPaths.add(p);
    postPaths.add(p);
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
    family,
    readiness,
  };
}

async function inside(em: Em, pre: Pre, factsMissing: boolean): Promise<Ctx> {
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
  const participates = can(a, "community.participate", null) || pre.family;
  const staffPaths = pre.isStaff ? staffPathsOf(a) : [];
  const familyMayPost =
    participates &&
    (kind === "guardian" ? pre.settings.guardiansMayPost : pre.settings.athletesMayPost);
  // Release gate: without a moderation contact and a safeguarding lead nobody posts or goes live.
  const open = pre.readiness.ready;
  return {
    a,
    settings: pre.settings,
    readiness: pre.readiness,
    postPaths: !open
      ? []
      : kind === "staff"
        ? staffPaths.filter((g) => staffAllowed(a, "community.post", g))
        : familyMayPost
          ? pre.familyPostPaths
          : [],
    livePaths:
      open && kind === "staff"
        ? staffPaths.filter((g) => staffAllowed(a, "community.live", g))
        : [],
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
    factsMissing,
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
    const facts = await syncFactsOnce(em, a);
    return fn(em, await inside(em, pre, !facts));
  });
}

/**
 * The first community request in an academy copies its existing athletes' facts from people:
 * `people.athlete-updated` only tells us about athletes changed after this service existed, and
 * without their facts nobody could be tagged (no fact = no photo consent). An event that
 * arrived meanwhile is newer and is kept. Answers whether the academy's facts are on file: false
 * when the academy itself is off (a member's cached or own "on" let the request in after the
 * facts were deleted) or its answer could not be read.
 */
async function syncFactsOnce(em: Em, a: Caller): Promise<boolean> {
  const tenant = fromPublicId("tenant", a.tenantID);
  const [row] = await em.execute<{ synced: boolean }[]>(
    "SELECT facts_synced_at IS NOT NULL AS synced FROM known_tenants WHERE tenant_id = ?",
    [tenant],
  );
  if (row?.synced) return true;
  // The facts lock (L1 / F7), held to the end of this request's transaction: the switch-off
  // purge waits for this copy and deletes it, or runs first and this read below answers off.
  await lockFacts(em, a.tenantID);
  // The academy's own answer, read afresh: a member's cached (or own override's) "on" must not
  // copy the children of an academy that is off; their facts were deleted at switch-off. A
  // failed read copies nothing and the next request asks again.
  const academyOn = await communityOnForAcademy(a.tenantID, { fresh: true }).catch(() => false);
  if (!academyOn) return false;
  const [{ athletes }, { decisions }] = await Promise.all([
    people.athleteFacts(),
    safety.mediaConsents(),
  ]);
  const cc = new Map(decisions.map((d) => [`${d.athleteId}:${d.kind}`, d]));
  const have = new Map((await em.find(AthleteFactRow, {})).map((f) => [f.athleteId as string, f]));
  for (const x of athletes) {
    const at = new Date(x.updatedAt);
    const cur = have.get(x.athleteId);
    // The Consent Centre's answers (safety.consent-changed keeps them current afterwards).
    const photo = cc.get(`${x.athleteId}:photo`);
    // ACA-3163: community live, clips and replays follow `community_video` (in force), never the
    // coaching `video` answer.
    const video = cc.get(`${x.athleteId}:community_video`);
    const marketing = cc.get(`${x.athleteId}:marketing`);
    // ACA-2584 (D-A): the resolved answer in force, kept with the keys it is ordered by
    // (`decisionsThrough`, `resolvedAt`; consent-order.ts), never the standing decision's own time.
    const centre = {
      ccPhoto: photo ? photo.granted : null,
      ccPhotoAt: photo ? new Date(photo.decisionsThrough) : null,
      ccPhotoResolvedAt: photo ? new Date(photo.resolvedAt) : null,
      ccCommunityVideo: video ? video.granted : null,
      ccCommunityVideoAt: video ? new Date(video.decisionsThrough) : null,
      ccCommunityVideoResolvedAt: video ? new Date(video.resolvedAt) : null,
      ccMarketing: marketing ? marketing.granted : null,
      ccMarketingAt: marketing ? new Date(marketing.decisionsThrough) : null,
      ccMarketingResolvedAt: marketing ? new Date(marketing.resolvedAt) : null,
    };
    if (cur) {
      applyCentre(cur, centre);
      // People's enrolments are the truth for teams (enrollment-changed keeps them current).
      // An enrolment id the facts already hold as ended stays ended (finding F).
      const ended = Object.entries(cur.teamEnrolments ?? {}).filter(([, e]) => e.ended);
      cur.teamEnrolments = {
        ...Object.fromEntries(x.enrolments.map((e) => [e.id, { path: e.path, ended: false }])),
        ...Object.fromEntries(ended),
      };
      cur.teamPaths = [
        ...new Set(
          Object.values(cur.teamEnrolments)
            .filter((e) => !e.ended)
            .map((e) => e.path),
        ),
      ];
    }
    // Ordered by people's seq like an event (athlete-order.ts): a copy of an older state never
    // replaces a newer one, an equal one only withdraws, and the seq is stored so a late older
    // `athlete-updated` can't turn consent on over a copied row.
    const mode = factsMode(cur ?? null, x.factsSeq, at, x.photoConsent);
    if (cur && mode === "none") continue;
    // A row an unversioned event wrote after people's read stays (the old clock rule).
    if (cur && cur.sourceSeq == null && cur.updatedAt >= at) continue;
    if (cur && mode === "withdraw") {
      if (cur.photoConsent && !x.photoConsent) cur.photoConsent = false;
      continue;
    }
    const facts = {
      scopePath: x.scopePath,
      firstName: x.firstName,
      lastName: x.lastName,
      dateOfBirth: x.dateOfBirth,
      photoConsent: x.photoConsent,
      selfUserId: x.selfUserId as never,
      status: x.status,
      updatedAt: at,
      sourceSeq: x.factsSeq,
    };
    if (cur) Object.assign(cur, facts);
    else
      em.create(AthleteFactRow, {
        athleteId: x.athleteId as never,
        tenantId: a.tenantID as never,
        ...facts,
        ...centre,
        teamPaths: x.teamPaths,
        teamEnrolments: Object.fromEntries(
          x.enrolments.map((e) => [e.id, { path: e.path, ended: false }]),
        ),
      });
  }
  await em.flush();
  await em.execute("UPDATE known_tenants SET facts_synced_at = now() WHERE tenant_id = ?", [
    tenant,
  ]);
  return true;
}

/**
 * One academy's athlete facts copy, locked for the rest of the transaction (review 2026-11-12,
 * L1 / F7). Taken by every path that may create a facts row (the first request's copy, an
 * athlete event for a new athlete) and by the switch-off purge, so a copy made from a stale
 * "on" can never land after the purge.
 */
export async function lockFacts(em: Em, tenantId: string): Promise<void> {
  await em.execute("select pg_advisory_xact_lock(hashtext(?))", [`community-facts:${tenantId}`]);
}

/**
 * Take the Consent Centre's answer per kind when it orders after the one kept (greater
 * `decisionsThrough`, then `resolvedAt`; consent-order.ts): an event that arrived meanwhile on
 * later decisions stays.
 */
function applyCentre(
  row: AthleteFact,
  c: {
    ccPhoto: boolean | null;
    ccPhotoAt: Date | null;
    ccPhotoResolvedAt: Date | null;
    ccCommunityVideo: boolean | null;
    ccCommunityVideoAt: Date | null;
    ccCommunityVideoResolvedAt: Date | null;
    ccMarketing: boolean | null;
    ccMarketingAt: Date | null;
    ccMarketingResolvedAt: Date | null;
  },
): void {
  const newer = (
    haveAt: Date | null | undefined,
    haveResolved: Date | null | undefined,
    at: Date | null,
    resolvedAt: Date | null,
  ): boolean =>
    at !== null &&
    centreAnswerNewer(
      { at: haveAt ?? null, resolvedAt: haveResolved ?? null },
      { at, resolvedAt: resolvedAt ?? at },
    );
  if (newer(row.ccPhotoAt, row.ccPhotoResolvedAt, c.ccPhotoAt, c.ccPhotoResolvedAt)) {
    row.ccPhoto = c.ccPhoto;
    row.ccPhotoAt = c.ccPhotoAt;
    row.ccPhotoResolvedAt = c.ccPhotoResolvedAt;
  }
  if (
    newer(
      row.ccCommunityVideoAt,
      row.ccCommunityVideoResolvedAt,
      c.ccCommunityVideoAt,
      c.ccCommunityVideoResolvedAt,
    )
  ) {
    row.ccCommunityVideo = c.ccCommunityVideo;
    row.ccCommunityVideoAt = c.ccCommunityVideoAt;
    row.ccCommunityVideoResolvedAt = c.ccCommunityVideoResolvedAt;
  }
  if (
    newer(row.ccMarketingAt, row.ccMarketingResolvedAt, c.ccMarketingAt, c.ccMarketingResolvedAt)
  ) {
    row.ccMarketing = c.ccMarketing;
    row.ccMarketingAt = c.ccMarketingAt;
    row.ccMarketingResolvedAt = c.ccMarketingResolvedAt;
  }
}

// --- audiences ---------------------------------------------------------------------------------------

export interface Audience {
  kind: CommunityAudienceKind;
  scopePath: string;
  label: string;
  /** The team's sport, when the audience is a team that has one. */
  sportKey: string | null;
}

/** The audience node, from tenancy (the caller's own academy only; a foreign path is not_found). */
export async function resolveAudience(scopePath: string): Promise<Audience> {
  const n = await tenancy.resolveScopePath({ path: scopePath });
  return {
    kind: n.root ? "academy" : n.type === "team" ? "team" : "branch",
    scopePath: n.path,
    label: n.name,
    sportKey: n.type === "team" ? (n.sportKey ?? null) : null,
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
  /** athlete id → video consent (clips, live, replays): photo consent and no Consent Centre "no". */
  video: Record<string, boolean>;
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
  const video: Record<string, boolean> = {};
  let anyMinor = false;
  for (const id of ids) {
    const f = by.get(id);
    const m = communityMediaConsent(f);
    consent[id] = m.photo;
    video[id] = m.video;
    if (!f || ageOn(f.dateOfBirth as never, now) < ADULT_AGE) anyMinor = true;
  }
  return { consent, video, anyMinor, facts: by };
}

/** The consent map that applies to this media: video consent when a clip is in it. */
export const consentFor = (tags: TagFacts, media: readonly { kind: string }[]) =>
  media.some((m) => m.kind === "video") ? tags.video : tags.consent;

/** Which consent applies to this media. */
export const consentKindOf = (media: readonly { kind: string }[]): "photo" | "video" =>
  media.some((m) => m.kind === "video") ? "video" : "photo";

export const uuidOf = (kind: "communityPost" | "communityComment" | "communityLive", id: string) =>
  fromPublicId(kind, id);
export const publicOf = (
  kind: "communityPost" | "communityComment" | "communityLive",
  uuid: string,
) => toPublicId(kind, uuid);
