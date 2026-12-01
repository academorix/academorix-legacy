import { withTenant } from "@academorix/db";
import { RECORDING_RETENTION_DAYS } from "@academorix/domain";
import { api } from "encore.dev/api";
import { error } from "encore.dev/log";

import { recordSystemAudit } from "../../facilities/functions/audit-publish.function";
import {
  StreamInputRow,
  StreamRetiredRow,
  StreamWindowRow,
  VenueCameraRow,
} from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { dropKeys, recorderAcademies } from "./recorder-keys";
import { streamProviderFor } from "./stream-provider-registry";

/*
 * The daily tidy of cameras that stream themselves (ACA-2830; the video rule: raw video 30 days):
 *   - a draft nobody finished by its `draft_until` (a day) is removed with its live input (it never recorded), and a
 *     draft phone's credential goes;
 *   - every live input's recordings older than 30 days are deleted at the provider;
 *   - a retired input (a new key was made, or its camera was removed) is deleted with its recordings once retired 30
 *     days ago (nothing it recorded can be younger);
 *   - recording windows (ids, times and counts) go after 400 days.
 * The academies come from facilities' own rows (the global `academy` keys), never from a caller. A provider that is
 * not reachable leaves the row for the next day; nothing is marked done that was not.
 */

const DAY = 86_400_000;
const WINDOWS_KEPT_DAYS = 400;

export interface StreamRetentionOutcome {
  draftsRemoved: number;
  recordingsPurged: number;
  retiredDeleted: number;
  windowsDeleted: number;
  failed: number;
}

export async function streamRetentionFor(
  tenantId: string,
  now = new Date(),
): Promise<StreamRetentionOutcome> {
  const out: StreamRetentionOutcome = {
    draftsRemoved: 0,
    recordingsPurged: 0,
    retiredDeleted: 0,
    windowsDeleted: 0,
    failed: 0,
  };
  const orm = await getOrm();
  const cutoff = new Date(now.getTime() - RECORDING_RETENTION_DAYS * DAY);
  const t = { tenantID: tenantId };

  const drafts = await withTenant(orm, t, (em) =>
    em.find(
      VenueCameraRow,
      { draftUntil: { $lte: now }, removedAt: null },
      { filters: { scope: false }, limit: 200 },
    ),
  );
  for (const cam of drafts) {
    try {
      const input = await withTenant(orm, t, (em) =>
        em.findOne(StreamInputRow, { cameraId: cam.id }),
      );
      if (input) {
        const provider = streamProviderFor(input.provider);
        if (!provider) {
          out.failed++;
          continue;
        }
        await provider.deleteInput(input.inputRef);
      }
      await withTenant(orm, t, async (em) => {
        if (input) await em.nativeDelete(StreamInputRow, { id: input.id });
        await em.nativeUpdate(
          VenueCameraRow,
          { id: cam.id, removedAt: null },
          { removedAt: now, updatedAt: now, version: cam.version + 1 },
        );
      });
      if (cam.connection === "phone") await dropKeys(tenantId, { cameraIds: [cam.id] });
      out.draftsRemoved++;
      await recordSystemAudit(tenantId, "Camera tidy", {
        action: "camera.stream_draft_expired",
        scopePath: cam.scopePath,
        target: { type: "venue_camera", id: cam.id },
        changes: [{ field: "connection", before: cam.connection, class: "internal" }],
        dedupeKey: `camera.stream_draft_expired:${cam.id}`,
      });
    } catch (e) {
      out.failed++;
      error("camera draft tidy failed", { err: e instanceof Error ? e.message : "unknown" });
    }
  }

  const inputs = await withTenant(orm, t, (em) => em.find(StreamInputRow, {}, { limit: 500 }));
  for (const input of inputs) {
    const provider = streamProviderFor(input.provider);
    if (!provider) continue;
    try {
      const n = await provider.purgeRecordings(input.inputRef, cutoff);
      if (n > 0) {
        out.recordingsPurged += n;
        await recordSystemAudit(tenantId, "Camera tidy", {
          action: "camera.stream_purged",
          scopePath: "",
          target: { type: "venue_camera", id: input.cameraId },
          changes: [{ field: "recordings", after: n, class: "internal" }],
          dedupeKey: `camera.stream_purged:${input.id}:${now.toISOString().slice(0, 10)}`,
        });
      }
    } catch (e) {
      out.failed++;
      error("camera recording purge failed", { err: e instanceof Error ? e.message : "unknown" });
    }
  }

  const retired = await withTenant(orm, t, (em) =>
    em.find(StreamRetiredRow, { retiredAt: { $lt: cutoff } }, { limit: 500 }),
  );
  for (const r of retired) {
    const provider = streamProviderFor(r.provider);
    if (!provider) {
      out.failed++;
      continue;
    }
    try {
      await provider.deleteInput(r.inputRef);
      await withTenant(orm, t, (em) => em.nativeDelete(StreamRetiredRow, { id: r.id }));
      out.retiredDeleted++;
      await recordSystemAudit(tenantId, "Camera tidy", {
        action: "camera.stream_purged",
        scopePath: "",
        target: { type: "venue_camera", id: r.cameraId },
        changes: [{ field: "retiredInput", after: r.reason, class: "internal" }],
        dedupeKey: `camera.stream_purged:retired:${r.id}`,
      });
    } catch (e) {
      out.failed++;
      error("retired camera input delete failed", {
        err: e instanceof Error ? e.message : "unknown",
      });
    }
  }

  out.windowsDeleted = await withTenant(orm, t, (em) =>
    em.nativeDelete(StreamWindowRow, {
      armedAt: { $lt: new Date(now.getTime() - WINDOWS_KEPT_DAYS * DAY) },
    }),
  );
  return out;
}

/** The cron: the daily tidy for every academy with cameras. */
export const streamRetentionDaily = api(
  { expose: false, method: "POST", path: "/internal/facilities/stream-retention" },
  async (): Promise<StreamRetentionOutcome & { academies: number }> => {
    const total = {
      draftsRemoved: 0,
      recordingsPurged: 0,
      retiredDeleted: 0,
      windowsDeleted: 0,
      failed: 0,
      academies: 0,
    };
    for (const tenantId of await recorderAcademies()) {
      const r = await streamRetentionFor(tenantId);
      total.academies++;
      total.draftsRemoved += r.draftsRemoved;
      total.recordingsPurged += r.recordingsPurged;
      total.retiredDeleted += r.retiredDeleted;
      total.windowsDeleted += r.windowsDeleted;
      total.failed += r.failed;
    }
    return total;
  },
);
