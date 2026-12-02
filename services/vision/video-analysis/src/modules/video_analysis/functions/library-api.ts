// Academorix file contract:
// Purpose: a coach's tags on moments of a match and the clip playlists built from them.
// Boundary: coach of the fixture's team only (competition's answer, as the caller); behind `video.analysis.matchData` (off: not_found); tags, marks and playlists are the coach's own and are never shared with a family or sent to a notification, an analytic or a model; a mark may name only a track of our side; every write is audited with ids and counts, never a label or a note.
// Runtime: encore service (video-analysis)
// Governing contract: apps/academorix/docs/src/internal/adr/0041-video-analysis-pipeline.md

import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import {
  sportMatchData,
  VIDEO_MARK_DEFAULT_MS,
  VIDEO_MARKS_MAX_PER_MATCH,
  VIDEO_PLAYLIST_MAX_ITEMS,
  VIDEO_PLAYLISTS_MAX_PER_MATCH,
  VIDEO_TAGS_MAX_PER_SPORT,
  videoMarkWindowReason,
  videoPlaylistTitleReason,
  videoTagColourReason,
  videoTagNameReason,
  videoTagNoteReason,
  videoTagPreset,
  VIDEO_TAG_COLOURS,
  type VideoTagColour,
} from "@academorix/domain";
import { api, APIError, type Header } from "encore.dev/api";

import { guard } from "../../../../../../platform/service-kit/errors";
import { consentedAthletes } from "../../match_analysis/services/access.service";
import {
  caller,
  coachedMatch,
  once,
  scopeOf,
  type Caller,
} from "../../match_analysis/actions/api.action";
import { recordAudit } from "./audit-publish.function";
import { VideoEventRow, VideoMatchRow, type VideoMatch } from "../../../database/entities/entities";
import { ourTracks, playerTracks } from "../../match_analysis/actions/events-api.action";
import {
  VideoPlaylistItemRow,
  VideoPlaylistRow,
  VideoTagMarkRow,
  VideoTagRow,
  type VideoPlaylist,
  type VideoTag,
  type VideoTagMark,
} from "./match-data-entities";
import { requireMatchDataOn } from "./match-data-api";
import { trackIsOurs } from "../../match_analysis/functions/events-rules.function";
import { getOrm } from "../../../database/orm";
import { reindexAfterChange } from "./search";
import type {
  VideoLibraryWire,
  VideoPlaylistWire,
  VideoTagMarkWire,
  VideoTagWire,
} from "./wire.function";

/*
 * Coach tags and clip playlists (`video.analysis.matchData`, ACA-2829; Vision plan section 4: "coach
 * tags and playlists"). A tag is a name (or one of the sport's suggestions) with a theme colour, once
 * per academy and sport. A mark puts a tag on a moment of one match: a clip window of 1 to 60 seconds
 * from a time, optionally on an event and on one of OUR tracks, with a short note. A playlist is an
 * ordered list of marks of one match.
 *
 * Privacy: a mark is a time reference into the match video (kept 30 days): no frame, no URL, no
 * athlete id. A track on a mark is cleared when its athlete's consent is withdrawn or the track is
 * excluded at approval (pipeline.ts `forgetTracks`); deleting the match deletes its marks and
 * playlists. A label is the coach's own words: it is never audited, notified, analysed or sent to a
 * model. Nothing here is shared: a family sees a reel a coach approved (highlights), never a playlist.
 */

type Em = Parameters<Parameters<typeof withTenant>[2]>[0];

/** The states a coach may tag in: the analysis is read (review) or shared (approved). */
const TAGGABLE = ["review", "approved"];
const NOT_TAGGABLE = "Tags can be changed once the analysis is ready for review";

const tagWire = (t: VideoTag): VideoTagWire => ({
  id: t.id,
  presetKey: t.presetKey ?? null,
  name: t.name ?? null,
  colour: colourOf(t.colour),
});

/** A stored colour as the closed list says it (a value outside it, impossible by the table's check, reads as default). */
function colourOf(colour: string): VideoTagColour {
  return VIDEO_TAG_COLOURS.find((c) => c === colour) ?? "default";
}

const markWire = (k: VideoTagMark): VideoTagMarkWire => ({
  id: k.id,
  tagId: k.tagId,
  tMs: k.tMs,
  durationMs: k.durationMs,
  eventId: k.eventId ?? null,
  trackId: k.trackId ?? null,
  note: k.note ?? null,
  createdAt: k.createdAt.toISOString(),
});

async function playlistsWire(em: Em, matchId: string): Promise<VideoPlaylistWire[]> {
  const lists = await em.find(
    VideoPlaylistRow,
    { matchId: matchId },
    { orderBy: { createdAt: "asc" } },
  );
  if (!lists.length) return [];
  const items = await em.find(
    VideoPlaylistItemRow,
    { playlistId: { $in: lists.map((l) => l.id) } },
    { orderBy: { position: "asc" } },
  );
  return lists.map((l) =>
    playlistWire(
      l,
      items.filter((i) => i.playlistId === l.id),
    ),
  );
}

const playlistWire = (
  l: VideoPlaylist,
  items: readonly { markId: string; note?: string | null }[],
): VideoPlaylistWire => ({
  id: l.id,
  title: l.title,
  note: l.note ?? null,
  items: items.map((i) => ({ markId: i.markId, note: i.note ?? null })),
  createdAt: l.createdAt.toISOString(),
  updatedAt: l.updatedAt.toISOString(),
});

/** The library read for one match, inside the caller's tenant transaction. */
async function libraryWire(
  em: Em,
  m: VideoMatch,
  tracks: VideoLibraryWire["tracks"],
): Promise<VideoLibraryWire> {
  const tags = await em.find(
    VideoTagRow,
    { sportKey: m.sportKey, archivedAt: null },
    { orderBy: { createdAt: "asc" } },
  );
  const marks = await em.find(VideoTagMarkRow, { matchId: m.id }, { orderBy: { tMs: "asc" } });
  return {
    matchId: m.id,
    sportKey: m.sportKey,
    editable: TAGGABLE.includes(m.status),
    videoKept: m.videoState === "stored",
    presets: sportMatchData(m.sportKey).tagPresets.map((p) => ({ key: p.key, colour: p.colour })),
    tags: tags.map(tagWire),
    marks: marks.map(markWire),
    playlists: await playlistsWire(em, m.id),
    tracks,
  };
}

/** The match, for a coach, with the flag on. */
async function taggable(a: Caller, id: string) {
  await requireMatchDataOn(a);
  return coachedMatch(a, id);
}

/** Inside the write's transaction: still in a state tags can change in (an approval or a delete may have committed since). */
async function stillTaggable(em: Em, m: VideoMatch): Promise<void> {
  const cur = await em.findOne(VideoMatchRow, { id: m.id });
  if (!cur || !TAGGABLE.includes(cur.status)) throw APIError.failedPrecondition(NOT_TAGGABLE);
}

const audit = (a: Caller, action: string, m: VideoMatch, count: number, key: string) =>
  recordAudit(a, a.tenantID, {
    action,
    scopePath: scopeOf(a),
    target: { type: "video_match", id: m.id, label: "match tags" },
    changes: [{ field: "count", after: count, class: "internal" }],
    idempotencyKey: key,
  });

/** The match's tags, marks and playlists, and the sport's suggested tags. */
export const videoLibrary = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/video/matches/:id/library" },
  async ({ id }: { id: string }): Promise<VideoLibraryWire> =>
    guard(async () => {
      const a = await caller();
      const { m, fixture } = await taggable(a, id);
      const consented = await consentedAthletes(
        a,
        fixture.roster.map((r) => r.athleteId),
      );
      return withTenant(await getOrm(), a, async (em) =>
        libraryWire(em, m, await playerTracks(em, m, fixture.roster, consented)),
      );
    }),
);

/**
 * Add a tag for the academy's sport: one of the sport's suggestions (`presetKey`) or the coach's own
 * name (1 to 40 plain characters), with a theme colour. The same label again answers the tag that
 * is already there.
 */
export const createVideoTag = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/video/matches/:id/tags" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
    presetKey?: string | null;
    name?: string | null;
    colour?: string | null;
  }): Promise<VideoTagWire> =>
    guard(async () => {
      const a = await caller();
      const { m } = await taggable(a, req.id);
      const preset = req.presetKey ?? null;
      const name = req.name === undefined || req.name === null ? null : req.name.trim();
      if ((preset === null) === (name === null))
        throw APIError.invalidArgument("Give a suggested tag or a name, not both");
      let colour: VideoTagColour = "default";
      if (preset !== null) {
        const p = videoTagPreset(m.sportKey, preset);
        if (!p) throw APIError.invalidArgument("That is not one of this sport's suggested tags");
        colour = p.colour;
      }
      if (name !== null) {
        const bad = videoTagNameReason(name);
        if (bad) throw APIError.invalidArgument(bad);
      }
      if (req.colour !== undefined && req.colour !== null) {
        const bad = videoTagColourReason(req.colour);
        if (bad) throw APIError.invalidArgument(bad);
        colour = colourOf(req.colour);
      }
      return once(a, `createVideoTag:${m.id}`, req.idempotencyKey, async () => {
        const tag = await withTenant(await getOrm(), a, async (em) => {
          await stillTaggable(em, m);
          const same = await em.find(VideoTagRow, { sportKey: m.sportKey, archivedAt: null });
          const found = same.find((t) =>
            preset !== null
              ? t.presetKey === preset
              : t.name !== null &&
                t.name !== undefined &&
                t.name.toLowerCase() === name?.toLowerCase(),
          );
          if (found) return found;
          if (same.length >= VIDEO_TAGS_MAX_PER_SPORT)
            throw APIError.failedPrecondition(
              `An academy keeps at most ${VIDEO_TAGS_MAX_PER_SPORT} tags per sport`,
            );
          const created = em.create(VideoTagRow, {
            id: newPublicId("videoTag"),
            tenantId: a.tenantID,
            sportKey: m.sportKey,
            presetKey: preset,
            name,
            colour,
            createdBy: a.userID,
            createdAt: new Date(),
            archivedAt: null,
          });
          await em.flush();
          return created;
        });
        await audit(a, "video_tag.added", m, 1, req.idempotencyKey);
        return tagWire(tag);
      });
    }),
);

/**
 * Tag a moment: a clip window (`durationMs`, 1 to 60 seconds, 10 by default) from `tMs`, optionally on
 * an event of the match and on one of our tracks, with a short note.
 */
export const addVideoTagMark = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/video/matches/:id/tag-marks",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
    tagId: string;
    tMs: number;
    durationMs?: number | null;
    eventId?: string | null;
    trackId?: string | null;
    note?: string | null;
  }): Promise<VideoTagMarkWire> =>
    guard(async () => {
      const a = await caller();
      const { m } = await taggable(a, req.id);
      fromPublicId("videoTag", req.tagId);
      if (req.eventId) fromPublicId("videoEvent", req.eventId);
      const durationMs = req.durationMs ?? VIDEO_MARK_DEFAULT_MS;
      const window = videoMarkWindowReason(req.tMs, durationMs, m.durationS);
      if (window) throw APIError.invalidArgument(window);
      const noteWhy = videoTagNoteReason(req.note);
      if (noteWhy) throw APIError.invalidArgument(noteWhy);
      return once(a, `addVideoTagMark:${m.id}`, req.idempotencyKey, async () => {
        const mark = await withTenant(await getOrm(), a, async (em) => {
          await stillTaggable(em, m);
          const tag = await em.findOne(VideoTagRow, {
            id: req.tagId,
            sportKey: m.sportKey,
            archivedAt: null,
          });
          if (!tag) throw APIError.notFound("tag not found");
          if (req.eventId) {
            const e = await em.findOne(VideoEventRow, {
              id: req.eventId,
              matchId: m.id,
              removedAt: null,
            });
            if (!e) throw APIError.notFound("event not found");
          }
          if (req.trackId && !trackIsOurs(req.trackId, await ourTracks(em, m)))
            throw APIError.failedPrecondition("A tag can only name a track of our side");
          if ((await em.count(VideoTagMarkRow, { matchId: m.id })) >= VIDEO_MARKS_MAX_PER_MATCH)
            throw APIError.failedPrecondition(
              `A match holds at most ${VIDEO_MARKS_MAX_PER_MATCH} tagged moments`,
            );
          const created = em.create(VideoTagMarkRow, {
            id: newPublicId("videoTagMark"),
            tenantId: a.tenantID,
            matchId: m.id,
            tagId: tag.id,
            tMs: req.tMs,
            durationMs,
            eventId: req.eventId ?? null,
            trackId: req.trackId ?? null,
            note: req.note ?? null,
            createdBy: a.userID,
            createdAt: new Date(),
          });
          await em.flush();
          return created;
        });
        await audit(a, "video_tag_mark.added", m, 1, req.idempotencyKey);
        await reindexAfterChange(a, String(m.id), { marks: [String(mark.id)] });
        return markWire(mark);
      });
    }),
);

/** Take a tag off a moment (it leaves every playlist it was in). */
export const removeVideoTagMark = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "DELETE",
    path: "/video/matches/:id/tag-marks/:markId",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
    markId: string;
  }): Promise<{ ok: true }> =>
    guard(async () => {
      const a = await caller();
      const { m } = await taggable(a, req.id);
      fromPublicId("videoTagMark", req.markId);
      return once(a, `removeVideoTagMark:${m.id}`, req.idempotencyKey, async () => {
        await withTenant(await getOrm(), a, async (em) => {
          await stillTaggable(em, m);
          const k = await em.findOne(VideoTagMarkRow, {
            id: req.markId,
            matchId: m.id,
          });
          if (!k) throw APIError.notFound("tagged moment not found");
          await em.nativeDelete(VideoTagMarkRow, { id: k.id });
        });
        await audit(a, "video_tag_mark.removed", m, 1, req.idempotencyKey);
        // Its entry goes, and every playlist it was in is indexed again (its items went with it).
        await reindexAfterChange(a, String(m.id), { marks: [req.markId], playlists: true });
        return { ok: true as const };
      });
    }),
);

/** The marks a playlist is made of, checked to be this match's, in order, each once. */
async function marksOf(em: Em, m: VideoMatch, ids: readonly string[]): Promise<string[]> {
  const unique = [...new Set(ids)];
  if (unique.length > VIDEO_PLAYLIST_MAX_ITEMS)
    throw APIError.invalidArgument(`A playlist holds at most ${VIDEO_PLAYLIST_MAX_ITEMS} moments`);
  for (const id of unique) fromPublicId("videoTagMark", id);
  const found = await em.find(VideoTagMarkRow, {
    id: { $in: unique },
    matchId: m.id,
  });
  if (found.length !== unique.length) throw APIError.notFound("tagged moment not found");
  return unique;
}

/**
 * Build a playlist of tagged moments: `markIds` in the order given, or every moment tagged with `tagId`
 * in time order. A title of at most 60 characters and an optional note.
 */
export const createVideoPlaylist = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/video/matches/:id/playlists",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
    title: string;
    note?: string | null;
    markIds?: string[] | null;
    tagId?: string | null;
  }): Promise<VideoPlaylistWire> =>
    guard(async () => {
      const a = await caller();
      const { m } = await taggable(a, req.id);
      const title = typeof req.title === "string" ? req.title.trim() : req.title;
      const titleWhy = videoPlaylistTitleReason(title);
      if (titleWhy) throw APIError.invalidArgument(titleWhy);
      const noteWhy = videoTagNoteReason(req.note);
      if (noteWhy) throw APIError.invalidArgument(noteWhy);
      if (req.tagId) fromPublicId("videoTag", req.tagId);
      if (req.markIds && req.tagId)
        throw APIError.invalidArgument("Give the moments or a tag, not both");
      return once(a, `createVideoPlaylist:${m.id}`, req.idempotencyKey, async () => {
        const wire = await withTenant(await getOrm(), a, async (em) => {
          await stillTaggable(em, m);
          if (
            (await em.count(VideoPlaylistRow, { matchId: m.id })) >= VIDEO_PLAYLISTS_MAX_PER_MATCH
          )
            throw APIError.failedPrecondition(
              `A match holds at most ${VIDEO_PLAYLISTS_MAX_PER_MATCH} playlists`,
            );
          let ids: string[];
          if (req.tagId) {
            const tagged = await em.find(
              VideoTagMarkRow,
              { matchId: m.id, tagId: req.tagId },
              { orderBy: { tMs: "asc" } },
            );
            ids = await marksOf(
              em,
              m,
              tagged.map((k) => k.id),
            );
          } else ids = await marksOf(em, m, req.markIds ?? []);
          const now = new Date();
          const list = em.create(VideoPlaylistRow, {
            id: newPublicId("videoPlaylist"),
            tenantId: a.tenantID,
            matchId: m.id,
            title,
            note: req.note ?? null,
            createdBy: a.userID,
            createdAt: now,
            updatedAt: now,
          });
          // The playlist row first: the entities carry plain ids, not relations, so one flush may
          // insert the items before their playlist and break video_playlist_items_playlist_id_fkey.
          await em.flush();
          ids.forEach((markId, position) =>
            em.create(VideoPlaylistItemRow, {
              id: newPublicId("videoPlaylistItem"),
              tenantId: a.tenantID,
              playlistId: list.id,
              markId: markId,
              position,
              note: null,
            }),
          );
          await em.flush();
          return playlistWire(
            list,
            ids.map((markId) => ({ markId, note: null })),
          );
        });
        await audit(a, "video_playlist.created", m, wire.items.length, req.idempotencyKey);
        await reindexAfterChange(a, String(m.id), { playlists: true });
        return wire;
      });
    }),
);

/**
 * Change a playlist: its title or note, and/or its moments (the list given replaces them, in that
 * order, each with its own note).
 */
export const updateVideoPlaylist = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "PATCH",
    path: "/video/matches/:id/playlists/:playlistId",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
    playlistId: string;
    title?: string;
    note?: string | null;
    items?: { markId: string; note?: string | null }[];
  }): Promise<VideoPlaylistWire> =>
    guard(async () => {
      const a = await caller();
      const { m } = await taggable(a, req.id);
      fromPublicId("videoPlaylist", req.playlistId);
      if (req.title === undefined && req.note === undefined && req.items === undefined)
        throw APIError.invalidArgument("Nothing to change");
      const title = req.title === undefined ? undefined : req.title.trim();
      if (title !== undefined) {
        const why = videoPlaylistTitleReason(title);
        if (why) throw APIError.invalidArgument(why);
      }
      const noteWhy = videoTagNoteReason(req.note);
      if (noteWhy) throw APIError.invalidArgument(noteWhy);
      for (const i of req.items ?? []) {
        const why = videoTagNoteReason(i.note);
        if (why) throw APIError.invalidArgument(why);
      }
      return once(a, `updateVideoPlaylist:${m.id}`, req.idempotencyKey, async () => {
        const wire = await withTenant(await getOrm(), a, async (em) => {
          await stillTaggable(em, m);
          const list = await em.findOne(VideoPlaylistRow, {
            id: req.playlistId,
            matchId: m.id,
          });
          if (!list) throw APIError.notFound("playlist not found");
          if (title !== undefined) list.title = title;
          if (req.note !== undefined) list.note = req.note;
          let items: { markId: string; note: string | null }[] | null = null;
          if (req.items !== undefined) {
            const ids = await marksOf(
              em,
              m,
              req.items.map((i) => i.markId),
            );
            const noteOf = new Map(req.items.map((i) => [i.markId, i.note ?? null]));
            items = ids.map((markId) => ({ markId, note: noteOf.get(markId) ?? null }));
            await em.nativeDelete(VideoPlaylistItemRow, { playlistId: list.id });
            items.forEach((i, position) =>
              em.create(VideoPlaylistItemRow, {
                id: newPublicId("videoPlaylistItem"),
                tenantId: a.tenantID,
                playlistId: list.id,
                markId: i.markId,
                position,
                note: i.note,
              }),
            );
          }
          list.updatedAt = new Date();
          await em.flush();
          const stored =
            items ??
            (
              await em.find(
                VideoPlaylistItemRow,
                { playlistId: list.id },
                { orderBy: { position: "asc" } },
              )
            ).map((i) => ({ markId: i.markId, note: i.note ?? null }));
          return playlistWire(list, stored);
        });
        await audit(a, "video_playlist.updated", m, wire.items.length, req.idempotencyKey);
        await reindexAfterChange(a, String(m.id), { playlists: true });
        return wire;
      });
    }),
);

/** Delete a playlist (its tagged moments stay). */
export const deleteVideoPlaylist = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "DELETE",
    path: "/video/matches/:id/playlists/:playlistId",
  },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
    playlistId: string;
  }): Promise<{ ok: true }> =>
    guard(async () => {
      const a = await caller();
      const { m } = await taggable(a, req.id);
      fromPublicId("videoPlaylist", req.playlistId);
      return once(a, `deleteVideoPlaylist:${m.id}`, req.idempotencyKey, async () => {
        await withTenant(await getOrm(), a, async (em) => {
          await stillTaggable(em, m);
          const list = await em.findOne(VideoPlaylistRow, {
            id: req.playlistId,
            matchId: m.id,
          });
          if (!list) throw APIError.notFound("playlist not found");
          await em.nativeDelete(VideoPlaylistRow, { id: list.id });
        });
        await audit(a, "video_playlist.deleted", m, 1, req.idempotencyKey);
        await reindexAfterChange(a, String(m.id), { playlists: true });
        return { ok: true as const };
      });
    }),
);
