// Academorix file contract:
// Purpose: the Vision text search (ADR 0080 decision 6): building a match's search entries (events, tagged moments, playlists and their items) with their text vectors, and answering a coach's query with cited moments from pgvector's HNSW index.
// Boundary: runs in the caller's tenant transaction (RLS); text only (search-embed.ts refuses anything else); an entry names no one in its event text, carries our track and the athlete it was linked to (for the filter and the erasure), never an opponent.
// Runtime: encore service (video-analysis)
// Governing contract: apps/academorix/docs/src/internal/adr/0080-vision-data-platform.md

import { fromPublicId, toPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { dataPlatformOn } from "../../match_analysis/services/access.service";
import { getOrm } from "../../../database/orm";

import {
  VideoEventRow,
  VideoMatchRow,
  VideoTrackIdentityRow,
  type VideoMatch,
} from "../../../database/entities/entities";
import {
  VideoPlaylistItemRow,
  VideoPlaylistRow,
  VideoTagMarkRow,
  VideoTagRow,
} from "./match-data-entities";
import { EMBEDDER, embedText, textOnlyRefusal, vectorLiteral } from "./search-embed";
import {
  eventSearchText,
  eventWindow,
  markSearchText,
  playlistItemSearchText,
  playlistSearchText,
  type SearchSourceKind,
} from "./search-text";

type Em = EntityManager;

/** Insert at most this many entries per statement. */
const CHUNK = 200;
/** How many nearest entries the index looks at (more than any page asks for). */
const EF_SEARCH = 100;
export const MAX_RESULTS = 20;

interface Entry {
  kind: SearchSourceKind;
  sourceId: string;
  tMs: number;
  durationMs: number;
  trackId: string | null;
  athleteId: string | null;
  body: string;
}

/** Which sources to index again (a mutation names its own); `all` rebuilds the match. */
export interface Sources {
  events?: readonly string[];
  marks?: readonly string[];
  /** Every playlist of the match and its items (a few rows; a removed mark takes items with it). */
  playlists?: boolean;
  /** Everything of the match (the periods were marked again: every event's text changed). */
  all?: boolean;
}

const sideOf = (m: VideoMatch, side: string | null): "ours" | "theirs" | null =>
  side === "home" || side === "away" ? (side === m.teamSide ? "ours" : "theirs") : null;

async function linkedAthletes(em: Em, matchId: string): Promise<Map<string, string>> {
  const tracks = await em.find(VideoTrackIdentityRow, { matchId, athleteId: { $ne: null } });
  const out = new Map<string, string>();
  for (const t of tracks) if (t.athleteId) out.set(t.trackId, String(t.athleteId));
  return out;
}

async function eventEntries(
  em: Em,
  m: VideoMatch,
  ids: readonly string[] | null,
  athletes: Map<string, string>,
): Promise<Entry[]> {
  const rows = await em.find(VideoEventRow, {
    matchId: m.id,
    removedAt: null,
    ...(ids ? { id: { $in: [...ids] } } : {}),
  });
  return rows.map((e) => ({
    kind: "event" as const,
    sourceId: String(e.id),
    ...eventWindow(e.tMs),
    trackId: e.trackId ?? null,
    athleteId: e.trackId ? (athletes.get(e.trackId) ?? null) : null,
    body: eventSearchText({
      kind: e.kind,
      outcome: e.outcome ?? null,
      direction: e.direction ?? null,
      setPiece: e.setPiece ?? null,
      side: sideOf(m, e.side ?? null),
      period: e.period ?? null,
      byCoach: e.source !== "detected",
    }),
  }));
}

async function markEntries(
  em: Em,
  m: VideoMatch,
  ids: readonly string[] | null,
  athletes: Map<string, string>,
): Promise<Entry[]> {
  const marks = await em.find(VideoTagMarkRow, {
    matchId: m.id,
    ...(ids ? { id: { $in: [...ids] } } : {}),
  });
  if (!marks.length) return [];
  const tags = await em.find(VideoTagRow, { id: { $in: marks.map((x) => x.tagId) } });
  const byId = new Map(tags.map((t) => [String(t.id), t]));
  return marks.flatMap((x) => {
    const tag = byId.get(String(x.tagId));
    if (!tag) return [];
    return [
      {
        kind: "tag_mark" as const,
        sourceId: String(x.id),
        tMs: x.tMs,
        durationMs: x.durationMs,
        trackId: x.trackId ?? null,
        athleteId: x.trackId ? (athletes.get(x.trackId) ?? null) : null,
        body: markSearchText(
          { name: tag.name ?? null, presetKey: tag.presetKey ?? null },
          x.note ?? null,
        ),
      },
    ];
  });
}

async function playlistEntries(
  em: Em,
  m: VideoMatch,
  athletes: Map<string, string>,
): Promise<Entry[]> {
  const lists = await em.find(VideoPlaylistRow, { matchId: m.id });
  if (!lists.length) return [];
  const items = await em.find(
    VideoPlaylistItemRow,
    { playlistId: { $in: lists.map((p) => p.id) } },
    { orderBy: { position: "asc" } },
  );
  const marks = items.length
    ? await em.find(VideoTagMarkRow, { id: { $in: items.map((i) => i.markId) } })
    : [];
  const markById = new Map(marks.map((x) => [String(x.id), x]));
  const out: Entry[] = [];
  for (const p of lists) {
    const mine = items.filter((i) => String(i.playlistId) === String(p.id));
    const first = mine.map((i) => markById.get(String(i.markId))).find((x) => x !== undefined);
    out.push({
      kind: "playlist",
      sourceId: String(p.id),
      tMs: first ? first.tMs : 0,
      durationMs: first ? first.durationMs : 0,
      trackId: null,
      athleteId: null,
      body: playlistSearchText(p.title, p.note ?? null),
    });
    for (const i of mine) {
      const mark = markById.get(String(i.markId));
      if (!i.note || !mark) continue;
      out.push({
        kind: "playlist_item",
        sourceId: String(i.id),
        tMs: mark.tMs,
        durationMs: mark.durationMs,
        trackId: mark.trackId ?? null,
        athleteId: mark.trackId ? (athletes.get(mark.trackId) ?? null) : null,
        body: playlistItemSearchText(p.title, i.note),
      });
    }
  }
  return out;
}

async function insertEntries(em: Em, m: VideoMatch, entries: readonly Entry[]): Promise<number> {
  const kept = entries.filter((e) => textOnlyRefusal(e.body) === null);
  const mu = fromPublicId("videoMatch", String(m.id));
  const tu = fromPublicId("team", String(m.teamId));
  for (let i = 0; i < kept.length; i += CHUNK) {
    const chunk = kept.slice(i, i + CHUNK);
    const values: string[] = [];
    const params: (string | number | null)[] = [];
    for (const e of chunk) {
      values.push(
        "(gen_random_uuid(), NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?::uuid, ?::uuid, ?, ?, ?, ?, ?, ?::uuid, ?, ?, ?::vector, now())",
      );
      params.push(
        mu,
        tu,
        e.kind,
        e.sourceId,
        e.tMs,
        e.durationMs,
        e.trackId,
        e.athleteId ? fromPublicId("athlete", e.athleteId) : null,
        e.body,
        EMBEDDER,
        vectorLiteral(embedText(e.body)),
      );
    }
    await em.execute(
      `INSERT INTO video_search_entries
         (id, tenant_id, match_id, team_id, source_kind, source_id, t_ms, duration_ms, track_id,
          athlete_id, body, embedder, text_embedding, created_at)
       VALUES ${values.join(", ")}`,
      params,
    );
  }
  return kept.length;
}

/** Rebuild every search entry of a match (after an analysis, approval, a withdrawal). */
export async function reindexMatch(em: Em, matchId: string): Promise<number> {
  const m = await em.findOne(VideoMatchRow, { id: matchId });
  if (!m) return 0;
  const mu = fromPublicId("videoMatch", matchId);
  await em.execute("DELETE FROM video_search_entries WHERE match_id = ?", [mu]);
  const athletes = await linkedAthletes(em, matchId);
  const entries = [
    ...(await eventEntries(em, m, null, athletes)),
    ...(await markEntries(em, m, null, athletes)),
    ...(await playlistEntries(em, m, athletes)),
  ];
  return insertEntries(em, m, entries);
}

/** `?, ?, …` for a list of bindings. */
const placeholders = (ids: readonly string[]) => ids.map(() => "?").join(", ");

/** Rebuild the entries of the sources a mutation changed (a gone source keeps none). */
export async function reindexSources(em: Em, matchId: string, sources: Sources): Promise<number> {
  if (sources.all) return reindexMatch(em, matchId);
  const m = await em.findOne(VideoMatchRow, { id: matchId });
  if (!m) return 0;
  const mu = fromPublicId("videoMatch", matchId);
  const athletes = await linkedAthletes(em, matchId);
  const entries: Entry[] = [];
  if (sources.events?.length) {
    await em.execute(
      `DELETE FROM video_search_entries WHERE match_id = ? AND source_kind = 'event' AND source_id IN (${placeholders(sources.events)})`,
      [mu, ...sources.events],
    );
    entries.push(...(await eventEntries(em, m, sources.events, athletes)));
  }
  if (sources.marks?.length) {
    await em.execute(
      `DELETE FROM video_search_entries WHERE match_id = ? AND source_kind = 'tag_mark' AND source_id IN (${placeholders(sources.marks)})`,
      [mu, ...sources.marks],
    );
    entries.push(...(await markEntries(em, m, sources.marks, athletes)));
  }
  if (sources.playlists) {
    await em.execute(
      "DELETE FROM video_search_entries WHERE match_id = ? AND source_kind IN ('playlist', 'playlist_item')",
      [mu],
    );
    entries.push(...(await playlistEntries(em, m, athletes)));
  }
  return insertEntries(em, m, entries);
}

/**
 * A coach changed an event, a tagged moment or a playlist (events-api.ts, library-api.ts): its
 * entries are rebuilt in a transaction of their own, only while the flag is on.
 */
export async function reindexAfterChange(
  a: AuthData & { tenantID: string },
  matchId: string,
  sources: Sources,
): Promise<void> {
  if (!(await dataPlatformOn(a))) return;
  await withTenant(await getOrm(), a, (em) => reindexSources(em, matchId, sources));
}

/** One cited moment the search found. */
export interface FoundMoment {
  matchId: string;
  sourceKind: SearchSourceKind;
  sourceId: string;
  tMs: number;
  durationMs: number;
  trackId: string | null;
  athleteId: string | null;
  text: string;
  score: number;
}

const KINDS: readonly SearchSourceKind[] = ["event", "tag_mark", "playlist", "playlist_item"];

/**
 * The entries nearest to a query, for one team (and optionally one match or one athlete), best
 * first. The caller has checked the coach; RLS keeps the academy's own rows only.
 */
export async function searchMoments(
  em: Em,
  q: { teamId: string; query: string; matchId?: string; athleteId?: string; limit: number },
): Promise<FoundMoment[]> {
  const vector = vectorLiteral(embedText(q.query));
  const where = ["e.team_id = ?"];
  const params: (string | number)[] = [vector, fromPublicId("team", q.teamId)];
  if (q.matchId) {
    where.push("e.match_id = ?");
    params.push(fromPublicId("videoMatch", q.matchId));
  }
  if (q.athleteId) {
    where.push("e.athlete_id = ?");
    params.push(fromPublicId("athlete", q.athleteId));
  }
  params.push(vector, Math.max(1, Math.min(MAX_RESULTS, q.limit)));
  await em.execute(`SET LOCAL hnsw.ef_search = ${EF_SEARCH}`);
  const rows = await em.execute<
    {
      match_id: string;
      source_kind: string;
      source_id: string;
      t_ms: number;
      duration_ms: number;
      track_id: string | null;
      athlete_id: string | null;
      body: string;
      score: number | string;
    }[]
  >(
    `SELECT e.match_id::text AS match_id, e.source_kind, e.source_id, e.t_ms, e.duration_ms, e.track_id,
            e.athlete_id::text AS athlete_id, e.body, 1 - (e.text_embedding <=> ?::vector) AS score
       FROM video_search_entries e
      WHERE ${where.join(" AND ")}
      ORDER BY e.text_embedding <=> ?::vector
      LIMIT ?`,
    params,
  );
  return rows.flatMap((r) => {
    const kind = KINDS.find((k) => k === r.source_kind);
    if (!kind) return [];
    return [
      {
        matchId: toPublicId("videoMatch", r.match_id),
        sourceKind: kind,
        sourceId: r.source_id,
        tMs: r.t_ms,
        durationMs: r.duration_ms,
        trackId: r.track_id,
        athleteId: r.athlete_id ? toPublicId("athlete", r.athlete_id) : null,
        text: r.body,
        score: Math.round(Number(r.score) * 1000) / 1000,
      },
    ];
  });
}
