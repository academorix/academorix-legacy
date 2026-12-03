import { withTenant } from "@academorix/db";
import { warn } from "encore.dev/log";

import { PortraitJobRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import {
  KIT_PURPOSE,
  REFERENCE_PURPOSE,
  removeFiles,
  type CallOpts,
} from "../functions/portrait-files.function";

/**
 * A job ended cancelled or failed for good: delete its reference photo and kit photos by id, unless
 * another live job of the same athlete still names them. A succeeded job keeps its photos for now:
 * how long they stay is the retention decision of the withdrawal row (MD-7, see AGENTS.md). Ids
 * only: nothing is logged or audited about the files. A set job (`set_id`) releases nothing: its
 * kit is the academy look's and its reference photo follows `reference_photos`. Never throws: a failure is a warning with
 * the job id, and the photos then wait for the athlete's purge (`purge.ts`).
 */
export async function releaseInputs(
  tenantId: string,
  jobId: string,
  opts: CallOpts,
): Promise<void> {
  try {
    const orm = await getOrm();
    const t = { tenantID: tenantId };
    const found = await withTenant(orm, t, async (em) => {
      const job = await em.findOne(PortraitJobRow, { id: jobId as never });
      // A set job (ACA-867): its kit photos are the academy look's (an object, shared by every
      // set) and its reference photo is the athlete's `reference_photos` row, which keeps its own
      // retention (the daily sweep, a withdrawal, the family's delete). Nothing to release here.
      if (!job || job.setId) return null;
      const others = await em.find(PortraitJobRow, {
        athleteId: job.athleteId as never,
        id: { $ne: jobId as never },
        status: { $in: ["queued", "running"] },
      });
      const inUse = new Set(others.flatMap((o) => [o.referenceFileId as string, ...o.kitFileIds]));
      return {
        athleteId: job.athleteId as string,
        reference: [job.referenceFileId as string].filter((id) => !inUse.has(id)),
        kit: job.kitFileIds.filter((id) => !inUse.has(id)),
      };
    });
    if (!found) return;
    if (found.reference.length)
      await removeFiles(found.athleteId, REFERENCE_PURPOSE, found.reference, opts);
    if (found.kit.length) await removeFiles(found.athleteId, KIT_PURPOSE, found.kit, opts);
  } catch (e) {
    warn("mediaday: a finished job's photos were not released", {
      job: jobId,
      error: e instanceof Error ? e.name : "unknown",
    });
  }
}
