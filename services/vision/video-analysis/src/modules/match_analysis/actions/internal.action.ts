import { fromPublicId, toPublicId } from "@academorix/db";
import { FAMILY_CONSENT_KIND } from "@academorix/domain";
import { api, APIError } from "encore.dev/api";
import { error as logError, info as logInfo } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { development, files } from "~encore/clients";

import { tenantCaller } from "#lib/authz";
import { guard } from "#lib/errors";
import {
  consentChanged,
  type ConsentChangedV1,
} from "../../../../../../care/safety/src/infra/topics";
import { coachedFixture, requireVideoOn, NOT_FOUND } from "../services/access.service";
import { summaryFor } from "./api.action";
import { recordSystemAudit } from "../../video_analysis/functions/audit-publish.function";
import { purgeBlursOf } from "../../blur/services/blur.service";
import { purgeMatchesShowing } from "../../consent/functions/consent-purge.function";
import {
  consentPurgeAudit,
  type ConsentPurgeCounts,
} from "../../consent/functions/consent-purge-rules.function";
import { VideoEventRow, VideoJobRow, VideoMatchRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import {
  inTenant,
  ingestResult,
  RAW_RETENTION_MS,
  unlinkAthlete,
} from "../services/pipeline.service";
import {
  eraseAthleteFromPlatform,
  platformMatchesOf,
} from "../../video_analysis/functions/tracking-jobs";
import { deleteTrackingFile } from "../../video_analysis/functions/tracking-store";
import type { VideoSummaryWire } from "../../video_analysis/functions/wire.function";

/*
 * video-analysis internals: the job result intake (the worker's callback seam), the read the
 * assistant's `video.match_summary` tool uses, the consent-withdrawal subscriber and the 30-day
 * raw video purge.
 */

/**
 * A job's result (`VideoResultV1`, validated against the shared schema). The local fake hands its
 * result in-process through the same `ingestResult`; a batch worker's result will be relayed here
 * as the coach who started the job. A job that is not running refuses (a result is loaded once).
 */
export const submitJobResult = api(
  { expose: false, auth: true, method: "POST", path: "/internal/video/jobs/:id/result" },
  async (req: { id: string; result: Record<string, unknown> }): Promise<{ ok: boolean }> =>
    guard(async () => {
      const a = tenantCaller();
      await requireVideoOn(a);
      fromPublicId("videoJob", req.id);
      const job = await inTenant(a.tenantID, (em) =>
        em.findOne(VideoJobRow, { id: req.id as never, kind: "match" }),
      );
      if (!job) throw APIError.notFound(NOT_FOUND);
      const m = await inTenant(a.tenantID, (em) =>
        em.findOneOrFail(VideoMatchRow, { id: job.matchId as never }),
      );
      const fixture = await coachedFixture(a, m.fixtureId);
      await ingestResult(a, job.id, req.result, fixture);
      return { ok: true };
    }),
);

/**
 * Approved video numbers for one fixture, for the caller's persona (the assistant's
 * `video.match_summary` read; numbers come from here, never from model text).
 */
export const videoMatchStats = api(
  { expose: false, auth: true, method: "POST", path: "/internal/video/match-stats" },
  async (req: { fixtureId: string }): Promise<VideoSummaryWire> =>
    guard(async () => {
      const a = tenantCaller();
      await requireVideoOn(a);
      return summaryFor(a, req.fixtureId);
    }),
);

// --- consent withdrawal -----------------------------------------------------------------------

const NOTHING: ConsentPurgeCounts = {
  matchIds: [],
  jobsCancelled: 0,
  blursRemoved: 0,
  outputsRemoved: 0,
};

/**
 * `safety.consent-changed`: a `video_analysis` (or, for a child, `video`) withdrawal first removes,
 * at once, every face-blurred copy and job output in `derived/` of every match that can show the
 * athlete and cancels its open jobs (consent-purge.ts; never the bucket's 2-day backstop), audited
 * with ids and counts only; then it unlinks the athlete's tracks in every match, deletes the
 * linked tracks' derived metrics, and has development forget their video readings. Idempotent: a
 * redelivery removes and unlinks nothing new. A withdrawal of the first-use family consent
 * (`data_processing`, owner decision of 27 Nov 2026) does the same.
 */
export async function onConsentChanged(
  msg: ConsentChangedV1,
): Promise<{ unlinked: number; purged: ConsentPurgeCounts }> {
  if (msg.version !== 1 || msg.granted) return { unlinked: 0, purged: NOTHING };
  if (msg.kind !== "video_analysis" && msg.kind !== "video" && msg.kind !== FAMILY_CONSENT_KIND)
    return { unlinked: 0, purged: NOTHING };
  // Before the unlink: a linked or suggested track is one way a match is known to show them.
  const purged = await purgeMatchesShowing(msg.tenantId, msg.athleteId);
  if (purged.matchIds.length)
    await recordSystemAudit(
      msg.tenantId,
      "video-analysis",
      consentPurgeAudit(msg.tenantId, msg, purged),
    );
  // The data platform (ADR 0080): the matches they appear in, read before the links are cleared.
  const platformMatches = await platformMatchesOf(msg.tenantId, msg.athleteId);
  const unlinked = await inTenant(msg.tenantId, (em) => unlinkAthlete(em, msg.athleteId));
  // Aggregates, edges, search entries and the tracking files without them (whatever the flag says).
  await eraseAthleteFromPlatform(msg.tenantId, platformMatches);
  await development.forgetVideoMeasurements({ tenantId: msg.tenantId, athleteId: msg.athleteId });
  if (unlinked)
    await recordSystemAudit(msg.tenantId, "video-analysis", {
      action: "video_match.consent_unlinked",
      scopePath: "",
      target: { type: "video_match", id: msg.athleteId, label: msg.kind, athleteId: msg.athleteId },
      changes: [{ field: "tracks", after: unlinked, class: "internal" }],
      dedupeKey: `video-consent:${msg.tenantId}:${msg.athleteId}:${msg.occurredAt}`,
    });
  return { unlinked, purged };
}

export const _consentChanged = new Subscription(consentChanged, "video-analysis-consent", {
  handler: async (msg) => {
    await onConsentChanged(msg);
  },
});

// --- raw video retention ----------------------------------------------------------------------

async function knownTenants(): Promise<string[]> {
  const orm = await getOrm();
  // guard-queries: global known_tenants lists every academy (ids only); each academy is then read inside withTenant.
  const rows = await orm.em
    .fork()
    .getConnection()
    .execute<{ tenant_id: string }[]>("SELECT tenant_id::text AS tenant_id FROM known_tenants");
  return rows.map((r) => toPublicId("tenant", r.tenant_id));
}

/**
 * Purge every raw match video past its retention date (30 days after upload), and every upload
 * that was started but never completed (the match still has no stored video) once its parts are
 * 30 days old: an abandoned upload is raw video of children too.
 *
 * The run logs counts only (CTO 26 Nov, ACA-898): how many tenants it walked, videos it purged and
 * removed events it deleted. Never an event's kind or time, a match, a track or a name.
 */
export async function runRetention(
  now: Date = new Date(),
): Promise<{ purged: number; eventsPurged: number }> {
  let purged = 0;
  let eventsPurged = 0;
  let tenants = 0;
  const abandonedBefore = new Date(now.getTime() - RAW_RETENTION_MS).toISOString();
  for (const tenantId of await knownTenants())
    try {
      tenants++;
      // A removed event can be brought back for 30 days; then it goes for good. First, so a
      // storage failure further down never delays this promise.
      eventsPurged += await inTenant(tenantId, (em) =>
        em.nativeDelete(VideoEventRow, {
          removedAt: { $lt: new Date(now.getTime() - 30 * 86_400_000) },
        }),
      );
      const pending = await inTenant(tenantId, (em) =>
        em.find(VideoMatchRow, { videoState: "none", fileId: { $ne: null } }),
      );
      for (const m of pending) {
        // Keyed on the FILE's age, never the match record's: for a match that still has no stored
        // video, every file started 30 days ago or more goes, pending or stored (a file the files
        // service marked stored when the second step of `matchUploaded` never happened). A
        // younger file is never touched, so a coach uploading to an old match keeps the upload.
        const { removed, fileIds } = await files.purgeMatchVideo({
          tenantId,
          ownerId: m.id,
          startedBefore: abandonedBefore,
        });
        if (!removed) continue;
        await inTenant(tenantId, async (em) => {
          const row = await em.findOne(VideoMatchRow, { id: m.id as never });
          // Only when the purged file is the one the match points at: a newer upload stays linked.
          if (!row || row.videoState !== "none" || !fileIds.includes(row.fileId as string)) return;
          row.fileId = null;
          await em.flush();
        });
        await recordSystemAudit(tenantId, "video-analysis", {
          action: "video_match.video_purged",
          scopePath: "",
          target: { type: "video_match", id: m.id, label: "abandoned upload" },
          dedupeKey: `video-purge-pending:${m.id}:${abandonedBefore.slice(0, 10)}`,
        });
        purged++;
      }
      const due = await inTenant(tenantId, (em) =>
        em.find(VideoMatchRow, { videoState: "stored", retentionUntil: { $lte: now } }),
      );
      for (const m of due) {
        // A blurred copy never outlives its original (blur.ts), nor does the tracking file (ADR 0080).
        await purgeBlursOf(tenantId, m.id);
        await deleteTrackingFile(tenantId, String(m.id), "retention");
        await files.purgeMatchVideo({ tenantId, ownerId: m.id });
        await inTenant(tenantId, async (em) => {
          const row = await em.findOne(VideoMatchRow, { id: m.id as never });
          if (!row) return;
          row.videoState = "purged";
          row.objectKey = null;
          row.fileId = null;
          await em.flush();
        });
        await recordSystemAudit(tenantId, "video-analysis", {
          action: "video_match.video_purged",
          scopePath: "",
          target: { type: "video_match", id: m.id, label: "match video" },
          dedupeKey: `video-purge:${m.id}`,
        });
        purged++;
      }
    } catch (e) {
      logError("video retention failed for a tenant", {
        tenant: tenantId,
        error: e instanceof Error ? e.message : "unknown",
      });
    }
  logInfo("video retention run", {
    tenants,
    videosPurged: purged,
    removedEventsPurged: eventsPurged,
  });
  return { purged, eventsPurged };
}

export const retentionDaily = api(
  { expose: false, method: "POST", path: "/internal/video/retention/daily" },
  async (): Promise<{ purged: number; eventsPurged: number }> => runRetention(),
);
