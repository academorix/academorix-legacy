// Academorix file contract:
// Purpose: the Vision data platform's endpoints (ADR 0080): a match's analytics and a recompute request, a team's and a player's season from the aggregates, and the text search that answers cited moments.
// Boundary: the coach of the team only (competition's answer, as the caller); behind `video.analysis.dataPlatform` (off: not_found); a player appears only while consented and on the team's roster (re-read on every call); RLS keeps the academy's own rows.
// Runtime: encore service (video-analysis)
// Governing contract: apps/academorix/docs/src/internal/adr/0080-vision-data-platform.md

import { tryFromPublicId, withTenant } from "@academorix/db";
import { isVideoSeasonKey, videoConfident, videoSeasonKey } from "@academorix/domain";
import { api, APIError, type Header, type Query } from "encore.dev/api";

import { guard } from "../../../../../../platform/service-kit/errors";
import {
  coachedFixture,
  consentedAthletes,
  dataPlatformOn,
  NOT_FOUND,
  type CoachedFixture,
} from "../../match_analysis/services/access.service";
import {
  caller,
  coachedMatch,
  once,
  scopeOf,
  type Caller,
} from "../../match_analysis/actions/api.action";
import { recordAudit } from "./audit-publish.function";
import {
  VideoMatchRow,
  VideoTrackIdentityRow,
  type VideoMatch,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import {
  VideoNetworkMetricRow,
  VideoPassEdgeRow,
  VideoPlayerAggregateRow,
  VideoPlayerWindowAggregateRow,
  VideoSeasonAggregateRow,
  VideoTeamAggregateRow,
  VideoTogetherEdgeRow,
  VideoTrackingStoreRow,
  VideoWindowMetricRow,
  type VideoSeasonAggregate,
} from "./platform-entities";
import type {
  VideoAthleteAnalyticsWire,
  VideoMatchAnalyticsWire,
  VideoMatchFigureWire,
  VideoRecomputeWire,
  VideoSearchWire,
  VideoSeasonFigureWire,
  VideoTeamAnalyticsWire,
} from "./platform-wire";
import { MAX_RESULTS, searchMoments } from "./search";
import { embedText, textOnlyRefusal } from "./search-embed";
import { requestRecompute } from "./tracking-jobs";

type Em = Parameters<Parameters<typeof withTenant>[2]>[0];

/** The flag on, else not_found (the endpoints do not exist for this academy). */
async function requireDataPlatformOn(a: Caller): Promise<void> {
  if (!(await dataPlatformOn(a))) throw APIError.notFound(NOT_FOUND);
}

/**
 * The team, when the caller coaches it: competition answers for the team's latest analysed match's
 * fixture, as the caller (a team with no analysed match has nothing here: not_found).
 */
async function coachedTeam(a: Caller, teamId: string): Promise<CoachedFixture> {
  if (typeof teamId !== "string" || !tryFromPublicId("team", teamId))
    throw APIError.notFound(NOT_FOUND);
  const m = await withTenant(await getOrm(), a, (em) =>
    em.findOne(VideoMatchRow, { teamId }, { orderBy: { startsAt: "desc" } }),
  );
  if (!m) throw APIError.notFound(NOT_FOUND);
  const fixture = await coachedFixture(a, String(m.fixtureId));
  if (fixture.teamId !== teamId) throw APIError.notFound(NOT_FOUND);
  return fixture;
}

function seasonOf(season: string | undefined): string {
  if (season === undefined || season === "") return videoSeasonKey(new Date());
  if (!isVideoSeasonKey(season)) throw APIError.invalidArgument("season is like 2026/27");
  return season;
}

const storeWire = (s: {
  state: string;
  rowCount?: number | null;
  recomputedAt?: Date | null;
  recomputeWanted: boolean;
  expiresAt: Date;
  deletedReason?: string | null;
}): VideoMatchAnalyticsWire["trackingStore"] => ({
  state:
    s.state === "rewrite_pending"
      ? "rewrite_pending"
      : s.state === "deleted"
        ? "deleted"
        : "stored",
  rows: s.rowCount ?? null,
  recomputedAt: s.recomputedAt ? s.recomputedAt.toISOString() : null,
  recomputeWanted: s.recomputeWanted,
  expiresAt: s.expiresAt.toISOString(),
  deletedReason: s.deletedReason ?? null,
});

/** A match's analytics, inside the caller's tenant transaction. */
async function matchAnalytics(
  em: Em,
  m: VideoMatch,
  consented: ReadonlySet<string>,
): Promise<VideoMatchAnalyticsWire> {
  const matchId = m.id;
  const store = await em.findOne(VideoTrackingStoreRow, { matchId });
  const tracks = (
    await em.find(VideoTrackIdentityRow, { matchId }, { orderBy: { trackId: "asc" } })
  )
    .filter((t) => t.teamSide === m.teamSide)
    .map((t) => {
      const ath = t.athleteId ? String(t.athleteId) : null;
      return {
        trackId: t.trackId,
        shirtNumber: t.shirtNumber ?? null,
        athleteId: ath !== null && consented.has(ath) ? ath : null,
      };
    });
  const windows = await em.find(
    VideoWindowMetricRow,
    { matchId },
    { orderBy: [{ trackId: "asc" }, { startMs: "asc" }, { metric: "asc" }] },
  );
  const passes = await em.find(VideoPassEdgeRow, { matchId }, { orderBy: [{ period: "asc" }] });
  const together = await em.find(
    VideoTogetherEdgeRow,
    { matchId },
    { orderBy: [{ period: "asc" }] },
  );
  const network = await em.find(
    VideoNetworkMetricRow,
    { matchId },
    { orderBy: [{ period: "asc" }] },
  );
  const sources = new Set([...windows, ...passes, ...together, ...network].map((r) => r.source));
  return {
    matchId: String(m.id),
    status: m.status,
    teamSide: m.teamSide,
    durationS: m.durationS ?? null,
    seasonKey: videoSeasonKey(m.startsAt),
    source: sources.has("worker") ? "worker" : sources.has("sample") ? "sample" : null,
    trackingStore: store ? storeWire(store) : null,
    tracks,
    windows: windows.map((w) => ({
      trackId: w.trackId,
      startMs: w.startMs,
      metric: w.metric,
      value: w.value,
      confidence: w.confidence,
      confident: videoConfident(w.confidence),
    })),
    passEdges: passes.map((e) => ({
      fromTrackId: e.fromTrackId,
      toTrackId: e.toTrackId,
      period: e.period,
      count: e.passCount,
    })),
    togetherEdges: together.map((e) => ({
      aTrackId: e.aTrackId,
      bTrackId: e.bTrackId,
      period: e.period,
      seconds: e.seconds,
    })),
    network: network.map((n) => ({
      trackId: n.trackId ?? null,
      period: n.period,
      metric: n.metric,
      value: n.value,
    })),
  };
}

async function rosterConsented(a: Caller, fixture: CoachedFixture): Promise<Set<string>> {
  return new Set(
    await consentedAthletes(
      a,
      fixture.roster.map((r) => r.athleteId),
    ),
  );
}

/** A match's windows, edges and network numbers, and where its tracking file stands. */
export const videoMatchAnalytics = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/video/matches/:id/analytics",
  },
  async ({ id }: { id: string }): Promise<VideoMatchAnalyticsWire> =>
    guard(async () => {
      const a = await caller();
      await requireDataPlatformOn(a);
      const { m, fixture } = await coachedMatch(a, id);
      const consented = await rosterConsented(a, fixture);
      return withTenant(await getOrm(), a, (em) => matchAnalytics(em, m, consented));
    }),
);

/**
 * Work a match's numbers out again from its tracking file (a new metric for a past match, or the
 * numbers per period after the periods were marked), on the Doha CPU job; a match the fake runner
 * analysed gets the shared results. No GPU, no new analysis.
 */
export const recomputeVideoMatch = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/video/matches/:id/recompute",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
  }): Promise<VideoRecomputeWire> =>
    guard(async () => {
      const a = await caller();
      await requireDataPlatformOn(a);
      const { m, fixture } = await coachedMatch(a, req.id);
      return once(a, `recomputeVideoMatch:${m.id}`, req.idempotencyKey, async () => {
        const outcome = await requestRecompute(a, m);
        // Ids and the outcome word only (no number, no name).
        await recordAudit(a, a.tenantID, {
          action: "video_match.recomputed",
          scopePath: scopeOf(a),
          target: { type: "video_match", id: m.id, label: "match video" },
          changes: [{ field: "outcome", after: outcome, class: "internal" }],
          idempotencyKey: req.idempotencyKey,
        });
        const consented = await rosterConsented(a, fixture);
        const analytics = await withTenant(await getOrm(), a, async (em) =>
          matchAnalytics(em, await em.findOneOrFail(VideoMatchRow, { id: m.id }), consented),
        );
        return { outcome, analytics };
      });
    }),
);

const seasonWire = (r: VideoSeasonAggregate): VideoSeasonFigureWire => ({
  athleteId: r.athleteId ? String(r.athleteId) : null,
  metric: r.metric,
  matches: r.matches,
  total: r.total,
  best: r.best,
  average: r.average,
  sample: r.sample,
});

async function matchFacts(em: Em, ids: readonly string[]) {
  const rows = ids.length ? await em.find(VideoMatchRow, { id: { $in: [...new Set(ids)] } }) : [];
  return new Map(
    rows.map((m) => [
      String(m.id),
      { fixtureId: String(m.fixtureId), startsAt: m.startsAt.toISOString() },
    ]),
  );
}

/**
 * A team's season: the team's figures, its consented players' figures and each approved match's
 * whole-match figures (a match's periods and windows are on the match's own board).
 */
export const videoTeamAnalytics = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/video/teams/:teamId/analytics",
  },
  async (req: { teamId: string; season?: Query<string> }): Promise<VideoTeamAnalyticsWire> =>
    guard(async () => {
      const a = await caller();
      await requireDataPlatformOn(a);
      const fixture = await coachedTeam(a, req.teamId);
      const seasonKey = seasonOf(req.season);
      const consented = await rosterConsented(a, fixture);
      return withTenant(await getOrm(), a, async (em) => {
        const season = await em.find(
          VideoSeasonAggregateRow,
          { teamId: req.teamId, seasonKey },
          { orderBy: [{ metric: "asc" }] },
        );
        const rows = await em.find(
          VideoTeamAggregateRow,
          { teamId: req.teamId, seasonKey, period: 0 },
          { orderBy: [{ matchId: "asc" }, { metric: "asc" }] },
        );
        const facts = await matchFacts(
          em,
          rows.map((r) => String(r.matchId)),
        );
        const matches: VideoMatchFigureWire[] = rows.flatMap((r) => {
          const f = facts.get(String(r.matchId));
          return f
            ? [
                {
                  matchId: String(r.matchId),
                  fixtureId: f.fixtureId,
                  startsAt: f.startsAt,
                  sample: r.sample,
                  period: r.period,
                  metric: r.metric,
                  value: r.value,
                  players: r.players,
                  confidence: null,
                },
              ]
            : [];
        });
        return {
          teamId: req.teamId,
          seasonKey,
          team: season.filter((r) => !r.athleteId).map(seasonWire),
          players: season
            .filter((r) => r.athleteId && consented.has(String(r.athleteId)))
            .map(seasonWire),
          matches,
        };
      });
    }),
);

/**
 * A player's season in one team: their figures and each approved match's whole-match figures; with
 * `matchId`, that match's figures per period and its 5-minute windows.
 */
export const videoAthleteAnalytics = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "GET",
    path: "/video/athletes/:athleteId/analytics",
  },
  async (req: {
    athleteId: string;
    teamId: Query<string>;
    season?: Query<string>;
    matchId?: Query<string>;
  }): Promise<VideoAthleteAnalyticsWire> =>
    guard(async () => {
      const a = await caller();
      await requireDataPlatformOn(a);
      if (typeof req.athleteId !== "string" || !tryFromPublicId("athlete", req.athleteId))
        throw APIError.notFound(NOT_FOUND);
      const fixture = await coachedTeam(a, req.teamId);
      const seasonKey = seasonOf(req.season);
      // On the roster and consented now, else nothing exists here for the caller.
      if (!fixture.roster.some((r) => r.athleteId === req.athleteId))
        throw APIError.notFound(NOT_FOUND);
      if (!(await rosterConsented(a, fixture)).has(req.athleteId))
        throw APIError.notFound(NOT_FOUND);
      if (req.matchId !== undefined && !tryFromPublicId("videoMatch", req.matchId))
        throw APIError.notFound(NOT_FOUND);
      const one = req.matchId;
      return withTenant(await getOrm(), a, async (em) => {
        const scope = { athleteId: req.athleteId, teamId: req.teamId, seasonKey };
        const season = await em.find(VideoSeasonAggregateRow, scope, {
          orderBy: [{ metric: "asc" }],
        });
        const rows = await em.find(
          VideoPlayerAggregateRow,
          one !== undefined ? { ...scope, matchId: one } : { ...scope, period: 0 },
          { orderBy: [{ matchId: "asc" }, { period: "asc" }, { metric: "asc" }] },
        );
        const windows =
          one !== undefined
            ? await em.find(
                VideoPlayerWindowAggregateRow,
                { ...scope, matchId: one },
                { orderBy: [{ startMs: "asc" }, { metric: "asc" }] },
              )
            : [];
        const facts = await matchFacts(
          em,
          rows.map((r) => String(r.matchId)),
        );
        return {
          athleteId: req.athleteId,
          teamId: req.teamId,
          seasonKey,
          season: season.map(seasonWire),
          matches: rows.flatMap((r) => {
            const f = facts.get(String(r.matchId));
            return f
              ? [
                  {
                    matchId: String(r.matchId),
                    fixtureId: f.fixtureId,
                    startsAt: f.startsAt,
                    sample: r.sample,
                    period: r.period,
                    metric: r.metric,
                    value: r.value,
                    players: 1,
                    confidence: r.confidence,
                  },
                ]
              : [];
          }),
          windows: windows.map((w) => ({
            matchId: String(w.matchId),
            startMs: w.startMs,
            metric: w.metric,
            value: w.value,
            confidence: w.confidence,
          })),
        };
      });
    }),
);

/**
 * Find moments by text across a team's analysed matches (or one match, or one consented player's
 * moments): event descriptions, coach tags and notes, playlist titles. Every result cites the match
 * and the window to play.
 */
export const searchVideoMoments = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/video/search" },
  async (req: {
    teamId: Query<string>;
    q: Query<string>;
    matchId?: Query<string>;
    athleteId?: Query<string>;
    limit?: Query<number>;
  }): Promise<VideoSearchWire> =>
    guard(async () => {
      const a = await caller();
      await requireDataPlatformOn(a);
      const query = typeof req.q === "string" ? req.q.trim() : "";
      if (query.length > 200) throw APIError.invalidArgument("a search is at most 200 characters");
      const refused = textOnlyRefusal(query);
      if (refused) throw APIError.invalidArgument(refused);
      if (embedText(query).every((x) => x === 0))
        throw APIError.invalidArgument("type a word to search for");
      const fixture = await coachedTeam(a, req.teamId);
      const consented = await rosterConsented(a, fixture);
      if (req.matchId !== undefined && !tryFromPublicId("videoMatch", req.matchId))
        throw APIError.notFound(NOT_FOUND);
      if (req.athleteId !== undefined) {
        if (!tryFromPublicId("athlete", req.athleteId) || !consented.has(req.athleteId))
          throw APIError.notFound(NOT_FOUND);
      }
      const limit = Math.max(1, Math.min(MAX_RESULTS, Math.floor(Number(req.limit ?? 10)) || 10));
      return withTenant(await getOrm(), a, async (em) => {
        const found = await searchMoments(em, {
          teamId: req.teamId,
          query,
          ...(req.matchId !== undefined ? { matchId: req.matchId } : {}),
          ...(req.athleteId !== undefined ? { athleteId: req.athleteId } : {}),
          limit,
        });
        const facts = await matchFacts(
          em,
          found.map((r) => r.matchId),
        );
        return {
          query,
          results: found.flatMap((r) => {
            const f = facts.get(r.matchId);
            return f
              ? [
                  {
                    matchId: r.matchId,
                    fixtureId: f.fixtureId,
                    startsAt: f.startsAt,
                    sourceKind: r.sourceKind,
                    sourceId: r.sourceId,
                    tMs: r.tMs,
                    durationMs: r.durationMs,
                    trackId: r.trackId,
                    athleteId: r.athleteId && consented.has(r.athleteId) ? r.athleteId : null,
                    text: r.text,
                    score: r.score,
                  },
                ]
              : [];
          }),
        };
      });
    }),
);
