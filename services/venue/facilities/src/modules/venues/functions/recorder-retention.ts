import { withTenant } from "@academorix/db";
import { RECORDING_RETENTION_DAYS } from "@academorix/domain";
import { api } from "encore.dev/api";
import { error } from "encore.dev/log";
import { files } from "~encore/clients";

import { recordSystemAudit } from "../../facilities/functions/audit-publish.function";
import {
  LiveInputRow,
  LiveViewRow,
  RecorderCodeRow,
  RecordingRow,
  VenueCameraRow,
} from "../../../database/entities/entities";
import { liveViewProvider } from "./live-provider-registry";
import { getOrm } from "../../../database/orm";
import { recorderAcademies, sweepExpiredCodeKeys } from "./recorder-keys";

/*
 * The venue recorder's retention (ACA-2832; the video rule: raw video 30 days). Daily: every recording that started
 * more than 30 days ago loses its file (the `venue_recording` slot, parts and rows, through files) and is marked
 * `purged`; a file still uploading that long is purged the same way. Pairing-code keys that ran out are deleted.
 * The academies come from facilities' own rows (the global `academy` keys), never from a caller.
 *
 * The coach live view (ACA-2833) is tidied here too: a view past its grant that nobody ended is marked `expired`
 * (its ticket goes), a view's row goes 30 days after it was opened, and a removed camera's live input is deleted at
 * the provider and here.
 *
 * It is also the only deleter of a quarantined upload (ACA-2958 r1): a file whose finish came while a camera switch
 * was off is never stored (its row `discarded`, reason `switched_off`, file id kept); the next run removes its file
 * through files and stamps `purged_at` on the row.
 */

/** The discard reason of an upload quarantined at its finish because a camera switch was off. */
export const QUARANTINED_SWITCHED_OFF = "switched_off";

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
  // Quarantined at the finish (switched off, ACA-2958 r1): deleted on the first run, whatever their age.
  const quarantined = await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.find(
      RecordingRow,
      {
        status: "discarded",
        discardReason: QUARANTINED_SWITCHED_OFF,
        fileId: { $ne: null },
        purgedAt: null,
      },
      { limit: 500, orderBy: { updatedAt: "asc" } },
    ),
  );
  for (const r of quarantined) {
    await files.purgeVenueRecording({ tenantId, ownerId: r.id });
    await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.nativeUpdate(
        RecordingRow,
        { id: r.id, status: "discarded", purgedAt: null },
        { purgedAt: now, updatedAt: now },
      ),
    );
    await recordSystemAudit(tenantId, "Recording retention", {
      action: "camera.recording_purged",
      scopePath: r.scopePath,
      target: { type: "venue_camera", id: r.cameraId, eventId: r.eventId },
      changes: [{ field: "recordingId", after: r.id, class: "internal" }],
      reason: "Quarantined: cameras switched off at upload",
      dedupeKey: `camera.recording_purged:${r.id}`,
    });
    purged++;
  }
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
  await tidyLiveViews(tenantId, now, cutoff);
  return purged;
}

/** End live views past their grant, drop rows older than retention, delete removed cameras' live inputs. */
export async function tidyLiveViews(tenantId: string, now: Date, cutoff: Date): Promise<void> {
  const orm = await getOrm();
  await withTenant(orm, { tenantID: tenantId }, async (em) => {
    await em.nativeUpdate(
      LiveViewRow,
      { endedAt: null, validUntil: { $lt: now } },
      {
        endedAt: now,
        endReason: "expired",
        ticketHash: null,
        ticketExpiresAt: null,
        updatedAt: now,
      },
    );
    await em.nativeDelete(LiveViewRow, { openedAt: { $lt: cutoff } });
  });
  const inputs = await withTenant(orm, { tenantID: tenantId }, async (em) => {
    const all = await em.find(LiveInputRow, {}, { limit: 500 });
    if (!all.length) return [];
    const live = await em.find(VenueCameraRow, {
      id: { $in: all.map((i) => i.cameraId) },
      removedAt: null,
    });
    const keep = new Set(live.map((c) => c.id));
    return all.filter((i) => !keep.has(i.cameraId));
  });
  const provider = liveViewProvider();
  for (const i of inputs) {
    // An input of a provider this environment can't reach stays listed until it can be deleted there.
    if (provider && provider.key === i.provider) await provider.deleteInput(i.inputRef);
    else if (i.provider !== "fake") continue;
    await withTenant(orm, { tenantID: tenantId }, (em) =>
      em.nativeDelete(LiveInputRow, { id: i.id }),
    );
  }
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
