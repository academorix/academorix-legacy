import { withTenant } from "@academorix/db";
import { RECORDING_RETENTION_DAYS } from "@academorix/domain";
import { api } from "encore.dev/api";
import { error } from "encore.dev/log";
import { files } from "~encore/clients";

import { recordSystemAudit } from "./audit-publish";
import { RecorderCodeRow, RecordingRow } from "./entities";
import { getOrm } from "./orm";
import { recorderAcademies, sweepExpiredCodeKeys } from "./recorder-keys";

/*
 * The venue recorder's retention (ACA-2832; the video rule: raw video 30 days). Daily: every recording that started
 * more than 30 days ago loses its file (the `venue_recording` slot, parts and rows, through files) and is marked
 * `purged`; a file still uploading that long is purged the same way. Pairing-code keys that ran out are deleted.
 * The academies come from facilities' own rows (the global `academy` keys), never from a caller.
 */

/** Purge one academy's recordings past retention; returns how many were purged. */
export async function purgeOldRecordings(tenantId: string, now = new Date()): Promise<number> {
  const orm = await getOrm();
  const cutoff = new Date(now.getTime() - RECORDING_RETENTION_DAYS * 86_400_000);
  const due = await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.find(
      RecordingRow,
      { status: { $in: ["uploading", "stored"] }, startedAt: { $lt: cutoff } },
      { limit: 500, orderBy: { startedAt: "asc" } },
    ),
  );
  let purged = 0;
  for (const r of due) {
    await files.purgeVenueRecording({ tenantId, ownerId: r.id });
    await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.nativeUpdate(
        RecordingRow,
        { id: r.id, status: { $in: ["uploading", "stored"] } },
        { status: "purged", purgedAt: now, updatedAt: now },
      ),
    );
    await recordSystemAudit(tenantId, "Recording retention", {
      action: "camera.recording_purged",
      scopePath: r.scopePath,
      target: { type: "venue_camera", id: r.cameraId, eventId: r.eventId },
      changes: [{ field: "recordingId", after: r.id, class: "internal" }],
      reason: `Retention: ${RECORDING_RETENTION_DAYS} days`,
      dedupeKey: `camera.recording_purged:${r.id}`,
    });
    purged++;
  }
  // Code rows that ran out keep their facts (who made a code, when); only their keys go (below).
  await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.nativeDelete(RecorderCodeRow, { usedAt: null, expiresAt: { $lt: cutoff } }),
  );
  return purged;
}

/** Internal: the daily cron's body (every academy with a paired recorder; one academy's failure never stops the rest). */
export const recorderRetentionDaily = api(
  { expose: false, method: "POST", path: "/internal/facilities/recorder/retention" },
  async (): Promise<{ purged: number; codeKeys: number }> => {
    let purged = 0;
    for (const t of await recorderAcademies())
      try {
        purged += await purgeOldRecordings(t);
      } catch (e) {
        error("recorder retention failed for an academy", {
          tenant: t,
          error: e instanceof Error ? e.message : "unknown",
        });
      }
    return { purged, codeKeys: await sweepExpiredCodeKeys() };
  },
);
