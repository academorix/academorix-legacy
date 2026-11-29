import { withTenant } from "@academorix/db";
import { showcaseDraftExpired, showcaseOutputExpired } from "@academorix/domain";
import { warn } from "encore.dev/log";

import { systemAuth } from "./authz";
import { OutputRow, PieceRow, RenderJobRow } from "./entities";
import { removeOutputFiles } from "./media";
import { getOrm } from "./orm";
import { showcaseTenants } from "./takedown";

/*
 * Retention (spec 059 requirement 9.1), once a day:
 *   - an output never published is deleted 30 days after it was made (its file with it);
 *   - a taken-down output's row goes 30 days after the take-down (files deletes its objects on its
 *     own retention window, `files.media.takedownDays`, and keeps them while under review);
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
    gone: (await em.find(OutputRow, { state: "taken_down" })).filter(
      (o) =>
        o.takenDownAt !== null &&
        o.takenDownAt !== undefined &&
        showcaseOutputExpired(o.takenDownAt, now),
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
  if (gone.length)
    outputs += await withTenant(orm, t, (em) =>
      em.nativeDelete(OutputRow, { id: { $in: gone.map((o) => o.id) }, state: "taken_down" }),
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
