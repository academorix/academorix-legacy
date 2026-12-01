import { withTenant } from "@academorix/db";
import { showcaseDraftExpired, showcaseOutputExpired } from "@academorix/domain";
import { warn } from "encore.dev/log";

import { systemAuth } from "../functions/authz";
import { OutputRow, PieceRow, RenderJobRow } from "../../../database/entities/entities";
import { postsUnderReview, removeOutputFiles } from "./media";
import { getOrm } from "../../../database/orm";
import { takenDownExpired } from "../functions/rules";
import { showcaseTenants } from "../listeners/takedown";

/*
 * Retention (spec 059 requirement 9.1), once a day:
 *   - an output never published is deleted 30 days after it was made (its file with it);
 *   - a taken-down output's row goes 30 days after the take-down (files deletes its objects on its
 *     own retention window, `files.media.takedownDays`). An output held for a review
 *     (requirement 6.6: its community post under an open report, a child-safety hold or an
 *     escalation) is never deleted while held — the sweep holds its objects in files too
 *     (`files_hold`) — and goes 30 days after the review closes (spec 055 CD-19). Before deleting a
 *     row whose post is known, community is asked once more; no answer keeps the row this run;
 *   - a draft piece untouched for 180 days, with nothing published and nothing rendering, is
 *     deleted with its pictures and render jobs.
 * A published output follows its destination: when the community post goes, the take-down sweep
 * takes the output down (`post_removed`) and this job deletes it 30 days later.
 */

export async function retentionFor(
  tenantId: string,
  now = new Date(),
): Promise<{ outputs: number; pieces: number }> {
  const orm = await getOrm();
  const t = { tenantID: tenantId };
  const as = { authData: systemAuth(tenantId) };
  const { stale, gone } = await withTenant(orm, t, async (em) => ({
    stale: (await em.find(OutputRow, { state: "ready" })).filter((o) =>
      showcaseOutputExpired(o.createdAt, now),
    ),
    gone: (await em.find(OutputRow, { state: "taken_down", reviewHeldAt: null })).filter((o) =>
      takenDownExpired(o, now),
    ),
  }));
  let outputs = 0;
  for (const o of stale) {
    try {
      await removeOutputFiles(o.id, as);
      await withTenant(orm, t, (em) => em.nativeDelete(OutputRow, { id: o.id, state: "ready" }));
      outputs += 1;
    } catch (e) {
      warn("showcase: an expired output could not be removed; tried again tomorrow", {
        error: e instanceof Error ? e.name : "unknown",
      });
    }
  }
  // A post that went under review since the last sweep keeps its output (the sweep holds it).
  const posts = gone.flatMap((o) => (o.communityPostId ? [o.communityPostId] : []));
  const review = await postsUnderReview(posts, as);
  const deletable = gone.filter(
    (o) => !o.communityPostId || (review !== null && !review.has(o.communityPostId)),
  );
  if (deletable.length)
    outputs += await withTenant(orm, t, (em) =>
      em.nativeDelete(OutputRow, {
        id: { $in: deletable.map((o) => o.id) },
        state: "taken_down",
        reviewHeldAt: null,
      }),
    );
  const pieces = await withTenant(orm, t, async (em) => {
    const drafts = (await em.find(PieceRow, {})).filter((p) =>
      showcaseDraftExpired(p.updatedAt, now),
    );
    let n = 0;
    for (const p of drafts) {
      const published = await em.count(OutputRow, { pieceId: p.id, state: "published" });
      const live = await em.count(RenderJobRow, {
        pieceId: p.id,
        state: { $in: ["queued", "rendering"] },
      });
      const ready = await em.count(OutputRow, { pieceId: p.id, state: "ready" });
      if (published > 0 || live > 0 || ready > 0) continue;
      n += await em.nativeDelete(PieceRow, { id: p.id });
    }
    return n;
  });
  return { outputs, pieces };
}

export async function retentionAll(): Promise<{
  tenants: number;
  outputs: number;
  pieces: number;
}> {
  const out = { tenants: 0, outputs: 0, pieces: 0 };
  for (const tenantId of await showcaseTenants()) {
    try {
      const r = await retentionFor(tenantId);
      out.tenants += 1;
      out.outputs += r.outputs;
      out.pieces += r.pieces;
    } catch (e) {
      warn("showcase: retention failed for an academy", {
        tenant: tenantId,
        error: e instanceof Error ? e.name : "unknown",
      });
    }
  }
  return out;
}
