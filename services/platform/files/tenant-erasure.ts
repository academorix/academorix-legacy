import { warn } from "encore.dev/log";
import { Subscription } from "encore.dev/pubsub";
import { tenancy } from "~encore/clients";

import {
  financialKeptUntil,
  hasRows,
  tenantErasureHandler,
  type ErasureContext,
  type ErasurePlan,
} from "../../lib/tenant-erasure";
import { tenantErasureRequested } from "../tenancy/events";
import { careFiles } from "./bucket";
import { getOrm } from "./orm";

/*
 * Tenant erasure (docs/policies/tenant-erasure.md): once an academy's 30-day closing grace
 * period is over, tenancy publishes `due` and files erases its rows AND the stored objects
 * (`care-files`, keyed `<tenant uuid>/<file uuid>`) — documents, message attachments,
 * signatures, pickup and profile photos, staff documents, brand assets, every pending upload.
 *
 * Financial evidence is the exception: expense receipts and finance documents (purposes
 * `expense_receipt`, `finance_document`) back the expenses finance keeps for the statutory
 * period, so they are kept as long — anonymised (file name → the purpose, uploader and extra
 * readers cleared) — and deleted, object and row, by the `purge` at the end of that period.
 */

const FINANCIAL_PURPOSES = ["expense_receipt", "finance_document"] as const;

async function removeObjects(ctx: ErasureContext, keepKeys: ReadonlySet<string>): Promise<number> {
  let removed = 0;
  for await (const o of careFiles.list({ prefix: `${ctx.uuid}/` })) {
    if (keepKeys.has(o.name)) continue;
    try {
      await careFiles.remove(o.name);
      removed++;
    } catch (e) {
      // Gone already (a retry) or briefly unavailable: the next delivery lists it again.
      warn("tenant erasure: object not removed", { error: String(e) });
    }
  }
  return removed;
}

async function keptKeys({ em, uuid }: ErasureContext): Promise<Set<string>> {
  const rows = await em.execute<{ object_key: string }[]>(
    `SELECT object_key FROM files WHERE tenant_id = ?::uuid AND purpose = ANY(?::text[])`,
    [uuid, `{${FINANCIAL_PURPOSES.join(",")}}`],
  );
  return new Set(rows.map((r) => r.object_key));
}

export const filesErasurePlan: ErasurePlan = {
  service: "files",
  getOrm,
  keep: ["files"],
  prepare: async (ctx) => {
    const keep = await keptKeys(ctx);
    const removed = await removeObjects(ctx, keep);
    const purposes = `{${FINANCIAL_PURPOSES.join(",")}}`;
    const d = await ctx.em.execute<{ affectedRows?: number }>(
      `DELETE FROM files WHERE tenant_id = ?::uuid AND NOT (purpose = ANY(?::text[]))`,
      [ctx.uuid, purposes],
      "run",
    );
    const a = await ctx.em.execute<{ affectedRows?: number }>(
      `UPDATE files SET name = purpose, uploaded_by = '00000000-0000-0000-0000-000000000000'::uuid,
              readers = '{}'
        WHERE tenant_id = ?::uuid AND purpose = ANY(?::text[])`,
      [ctx.uuid, purposes],
      "run",
    );
    return removed + (d.affectedRows ?? 0) + (a.affectedRows ?? 0);
  },
  keptUntil: async (ctx) => ((await hasRows(ctx, ["files"])) ? financialKeptUntil(ctx) : null),
  purge: async (ctx) => {
    const removed = await removeObjects(ctx, new Set());
    const d = await ctx.em.execute<{ affectedRows?: number }>(
      `DELETE FROM files WHERE tenant_id = ?::uuid`,
      [ctx.uuid],
      "run",
    );
    return { deleted: removed + (d.affectedRows ?? 0), keptUntil: null };
  },
};

export const _tenantErasure = new Subscription(tenantErasureRequested, "files-tenant-erasure", {
  handler: tenantErasureHandler(filesErasurePlan, {
    clearance: (r) => tenancy.erasureClearance(r),
    report: (r) => tenancy.recordErasureStep(r),
  }),
});
