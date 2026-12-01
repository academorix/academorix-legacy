import { storageRefusalBytes, VIDEO_MAX_UPLOAD_BYTES } from "@academorix/domain";
import { fromPublicId, newPublicId, tryFromPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { appMeta } from "encore.dev";
import { api } from "encore.dev/api";
import { warn } from "encore.dev/log";
import { tenancy } from "~encore/clients";

import { tenantCaller } from "../../../../../service-kit/authz";
import { coded, guard } from "../../../../../service-kit/errors";
import { assertStorageRoom } from "../../../../../service-kit/plan-limits";
import { fileWire, type StoredFileWire } from "./api.action";
import { FileRow, type FileEntity } from "../../../database/entities/entities";
import { joinFragmentedMp4, Mp4JoinError, type Mp4JoinResult } from "./fmp4-join";
import { GcsError } from "../functions/gcs-video.function";
import { getOrm } from "../../../database/orm";
import { streamDownloadAllowed } from "./session-video-rules";
import { VENUE_RECORDING_PURPOSE } from "./venue-recording-purpose";
import {
  insertPendingUpload,
  objectRef,
  removePending,
  removeVideoObjects,
} from "../../video/actions/video-upload.action";
import {
  MATCH_VIDEO_PURPOSE,
  videoCopyEmpty,
  videoCopyTooLarge,
  videoStorage,
  type MatchVideoStorage,
} from "../../video/services/video-storage.service";

/*
 * A session's recording filed as its match video (Cameras 2, ACA-2831; DPIA venue recorder addendum section 9).
 * video-analysis asks, as the person who switched recording on for the session (a server-built caller: the tenant
 * from its own rows, never from a client), and owns the new `match_video` slot (`ownerId` = the match). The copy is
 * made here, server side, into the same private video store (the local fake, or the Doha bucket that refuses until
 * the video privacy assessment is signed); no link to the source or the copy is minted, logged or returned:
 *
 *  - the venue recorder's files of the session (`venue_recording` slots, each at most 15 minutes) are joined in order
 *    into one fragmented MP4 (`fmp4-join.ts`); a file whose picture settings changed ends the join there;
 *  - a camera that streams itself: its recording at the streaming provider, read once from a short-lived signed
 *    download address of the provider's own host (Cloudflare Stream's `customer-…cloudflarestream.com`), never
 *    another host, never a redirect.
 *
 * The new slot is like an uploaded match video in every way that matters: never downloadable, purged by its owner
 * (30 days from the recording), erased with the academy. The source files stay where they are (facilities purges
 * them after 30 days). Nothing here names a person; the audit is video-analysis'.
 */

export interface SessionVideoFileWire {
  file: StoredFileWire;
  objectKey: string;
  sizeBytes: number;
  /** How many of the files asked for went into the match video (all for a stream), and why it stopped early. */
  joined: number;
  stopped: Mp4JoinResult["stopped"];
}

/** At most a day of 15-minute files in one session. */
const MAX_RECORDING_FILES = 96;
/** How long one read of a provider's recording may take (a long match is a few GB). */
const STREAM_READ_TIMEOUT_MS = 30 * 60_000;
const MP4 = "video/mp4";

const refusedSource = () =>
  coded.failedPrecondition(
    "files_session_video_source_missing",
    "The session's recording is not there to copy",
  );

/** Bytes the academy keeps (inside `withTenant`); quarantined files were removed from the bucket. */
async function storedBytes(em: EntityManager): Promise<number> {
  const [r] = await em.execute<{ used: string }[]>(
    `SELECT COALESCE(SUM(size_bytes), 0)::text AS used FROM files
      WHERE status NOT IN ('infected', 'unscannable')
        AND tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`,
  );
  return Number(r?.used ?? 0);
}

/** A new pending `match_video` row of the match (a replaced pending upload goes first, its parts with it). */
async function pendingSlot(
  a: { tenantID: string; userID: string },
  ownerId: string,
  storage: MatchVideoStorage,
  roomFor: number,
): Promise<FileEntity> {
  const allowance = storageRefusalBytes((await tenancy.planLimits()).plan);
  const id = newPublicId("file");
  const objectKey = `${fromPublicId("tenant", a.tenantID)}/video/${fromPublicId("file", id)}`;
  await storage.assertReady();
  await removePending(a, ownerId, MATCH_VIDEO_PURPOSE);
  return insertPendingUpload(a, ownerId, MATCH_VIDEO_PURPOSE, async (em) => {
    if (allowance !== null) assertStorageRoom(allowance, await storedBytes(em), roomFor);
    return em.create(FileRow, {
      id,
      tenantId: a.tenantID,
      purpose: MATCH_VIDEO_PURPOSE,
      ownerId,
      name: "session recording",
      mime: MP4,
      sizeBytes: Math.max(1, roomFor),
      sha256: null,
      objectKey,
      status: "pending",
      uploadedBy: a.userID,
      requestKey: null,
      readers: [],
      variants: [],
      createdAt: new Date(),
      uploadedAt: null,
      scannedAt: null,
    });
  });
}

/** The copy failed: its bytes and its row go (nothing dangles), then the refusal goes on in the slot's words. */
async function dropSlot(a: { tenantID: string }, f: FileEntity, e: unknown): Promise<never> {
  try {
    await removeVideoObjects([objectRef(f)]);
    await withTenant(await getOrm(), a, (em) =>
      em.nativeDelete(FileRow, { id: f.id, status: "pending" }),
    );
  } catch {
    warn("files: a failed session video copy was not removed yet; the pending purge removes it");
  }
  if (e instanceof GcsError && e.reason === "object_too_large") throw videoCopyTooLarge();
  if (e instanceof GcsError && e.reason === "object_empty") throw videoCopyEmpty();
  if (e instanceof Mp4JoinError)
    throw coded.failedPrecondition(
      "files_session_video_not_joinable",
      "The recording's files can't be joined into one video",
    );
  throw e;
}

/**
 * The copy landed: the slot is stored with its real size. A slot that went meanwhile (a newer upload of the match
 * replaced it) fails here, and the caller drops the bytes it wrote.
 */
async function storeSlot(
  a: { tenantID: string },
  f: FileEntity,
  sizeBytes: number,
): Promise<StoredFileWire> {
  return withTenant(await getOrm(), a, async (em) => {
    const row = await em.findOne(FileRow, { id: f.id, status: "pending" });
    if (!row) throw coded.notFound("files_file_not_found", "file not found");
    row.sizeBytes = sizeBytes;
    row.status = "stored";
    row.uploadedAt = new Date();
    return fileWire(row);
  });
}

/** The venue recorder's files of one session joined into the match's video (video-analysis asks). */
export const fileRecordingsAsMatchVideo = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/files/session-videos/recordings",
    tags: ["writes-as-caller"],
  },
  async (req: {
    ownerId: string;
    recordings: { ownerId: string; fileId: string; startedAt: string }[];
  }): Promise<SessionVideoFileWire> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("videoMatch", req.ownerId);
      if (!req.recordings.length || req.recordings.length > MAX_RECORDING_FILES)
        throw coded.invalidArgument(
          "files_session_video_files_count",
          "Ask for 1 to 96 recording files",
        );
      const asked = req.recordings.map((r) => {
        const at = Date.parse(r.startedAt);
        if (
          !tryFromPublicId("cameraRecording", r.ownerId) ||
          !tryFromPublicId("file", r.fileId) ||
          !Number.isFinite(at)
        )
          throw refusedSource();
        return { ...r, at };
      });
      asked.sort((x, y) => x.at - y.at);
      const sources = await withTenant(await getOrm(), a, (em) =>
        em.find(FileRow, {
          id: { $in: asked.map((r) => r.fileId) },
          purpose: VENUE_RECORDING_PURPOSE,
          status: "stored",
        }),
      );
      const byId = new Map(sources.map((f) => [String(f.id), f]));
      const pieces = asked.map((r) => {
        const f = byId.get(r.fileId);
        if (!f || f.ownerId !== r.ownerId) throw refusedSource();
        return { f, at: r.at };
      });
      const storage = await videoStorage();
      const total = pieces.reduce((n, p) => n + p.f.sizeBytes, 0);
      const slot = await pendingSlot(a, req.ownerId, storage, total);
      const join = joinFragmentedMp4(
        pieces.map((p) => ({
          startedAtMs: p.at,
          open: () =>
            storage.readObject(p.f.objectKey, p.f.sizeBytes, storage.partSizeFor(p.f.sizeBytes)),
        })),
      );
      let sizeBytes: number;
      try {
        sizeBytes = (
          await storage.writeObject(
            { objectKey: slot.objectKey, mime: MP4, tenantId: a.tenantID },
            join.bytes,
            VIDEO_MAX_UPLOAD_BYTES,
          )
        ).sizeBytes;
      } catch (e) {
        return dropSlot(a, slot, e);
      }
      const result = join.result();
      return {
        file: await storeSlot(a, slot, sizeBytes).catch((e: unknown) => dropSlot(a, slot, e)),
        objectKey: slot.objectKey,
        sizeBytes,
        joined: result.joined,
        stopped: result.stopped,
      };
    }),
);

/** A camera that streams itself: its recording at the provider copied into the match's video (video-analysis asks). */
export const fileStreamAsMatchVideo = api(
  {
    expose: false,
    auth: true,
    method: "POST",
    path: "/internal/files/session-videos/stream",
    sensitive: true, // the request carries the provider's short-lived signed download address
    tags: ["writes-as-caller"],
  },
  async (req: { ownerId: string; url: string }): Promise<SessionVideoFileWire> =>
    guard(async () => {
      const a = tenantCaller();
      fromPublicId("videoMatch", req.ownerId);
      if (!streamDownloadAllowed(req.url, appMeta().environment)) throw refusedSource();
      const storage = await videoStorage();
      await storage.assertReady();
      const res = await fetch(req.url, {
        redirect: "error",
        signal: AbortSignal.timeout(STREAM_READ_TIMEOUT_MS),
      }).catch(() => null);
      if (!res || !res.ok || !res.body) throw refusedSource();
      const declared = Number(res.headers.get("content-length") ?? "");
      if (Number.isFinite(declared) && declared > VIDEO_MAX_UPLOAD_BYTES) {
        await res.body.cancel().catch(() => undefined);
        throw videoCopyTooLarge();
      }
      const slot = await pendingSlot(
        a,
        req.ownerId,
        storage,
        Number.isFinite(declared) && declared > 0 ? declared : 1,
      );
      let sizeBytes: number;
      try {
        sizeBytes = (
          await storage.writeObject(
            { objectKey: slot.objectKey, mime: MP4, tenantId: a.tenantID },
            bodyChunks(res.body),
            VIDEO_MAX_UPLOAD_BYTES,
          )
        ).sizeBytes;
      } catch (e) {
        return dropSlot(a, slot, e);
      }
      return {
        file: await storeSlot(a, slot, sizeBytes).catch((e: unknown) => dropSlot(a, slot, e)),
        objectKey: slot.objectKey,
        sizeBytes,
        joined: 1,
        stopped: null,
      };
    }),
);

async function* bodyChunks(body: ReadableStream<Uint8Array>): AsyncGenerator<Uint8Array> {
  const reader = body.getReader();
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) return;
      yield next.value;
    }
  } finally {
    reader.releaseLock();
  }
}
