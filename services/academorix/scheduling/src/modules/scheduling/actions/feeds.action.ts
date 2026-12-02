import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { ServerResponse } from "node:http";

import {
  buildIcs,
  feedEvents,
  feedLabel,
  FEED_TOKEN_PARAM,
  feedUrl,
  googleSubscribeUrl,
  sport,
  tokenHint,
  webcalUrl,
  type FeedOwner,
  type FeedSession,
  type Id,
  type SportKey,
} from "@academorix/domain";
import {
  fromPublicId,
  newPublicId,
  toPublicId,
  tryFromPublicId,
  withGlobal,
  withTenant,
} from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header } from "encore.dev/api";

import type { AuthData } from "#lib/auth-data";
import { tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import {
  clientIpFrom,
  consume,
  countMiss,
  RATE_LIMITED,
  skipIp,
  spent,
  type RateLimitRule,
} from "#lib/rate-limit";
import { allowedOn } from "#lib/relations";
import { recordAudit } from "../functions/audit-publish.function";
import { legacyOpen } from "../../../../../../platform/service-kit/legacy-window";
import { feedCounters, feedOldLinkFetches, idempotencyStore } from "../../../infra/cache";
import {
  EventRow,
  FeedRow,
  FeedTokenRow,
  PersonLinkRow,
  RosterRow,
  TeamRow,
  type Event,
  type Feed,
} from "../../../database/entities/entities";
import { DAY, callerLinks, loadCalendar, type CallerLinks } from "../services/model.service";
import { getOrm } from "../../../database/orm";
import type {
  CalendarFeedCreatedWire,
  CalendarFeedListWire,
  CalendarFeedWire,
} from "../functions/wire.function";
import { gate } from "../functions/gate.function";
import { callerName } from "./caller-name";

/*
 * ICS subscription feeds. The URL carries a revocable, unguessable token; only its SHA-256
 * and last four characters are stored, and the token is returned once, at creation. The
 * `.ics` endpoint is public by design (calendar apps can't send credentials): unknown and
 * wrong-token feeds answer the same 404. Only the holder of the right token learns more: a
 * revoked link, or one whose academy has `schedule` off, answers 410 (ACA-3064, CTO 2 Dec 2026),
 * so the calendar app stops polling and nothing about the sessions is served.
 */

/** Public base the `cal.` host maps onto this app's `/feeds/*` route. */
export const FEED_BASE_URL = "https://cal.academorix.app";

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

interface OwnerWire {
  kind: string;
  userId?: string;
  athleteId?: string;
  staffId?: string;
  teamId?: string;
}

function ownerOf(w: OwnerWire): FeedOwner {
  switch (w.kind) {
    case "family":
      if (w.userId) return { kind: "family", userId: w.userId as Id<"user"> };
      break;
    case "athlete":
      if (w.athleteId) return { kind: "athlete", athleteId: w.athleteId as Id<"athlete"> };
      break;
    case "coach":
      if (w.staffId) return { kind: "coach", staffId: w.staffId as Id<"staff"> };
      break;
    case "team":
      if (w.teamId) return { kind: "team", teamId: w.teamId as Id<"team"> };
      break;
  }
  throw coded.invalidArgument(
    "scheduling_owner_is_kind_userid_athleteid_staffid",
    "owner is { kind, userId | athleteId | staffId | teamId }",
  );
}

const ownerId = (o: FeedOwner): string =>
  o.kind === "family"
    ? o.userId
    : o.kind === "athlete"
      ? o.athleteId
      : o.kind === "coach"
        ? o.staffId
        : o.teamId;

const ownerKey = (o: FeedOwner) => `${o.kind}:${ownerId(o)}`;

function ownerFromRow(f: Feed): FeedOwner {
  return ownerOf({
    kind: f.ownerKind,
    [f.ownerKind === "family"
      ? "userId"
      : f.ownerKind === "athlete"
        ? "athleteId"
        : f.ownerKind === "coach"
          ? "staffId"
          : "teamId"]: f.ownerId,
  });
}

/** What the caller may subscribe to: family → household + children; coach → self + teams. */
async function feedOptions(
  em: EntityManager,
  a: AuthData,
  links: CallerLinks,
): Promise<{ owner: FeedOwner; name: string }[]> {
  const out: { owner: FeedOwner; name: string }[] = [];
  const kids = [...links.childIds];
  const names = new Map(
    (
      await em.find(RosterRow, {
        athleteId: { $in: [...kids, ...(links.athleteId ? [links.athleteId] : [])] as never[] },
      })
    ).map((r) => [r.athleteId as string, r.firstName]),
  );
  if (kids.length) {
    out.push({
      owner: { kind: "family", userId: a.userID as Id<"user"> },
      name: await callerName(a),
    });
    for (const k of kids)
      out.push({
        owner: { kind: "athlete", athleteId: k as Id<"athlete"> },
        name: names.get(k) ?? "",
      });
  }
  if (links.athleteId && !kids.includes(links.athleteId))
    out.push({
      owner: { kind: "athlete", athleteId: links.athleteId as Id<"athlete"> },
      name: names.get(links.athleteId) ?? "",
    });
  for (const s of links.staffIds)
    out.push({ owner: { kind: "coach", staffId: s as Id<"staff"> }, name: await callerName(a) });
  // A team's feed publishes that team's whereabouts: `teams.view` on the team itself (CTO ruling
  // 28 Nov 2026), so a coach reaches their own teams only and a grant elsewhere (a guardian's root
  // grant, a branch) never widens it.
  const teams = (await em.find(TeamRow, { status: "active" })).filter((t) =>
    allowedOn(a, "teams.view", {
      type: "team",
      id: String(t.id),
      scopePath: t.scopePath,
      ownerIds: [String(t.id)],
    }),
  );
  for (const t of teams)
    out.push({ owner: { kind: "team", teamId: t.id as Id<"team"> }, name: t.name });
  return out;
}

function ownerWire(owner: FeedOwner): OwnerWire {
  return { ...owner };
}

function feedWire(f: Feed, ownerName: string, oldLink = false): CalendarFeedWire {
  return {
    ...(oldLink ? { oldLink: true } : {}),
    id: f.id,
    owner: ownerWire(ownerFromRow(f)),
    label: f.label,
    createdAt: f.createdAt.toISOString(),
    createdBy: f.createdBy,
    revokedAt: f.revokedAt?.toISOString() ?? null,
    tokenHint: f.tokenHint,
    lastFetchedAt: f.lastFetchedAt?.toISOString() ?? null,
    ownerName,
    active: f.revokedAt === null || f.revokedAt === undefined,
  };
}

/** Which of these feeds were fetched on their old path-form URL lately (best effort: a cache miss is "no"). */
async function oldLinkFeeds(feedIds: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  await Promise.all(
    feedIds.map(async (feedId) => {
      try {
        if (await feedOldLinkFetches.get({ feedId })) out.add(feedId);
      } catch {
        // the banner is a nudge, never a reason to fail the list
      }
    }),
  );
  return out;
}

/** The caller's feeds and what they may subscribe to. */
export const calendarFeeds = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/calendar/feeds" },
  async (): Promise<CalendarFeedListWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("schedule", a.tenantID);
      const orm = await getOrm();
      return withTenant(orm, a, async (em) => {
        const links = await callerLinks(em, a);
        const opts = await feedOptions(em, a, links);
        const mine = await em.find(
          FeedRow,
          { createdBy: a.userID as never },
          { orderBy: { createdAt: "desc" } },
        );
        const names = new Map(opts.map((o) => [ownerKey(o.owner), o.name]));
        const old = await oldLinkFeeds(mine.filter((f) => !f.revokedAt).map((f) => f.id as string));
        return {
          feeds: mine.map((f) =>
            feedWire(f, names.get(ownerKey(ownerFromRow(f))) ?? "", old.has(f.id as string)),
          ),
          options: opts.map((o) => ({
            owner: ownerWire(o.owner),
            label: feedLabel(o.owner, o.name),
            feedId:
              mine.find((f) => !f.revokedAt && ownerKey(ownerFromRow(f)) === ownerKey(o.owner))
                ?.id ?? null,
          })),
        };
      });
    }),
);

/** Subscribe: a new link for the same owner replaces (revokes) the caller's old one. */
export const createCalendarFeed = api(
  { expose: true, auth: true, method: "POST", path: "/calendar/feeds", sensitive: true },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    owner: OwnerWire;
  }): Promise<CalendarFeedCreatedWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("schedule", a.tenantID);
      const owner = ownerOf(req.owner);
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "createCalendarFeed",
          key: req.idempotencyKey,
        },
        async () => {
          const orm = await getOrm();
          const token = randomBytes(24).toString("base64url");
          const { feed, name } = await withTenant(orm, a, async (em) => {
            const links = await callerLinks(em, a);
            const opt = (await feedOptions(em, a, links)).find(
              (o) => ownerKey(o.owner) === ownerKey(owner),
            );
            if (!opt)
              throw coded.permissionDenied(
                "scheduling_you_cannot_subscribe_to_that",
                "you can't subscribe to that calendar",
              );
            const now = new Date();
            const old = await em.find(FeedRow, {
              createdBy: a.userID as never,
              ownerKind: owner.kind,
              ownerId: ownerId(owner),
              revokedAt: null,
            });
            for (const f of old) f.revokedAt = now;
            const feedInner = em.create(FeedRow, {
              id: newPublicId("calendarFeed"),
              tenantId: a.tenantID as never,
              ownerKind: owner.kind,
              ownerId: ownerId(owner),
              label: feedLabel(owner, opt.name),
              createdBy: a.userID as never,
              tokenHint: tokenHint(token),
              createdAt: now,
              revokedAt: null,
              lastFetchedAt: null,
            });
            await em.flush();
            return { feed: feedInner, name: opt.name };
          });
          await withGlobal(orm, async (em) => {
            em.create(FeedTokenRow, {
              feedId: feed.id,
              tenantId: a.tenantID as never,
              tokenHash: hashToken(token),
              revokedAt: null,
            });
            await em.flush();
          });
          await syncRevokedTokens(a);
          await recordAudit(a, a.tenantID, {
            action: "calendar_feed.created",
            scopePath: a.grantedPaths[0] ?? "root",
            target: { type: "calendar_feed", id: feed.id, label: feed.label },
            changes: [{ field: "owner", after: ownerKey(owner), class: "internal" }],
            idempotencyKey: req.idempotencyKey,
          });
          const url = feedUrl(FEED_BASE_URL, feed.id as Id<"calendarFeed">, token);
          return {
            feed: feedWire(feed, name),
            url,
            webcalUrl: webcalUrl(url),
            googleUrl: googleSubscribeUrl(url),
          };
        },
      );
    }),
);

/** Mirrors revocations from the tenant table onto the global token table. */
async function syncRevokedTokens(a: AuthData & { tenantID: string }) {
  const orm = await getOrm();
  const revoked = await withTenant(orm, a, async (em) =>
    (await em.find(FeedRow, { createdBy: a.userID as never, revokedAt: { $ne: null } })).map(
      (f) => f.id,
    ),
  );
  if (!revoked.length) return;
  await withGlobal(orm, (em) =>
    em.nativeUpdate(
      FeedTokenRow,
      { feedId: { $in: revoked as never[] }, revokedAt: null },
      { revokedAt: new Date() },
    ),
  );
}

/** Revoke one of the caller's feeds (idempotent). */
export const revokeCalendarFeed = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/calendar/feeds/:id/revoke" },
  async ({ id }: { id: string }): Promise<CalendarFeedWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("schedule", a.tenantID);
      const orm = await getOrm();
      const { f, changed } = await withTenant(orm, a, async (em) => {
        const feed = await em.findOne(FeedRow, { id: id as never, createdBy: a.userID as never });
        if (!feed)
          throw coded.notFound("scheduling_calendar_link_not_found", "calendar link not found");
        if (feed.revokedAt) return { f: feed, changed: false };
        feed.revokedAt = new Date();
        await em.flush();
        return { f: feed, changed: true };
      });
      if (changed) {
        await syncRevokedTokens(a);
        await recordAudit(a, a.tenantID, {
          action: "calendar_feed.revoked",
          scopePath: a.grantedPaths[0] ?? "root",
          target: { type: "calendar_feed", id: f.id, label: f.label },
          dedupeKey: `calendar_feed.revoked:${f.id}`,
        });
      }
      return feedWire(f, "");
    }),
);

/** `POST /internal/scheduling/member-feeds/end` request. */
export interface EndMemberFeedsRequest {
  /** The person losing access (`usr_…`). */
  subjectUserId: string;
}

/**
 * Internal (identity's academy removal, ACA-2769 e1v): revoke every calendar feed link the person
 * made in the caller's academy. A feed is fetched with no sign-in (calendar apps can't send one),
 * so the membership check every signed-in request passes never runs on it: without this, a
 * removed guardian's family feed would keep naming their child's sessions, times and venues, and
 * a removed coach's feed their team's, for as long as the link lives. Bound by the caller's
 * AuthData for THAT academy (RLS); identity has already decided who may end whose access. Each
 * revocation is audited as the owner revoking it would be; a second call is a no-op.
 */
export const endMemberFeeds = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/scheduling/member-feeds/end",
    tags: ["writes-as-caller"],
  },
  async (req: EndMemberFeedsRequest): Promise<{ feedsRevoked: number }> =>
    guard(async () => {
      const a = tenantCaller();
      const subjectUuid = tryFromPublicId("user", req.subjectUserId);
      if (!subjectUuid) throw coded.invalidArgument("scheduling_invalid_argument", "a user id");
      const orm = await getOrm();
      const ended = await withTenant(orm, a, (em) =>
        em.execute<{ id: string; label: string }[]>(
          `UPDATE calendar_feeds SET revoked_at = now()
            WHERE tenant_id = ?::uuid AND created_by = ?::uuid AND revoked_at IS NULL
            RETURNING id::text AS id, label`,
          [fromPublicId("tenant", a.tenantID), subjectUuid],
        ),
      );
      if (!ended.length) return { feedsRevoked: 0 };
      const ids = ended.map((f) => toPublicId("calendarFeed", f.id));
      // The global token half too, so the link is dead even before the tenant row is read.
      await withGlobal(orm, (em) =>
        em.nativeUpdate(
          FeedTokenRow,
          { feedId: { $in: ids as never[] }, revokedAt: null },
          { revokedAt: new Date() },
        ),
      );
      for (const [i, f] of ended.entries())
        await recordAudit(a, a.tenantID, {
          action: "calendar_feed.revoked",
          scopePath: a.grantedPaths[0] ?? "root",
          target: { type: "calendar_feed", id: ids[i]!, label: f.label },
          reason: "creator no longer has access",
          dedupeKey: `calendar_feed.revoked:${ids[i]}`,
        });
      return { feedsRevoked: ended.length };
    }),
);

// --- the public .ics endpoint ----------------------------------------------------------------------

const KIND_LABEL = (kind: string, sportKey: string): string => {
  const t = (() => {
    try {
      return sport(sportKey as SportKey).terminology;
    } catch {
      return null;
    }
  })();
  if (kind === "match") return t?.event ?? "Match";
  if (kind === "training") return t?.training ?? "Training";
  if (kind === "trial") return "Trial";
  return "Private session";
};

async function feedSessions(em: EntityManager, f: Feed, now: Date): Promise<FeedSession[]> {
  const from = new Date(now.getTime() - 30 * DAY);
  const to = new Date(now.getTime() + 180 * DAY);
  const window = { startsAt: { $lt: to }, endsAt: { $gt: from } };
  let picked: { e: Event; names: string[] }[] = [];
  const owner = ownerFromRow(f);
  if (owner.kind === "team")
    picked = (await em.find(EventRow, { ...window, teamId: owner.teamId as never })).map((e) => ({
      e,
      names: [],
    }));
  else if (owner.kind === "coach")
    picked = (await em.find(EventRow, window))
      .filter((e) => e.coachStaffIds.includes(owner.staffId))
      .map((e) => ({ e, names: [] }));
  else {
    let kids: string[];
    if (owner.kind === "athlete") kids = [owner.athleteId];
    else {
      kids = (
        await em.find(PersonLinkRow, { userId: owner.userId as never, relation: "guardian" })
      ).map((l) => l.targetId);
    }
    const roster = kids.length
      ? await em.find(RosterRow, { athleteId: { $in: kids as never[] } })
      : [];
    const byTeam = new Map<string, string[]>();
    for (const r of roster) byTeam.set(r.teamId, [...(byTeam.get(r.teamId) ?? []), r.firstName]);
    picked = byTeam.size
      ? (
          await em.find(EventRow, { ...window, teamId: { $in: [...byTeam.keys()] as never[] } })
        ).map((e) => ({
          e,
          names: byTeam.get(e.teamId) ?? [],
        }))
      : [];
  }
  const teams = new Map(
    (
      await em.find(TeamRow, {
        id: { $in: [...new Set(picked.map((p) => p.e.teamId))] as never[] },
      })
    ).map((t) => [t.id as string, t]),
  );
  return picked.map(({ e, names }) => ({
    id: e.id,
    start: e.startsAt.toISOString(),
    end: e.endsAt.toISOString(),
    status: e.status as FeedSession["status"],
    kindLabel: KIND_LABEL(e.kind, e.sportKey),
    teamName: teams.get(e.teamId)?.name ?? "",
    venue: e.venue,
    version: e.version,
    updatedAt: e.updatedAt.toISOString(),
    firstNames: names,
  }));
}

function sameHash(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** The module gate a feed passes once its token resolves it to an academy (ACA-2630). */
export type FeedGate = (tenantId: string) => Promise<void>;

/** A feed whose right token was presented but that serves nothing any more: answered 410. */
export const FEED_GONE = "gone";

/** What one feed render answers: the ICS body, null (404: unknown or wrong token) or gone (410). */
export type FeedRender = string | null | typeof FEED_GONE;

/** Is this a gate refusal (`module_off`, a failed precondition)? Anything else is rethrown. */
export function isModuleRefusal(e: unknown): boolean {
  return (
    typeof e === "object" && e !== null && (e as { code?: unknown }).code === "failed_precondition"
  );
}

/**
 * The feed body for `/feeds/<feedId>/<token>.ics`: null for an unknown or wrong-token feed (the
 * caller answers each with the same 404), FEED_GONE (410) for a revoked one or one whose academy
 * refuses `schedule` (ACA-3064). The token is checked first, so only its holder ever sees a 410.
 * Once the token resolves the feed to its academy, `admit` decides for that academy (nobody is
 * signed in): a refusal answers FEED_GONE before anything else is read.
 */
export async function renderFeedIcs(
  feedId: string,
  file: string,
  admit: FeedGate,
): Promise<FeedRender> {
  if (!tryFromPublicId("calendarFeed", feedId) || !file.endsWith(".ics")) return null;
  const token = decodeURIComponent(file.slice(0, -4));
  const orm = await getOrm();
  const tok = await withGlobal(orm, (em) => em.findOne(FeedTokenRow, { feedId: feedId as never }));
  if (!tok || !sameHash(tok.tokenHash, hashToken(token))) return null;
  if (tok.revokedAt) return FEED_GONE;
  try {
    await admit(tok.tenantId);
  } catch (e) {
    if (isModuleRefusal(e)) return FEED_GONE;
    throw e;
  }
  const now = new Date();
  return withTenant(orm, { tenantID: tok.tenantId }, async (em): Promise<FeedRender> => {
    const f = await em.findOne(FeedRow, { id: feedId as never });
    if (!f) return null;
    if (f.revokedAt) return FEED_GONE;
    f.lastFetchedAt = now;
    const cal = await loadCalendar(tok.tenantId);
    const sessions = await feedSessions(em, f, now);
    await em.flush();
    return buildIcs({
      name: `${f.label} · Academorix`,
      timeZone: cal.timeZone,
      events: feedEvents(sessions),
      now,
    });
  });
}

/**
 * Limits for the public feed: fetches per feed id (a subscribed calendar polls every few hours;
 * this caps a leaked link being hammered), and misses per address (a guesser). Valid fetches do
 * not count against an address: Google / Microsoft fetch every subscriber's feed from a few
 * shared addresses.
 */
export const FEED_LIMITS = {
  feed: { bucket: "feed-fetch", max: 30, windowMs: 60_000 },
  missIp: { bucket: "feed-miss-ip", max: 30, windowMs: 60_000 },
} as const satisfies Record<string, RateLimitRule>;

/**
 * A feed's render behind FEED_LIMITS: the ICS body, `null` (404), FEED_GONE (410, the right token:
 * never counted as a miss) or "limited" (exported for tests).
 */
export async function limitedFeedIcs(
  feedId: string,
  file: string,
  ip: string,
  render: (feedId: string, file: string) => Promise<FeedRender>,
  now = Date.now(),
): Promise<FeedRender | "limited"> {
  const perIp = !skipIp(ip);
  if (perIp && (await spent(feedCounters, FEED_LIMITS.missIp, ip, now))) return "limited";
  if (!(await consume(feedCounters, FEED_LIMITS.feed, feedId, now)).allowed) return "limited";
  let body: FeedRender;
  try {
    body = await render(feedId, file);
  } catch {
    body = null;
  }
  if (!body && perIp) await countMiss(feedCounters, FEED_LIMITS.missIp, ip, now);
  return body;
}

/** The 410 words of a feed that serves nothing any more (revoked, or schedule is off). */
export const FEED_GONE_TEXT =
  "This calendar link no longer works. Open the Academorix app and add your calendar again.";

/** Writes one feed answer: the ICS body, 404 for any miss, 410 when gone, 429 when limited. */
function writeFeed(res: ServerResponse, r: FeedRender | "limited"): void {
  if (r === FEED_GONE) {
    res.statusCode = 410;
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.end(FEED_GONE_TEXT);
    return;
  }
  if (r === "limited") {
    res.statusCode = 429;
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.setHeader("Retry-After", "60");
    res.end(RATE_LIMITED);
    return;
  }
  if (!r) {
    res.statusCode = 404;
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.end("Calendar not found");
    return;
  }
  res.statusCode = 200;
  res.setHeader("Content-Type", "text/calendar; charset=utf-8");
  res.setHeader("Cache-Control", "private, max-age=300");
  res.end(r);
}

const admitSchedule: FeedGate = (tenantId) => gate.requireModuleForAcademy("schedule", tenantId);

/**
 * The feed id and token of a `GET /feeds/<feedId>.ics?t=<token>` request URL (exported for tests),
 * or null when it is not that shape. The token is read from the QUERY only.
 */
export function feedQueryParts(
  requestUrl: string | undefined,
): { feedId: string; token: string } | null {
  const url = new URL(requestUrl ?? "", "http://feed.invalid");
  const m = /^\/feeds\/([^/]+)\.ics$/.exec(url.pathname);
  const token = url.searchParams.get(FEED_TOKEN_PARAM);
  if (!m || !token) return null;
  return { feedId: decodeURIComponent(m[1]!), token };
}

/**
 * `GET /feeds/<feedId>.ics?t=<token>` — PUBLIC BY DESIGN: calendar apps subscribe without
 * credentials and can only GET a URL, so the token (hashed at rest, revocable) rides the QUERY of
 * this sensitive raw endpoint (ACA-2952 trace leak f2, CTO 1 Dec 2026). Encore records the request
 * path (`uri.path()`: `/feeds/cal_….ics`, api/endpoint.rs:724) and writes '<redacted>' for the
 * payload of a sensitive endpoint (trace/protocol.rs:228, :262); the query is never written. Every
 * miss is the same 404. The feed's own academy answers the `schedule` gate (ACA-2630): open on
 * purpose in flags.gates.ts, the handler checks the token, then the gate (410 when off or revoked).
 */
export const calendarFeedIcsByQuery = api.raw(
  { expose: true, auth: false, method: "GET", path: "/feeds/:feedId", sensitive: true },
  async (req, res) => {
    const parts = feedQueryParts(req.url);
    const r = await limitedFeedIcs(
      parts?.feedId ?? "",
      parts ? `${parts.token}.ics` : "",
      clientIpFrom(req.headers),
      (feedId, file) => renderFeedIcs(feedId, file, admitSchedule),
    );
    writeFeed(res, r);
  },
);

/** What the old path form answers at `now` (exported for tests): serve inside the window, else 410. */
export const legacyFeedServes = (now: Date): boolean => legacyOpen("calendarFeed", now);

/**
 * `GET /feeds/:feedId/:token` — LEGACY (trace leak f2, CTO 1 Dec 2026: a compatibility window).
 * Subscriptions made before the query form keep this URL in the family's calendar app, which can
 * only GET it. It keeps serving through 2027-01-31 (lib/legacy-window.ts `calendarFeed`, policy
 * `tokenPaths.legacy`); each fetch marks the feed (`feedOldLinkFetches`, by feed id) so the app
 * shows "Update your calendar link". After the window it answers 410 and the route is deleted. The
 * path it is called on is recorded by Encore: its trace sampling is 0% for the window
 * (apps/academorix/docs/src/internal/runbooks/trace-leak-legacy-rows.md).
 */
export const calendarFeedIcs = api.raw(
  { expose: true, auth: false, method: "GET", path: "/feeds/:feedId/:token", sensitive: true },
  async (req, res) => {
    if (!legacyFeedServes(new Date())) {
      res.statusCode = 410;
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.end("This calendar link has ended. Open the Academorix app and add your calendar again.");
      return;
    }
    const parts = (req.url ?? "").split("?")[0]!.split("/").filter(Boolean);
    const feedId = parts.at(-2) ?? "";
    const r = await limitedFeedIcs(
      feedId,
      parts.at(-1) ?? "",
      clientIpFrom(req.headers),
      (id, file) => renderFeedIcs(id, file, admitSchedule),
    );
    if (r && r !== "limited" && r !== FEED_GONE)
      await feedOldLinkFetches.set({ feedId }, 1).catch(() => undefined);
    writeFeed(res, r);
  },
);
