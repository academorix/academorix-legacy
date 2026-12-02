// Academorix file contract:
// Purpose: the coach's spoken note on a match: a short voice recording kept with the match.
// Boundary: the coach of the fixture's team and the staff who may open the match (competition's answer, as the caller), behind video.matchNote; never families, athletes or another team; the audio lives in platform/files (private match_note slot), only its id, length and recorder here; never transcribed, analysed or named in a notice.
// Runtime: encore service (video-analysis)
// Governing contract: apps/academorix/docs/src/internal/adr/0041-video-analysis-pipeline.md

import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { MATCH_NOTE_PURPOSE, matchNoteFileReason } from "@academorix/domain";
import { LockMode } from "@mikro-orm/core";
import { api, APIError, type Header } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { files } from "~encore/clients";

import { guard } from "../../../../../../platform/service-kit/errors";
import { matchNoteOn, NOT_FOUND } from "../../match_analysis/services/access.service";
import {
  caller,
  coachedMatch,
  once,
  scopeOf,
  type Caller,
} from "../../match_analysis/actions/api.action";
import { recordAudit } from "./audit-publish.function";
import {
  VideoMatchNoteRow,
  VideoMatchRow,
  type VideoMatchNote,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import type {
  VideoMatchNoteInfoWire,
  VideoMatchNotePlayWire,
  VideoMatchNoteWire,
} from "./wire.function";

/*
 * The coach's spoken note on a match (ACA-1430, `video.matchNote`, off everywhere). The voice-note
 * recording of messages, kept with a match instead of a thread:
 *
 * 1. The app records (the same recorder as a message's voice note), then uploads through the files
 *    service with purpose `match_note` and the recording's length: the same scan queue, the same
 *    audio types, at most 5 MB and 5 minutes (`matchNoteFileReason`).
 * 2. `PUT /video/matches/:id/note` keeps that file with the match: the caller's own clean upload
 *    only, attached to the match through the files service as the caller. One note per match:
 *    recording again replaces it (the earlier file is removed).
 * 3. `POST /video/matches/:id/note/play` signs a five-minute link through `files.ownedFileUrl`
 *    (the file's owner and purpose must match this match's note); every opening is audited. The
 *    generic download answers nobody for a `match_note` file, its uploader included.
 *
 * Who: the same people as the match's events (`coachedMatch`: the fixture's team coach, and an
 * owner or admin by the academy's logged policy). Families, athletes, another team's coach: `not_found`.
 * What it is not: a family message. It is never exposed to a family, transcribed, summarised,
 * sent to a model or named in a notification. The audit records ids and the length only.
 * Off: every endpoint answers not_found before it looks at the match.
 */

const PLAY_WINDOW_MS = 5 * 60_000;

async function noteCaller(): Promise<Caller> {
  const a = await caller();
  if (!(await matchNoteOn(a))) throw APIError.notFound(NOT_FOUND);
  return a;
}

const info = (
  n: { id: string; durationS: number; recordedAt: Date; recordedBy: string },
  a: Caller,
) =>
  ({
    id: n.id,
    durationS: n.durationS,
    recordedAt: n.recordedAt.toISOString(),
    mine: n.recordedBy === a.userID,
  }) satisfies VideoMatchNoteInfoWire;

async function currentNote(a: Caller, matchId: string) {
  return withTenant(await getOrm(), a, (em) => em.findOne(VideoMatchNoteRow, { matchId }));
}

/** The match's note (or none). */
export const videoMatchNote = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/video/matches/:id/note" },
  async ({ id }: { id: string }): Promise<VideoMatchNoteWire> =>
    guard(async () => {
      const a = await noteCaller();
      const { m } = await coachedMatch(a, id);
      const note = await currentNote(a, m.id);
      return { matchId: m.id, note: note ? info(note, a) : null };
    }),
);

/**
 * Keep a recording with the match, replacing an earlier one. `fileId` is the caller's own upload
 * (purpose `match_note`) once the virus check has passed.
 */
export const setVideoMatchNote = api(
  { expose: true, sensitive: true, auth: true, method: "PUT", path: "/video/matches/:id/note" },
  async (req: {
    idempotencyKey: Header<"Idempotency-Key">;
    id: string;
    fileId: string;
  }): Promise<VideoMatchNoteWire> =>
    guard(async () => {
      const a = await noteCaller();
      const { m } = await coachedMatch(a, req.id);
      fromPublicId("file", req.fileId);
      return once(a, `setVideoMatchNote:${m.id}`, req.idempotencyKey, async () => {
        const stored = (await files.fileInfo({ fileIds: [req.fileId] }, { authData: a })).files[0];
        // Only the caller's own upload: anything else is as good as missing.
        if (!stored || stored.uploadedBy !== a.userID) throw APIError.notFound("file not found");
        const why = matchNoteFileReason({
          purpose: stored.purpose,
          mime: stored.mime,
          sizeBytes: stored.sizeBytes,
          durationSeconds: stored.durationSeconds ?? null,
        });
        if (why) throw APIError.invalidArgument(why);
        if (stored.status !== "clean")
          throw APIError.failedPrecondition("Wait until the recording has been checked");
        const durationS = stored.durationSeconds ?? 0;

        // The files service refuses a recording already kept with another record (one owner for good).
        await files.attachFiles(
          { fileIds: [req.fileId], ownerId: m.id, readers: [], purposes: [MATCH_NOTE_PURPOSE] },
          { authData: a },
        );
        let kept: { row: VideoMatchNote; replaced: string | null };
        try {
          kept = await withTenant(await getOrm(), a, async (em) => {
            // Two recordings at once: the match row serialises them, so there is one note.
            await em.findOneOrFail(
              VideoMatchRow,
              { id: m.id },
              { lockMode: LockMode.PESSIMISTIC_WRITE },
            );
            const prior = await em.findOne(VideoMatchNoteRow, { matchId: m.id });
            if (prior) {
              const earlier = prior.fileId === req.fileId ? null : prior.fileId;
              prior.fileId = req.fileId;
              prior.durationS = durationS;
              prior.recordedBy = a.userID;
              prior.recordedAt = new Date();
              await em.flush();
              return { row: prior, replaced: earlier };
            }
            const created = em.create(VideoMatchNoteRow, {
              id: newPublicId("videoMatchNote"),
              tenantId: a.tenantID,
              matchId: m.id,
              fileId: req.fileId,
              durationS,
              recordedBy: a.userID,
              recordedAt: new Date(),
            });
            await em.flush();
            return { row: created, replaced: null };
          });
        } catch (e) {
          // The row did not commit: the file must not stay attached to a match without a note.
          await files
            .removeOwnedFiles(
              { ownerId: m.id, purpose: MATCH_NOTE_PURPOSE, fileIds: [req.fileId] },
              { authData: a },
            )
            .catch((err) =>
              warn("video: match note file left after a failed save", { error: String(err) }),
            );
          throw e;
        }
        const { row, replaced } = kept;
        // The earlier recording goes (the match's deletion removes any left behind if this fails).
        if (replaced !== null)
          await files
            .removeOwnedFiles(
              { ownerId: m.id, purpose: MATCH_NOTE_PURPOSE, fileIds: [replaced] },
              { authData: a },
            )
            .catch((err) => warn("video: earlier match note file left", { error: String(err) }));
        await recordAudit(a, a.tenantID, {
          action: "video_note.recorded",
          scopePath: scopeOf(a),
          target: { type: "video_match", id: m.id, label: "match note" },
          changes: [
            { field: "durationS", after: durationS, class: "internal" },
            { field: "replaced", after: replaced !== null, class: "internal" },
          ],
          idempotencyKey: req.idempotencyKey,
        });
        return { matchId: m.id, note: info(row, a) };
      });
    }),
);

/** Take the note away (its file is deleted). */
export const removeVideoMatchNote = api(
  { expose: true, sensitive: true, auth: true, method: "DELETE", path: "/video/matches/:id/note" },
  async (req: { idempotencyKey: Header<"Idempotency-Key">; id: string }): Promise<{ ok: true }> =>
    guard(async () => {
      const a = await noteCaller();
      const { m } = await coachedMatch(a, req.id);
      return once(a, `removeVideoMatchNote:${m.id}`, req.idempotencyKey, async () => {
        const note = await currentNote(a, m.id);
        if (!note) throw APIError.notFound("note not found");
        // The file first: if it cannot go, the row stays and the removal can be tried again.
        await files.removeOwnedFiles(
          { ownerId: m.id, purpose: MATCH_NOTE_PURPOSE },
          { authData: a },
        );
        await withTenant(await getOrm(), a, (em) =>
          em.nativeDelete(VideoMatchNoteRow, { id: note.id }),
        );
        await recordAudit(a, a.tenantID, {
          action: "video_note.removed",
          scopePath: scopeOf(a),
          target: { type: "video_match", id: m.id, label: "match note" },
          changes: [{ field: "durationS", before: note.durationS, class: "internal" }],
          idempotencyKey: req.idempotencyKey,
        });
        return { ok: true as const };
      });
    }),
);

/**
 * A five-minute link to the recording, for the people who may read the match. Not cached: it
 * expires, and each opening is audited (once per five minutes and person).
 */
export const playVideoMatchNote = api(
  {
    expose: true,
    auth: true,
    sensitive: true, // the response is a signed link to a recording that may name a child
    method: "POST",
    path: "/video/matches/:id/note/play",
  },
  async ({ id }: { id: string }): Promise<VideoMatchNotePlayWire> =>
    guard(async () => {
      const a = await noteCaller();
      const { m } = await coachedMatch(a, id);
      const note = await currentNote(a, m.id);
      if (!note) throw APIError.notFound("note not found");
      const link = await files.ownedFileUrl(
        { fileId: note.fileId, ownerId: m.id, purpose: MATCH_NOTE_PURPOSE },
        { authData: a },
      );
      await recordAudit(a, a.tenantID, {
        action: "video_note.played",
        scopePath: scopeOf(a),
        target: { type: "video_match", id: m.id, label: "match note" },
        dedupeKey: `video-note-play:${a.userID}:${note.id}:${Math.floor(Date.now() / PLAY_WINDOW_MS)}`,
      });
      return { url: link.url, expiresAt: link.expiresAt, durationS: note.durationS };
    }),
);
