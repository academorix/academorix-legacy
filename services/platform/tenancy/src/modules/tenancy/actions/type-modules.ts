import { isTypeModule, typeModulesAddable } from "@academorix/api";
import { toPublicId, tryFromPublicId, withGlobal } from "@academorix/db";
import { api } from "encore.dev/api";
import { CronJob } from "encore.dev/cron";
import { error, info } from "encore.dev/log";
import { getAuthData } from "~encore/auth";
import { config } from "~encore/clients";

import { coded, guard } from "../../../../../../lib/errors";
import { recordSystemAudit } from "../functions/audit-publish";
import { getOrm } from "../../../database/orm";

/*
 * "Modules added to this type" (ACA-2583, CTO ruling 2, 28 Nov 2026). An academy's business type
 * leaves some modules out (FEATURE_MODULES in @academorix/api: a gym has no medical, an academy no
 * front desk); a Platform Operator may add one back for one academy. The list is kept here, with
 * the academy's structure (`tenants.type_modules_added`, migration 70), never in config, so the
 * server's type rule never waits on config: a config outage can't change a medical read.
 *
 *   typeModules            the academy's business type and its added modules: read by the type
 *                          gate (medical, front desk), config's moduleFlag and the Member Config,
 *                          and the operator's academy page
 *   opsSetTypeModules      the operator write (support's PUT /support/operator/tenants/:id/
 *                          type-modules checks the roster, the second factor and the reason, and
 *                          audits it); refuses a caller without the Operator Flag and any module the
 *                          type does not leave out
 *   moveLegacyTypeOptIns   the one-time move of config's stored tenant overrides of `true` for those
 *                          modules (the 18 Oct 2026 path, where an override of true beat the type)
 *                          into the list, once per academy (`type_modules_moved_at`), every 10
 *                          minutes until every academy is moved. Config migrations may carry no
 *                          data and the two services keep separate databases, so the move is this
 *                          job, not a migration; and it is a move, not a read of the old rows at
 *                          request time, so no medical read ever depends on config.
 */

/** One academy's type and the modules an operator added to it (module keys, sorted). */
export interface AcademyTypeModules {
  businessType: string;
  added: string[];
}

/** Module keys of a stored value: strings only, no repeats, sorted. */
const keysOf = (v: unknown): string[] =>
  Array.isArray(v) ? [...new Set(v.filter((k): k is string => typeof k === "string"))].sort() : [];

interface TypeRow {
  business_type: string;
  type_modules_added: unknown;
}

/** The academy's type and added modules, or null when there is no academy row. */
export async function readTypeModules(tenantId: string): Promise<AcademyTypeModules | null> {
  const uuid = tryFromPublicId("tenant", tenantId);
  if (!uuid) return null;
  const [t] = await withGlobal(await getOrm(), (em) =>
    em.execute<TypeRow[]>(
      `SELECT business_type, type_modules_added FROM tenants WHERE id = ?::uuid`,
      [uuid],
    ),
  );
  return t ? { businessType: t.business_type, added: keysOf(t.type_modules_added) } : null;
}

export const typeModules = api(
  { expose: false, method: "POST", path: "/internal/tenancy/type-modules" },
  async (req: { tenantId: string }): Promise<{ academy: AcademyTypeModules | null }> =>
    guard(async () => ({ academy: await readTypeModules(req.tenantId) })),
);

/**
 * Replace the modules added to the academy's type. Only a Platform Operator's call (the Operator
 * Flag on the propagated AuthData; support checked the roster, the second factor and the reason
 * first), and only modules the type leaves out. Answers the list before and after.
 */
export const opsSetTypeModules = api(
  { expose: false, method: "POST", path: "/internal/ops/tenancy/:id/type-modules" },
  async (req: {
    id: string;
    modules: string[];
  }): Promise<{ businessType: string; before: string[]; after: string[] }> =>
    guard(async () => {
      const a = getAuthData();
      if (!a?.operator)
        throw coded.permissionDenied(
          "tenancy_type_modules_operator_only",
          "only a Platform Operator adds modules to an academy's type",
        );
      const uuid = tryFromPublicId("tenant", req.id);
      if (!uuid) throw coded.notFound("tenancy_academy_not_found", "academy not found");
      const orm = await getOrm();
      return withGlobal(orm, async (em) => {
        // Locked for the write: the move job's UPDATE waits, and never undoes this one.
        const [t] = await em.execute<TypeRow[]>(
          `SELECT business_type, type_modules_added FROM tenants WHERE id = ?::uuid FOR UPDATE`,
          [uuid],
        );
        if (!t) throw coded.notFound("tenancy_academy_not_found", "academy not found");
        const addable = typeModulesAddable(t.business_type);
        const after = keysOf(req.modules);
        const refused = after.find((k) => !addable.some((m) => m === k));
        if (refused !== undefined)
          throw coded.invalidArgument(
            "tenancy_module_not_left_out_by_type",
            `${refused.slice(0, 60)} is not a module this academy's business type leaves out`,
          );
        const before = keysOf(t.type_modules_added);
        await em.execute(`UPDATE tenants SET type_modules_added = ?::jsonb WHERE id = ?::uuid`, [
          JSON.stringify(after),
          uuid,
        ]);
        return { businessType: t.business_type, before, after };
      });
    }),
);

/** Academies moved per run (the job runs every 10 minutes until none is left). */
const MOVE_BATCH = 200;

interface MoveResult {
  moved: number;
  withModules: number;
  failed: number;
}

/**
 * Copy config's stored tenant overrides of `true` for the type-governed modules into each due
 * academy's added list, once per academy. Only modules the academy's type leaves out are copied (an
 * override of a module the type already has never meant "added"). An academy config could not
 * answer for is left for the next run. Idempotent: an academy is marked moved in the same
 * statement that writes its list (the union with what is there), and a moved academy is never
 * read again, so an operator's later removal stays removed.
 */
async function moveDue(due: readonly { id: string; business_type: string }[]): Promise<MoveResult> {
  const orm = await getOrm();
  const out: MoveResult = { moved: 0, withModules: 0, failed: 0 };
  for (const row of due) {
    const tenantId = toPublicId("tenant", row.id);
    try {
      const { modules } = await config.storedTypeOptIns({ tenantId });
      const addable = typeModulesAddable(row.business_type);
      const copy = keysOf(modules).filter((k) => isTypeModule(k) && addable.some((m) => m === k));
      const changed = await withGlobal(orm, (em) =>
        em.execute<{ id: string }[]>(
          `UPDATE tenants
              SET type_modules_added = (
                    SELECT COALESCE(jsonb_agg(DISTINCT k ORDER BY k), '[]'::jsonb)
                      FROM jsonb_array_elements_text(type_modules_added || ?::jsonb) AS k),
                  type_modules_moved_at = now()
            WHERE id = ?::uuid AND type_modules_moved_at IS NULL
        RETURNING id::text AS id`,
          [JSON.stringify(copy), row.id],
        ),
      );
      if (!changed.length) continue;
      out.moved += 1;
      if (!copy.length) continue;
      out.withModules += 1;
      await recordSystemAudit(tenantId, "Business type move", {
        action: "academy.type_modules_moved",
        scopePath: "root",
        target: {
          type: "settings",
          id: `${tenantId}:type_modules_added`,
          label: "Academorix account",
        },
        changes: [{ field: "type_modules_added", before: null, after: copy, class: "public" }],
      });
    } catch (e) {
      out.failed += 1;
      error("tenancy: type modules move failed for an academy", {
        tenantId,
        error: e instanceof Error ? e.message : "unknown",
      });
    }
  }
  if (out.moved || out.failed) info("tenancy: type modules moved", { ...out });
  return out;
}

/** The scheduled move: the next academies not moved yet, oldest first. */
export const moveLegacyTypeOptIns = api(
  { expose: false, method: "POST", path: "/internal/tenancy/type-modules/move-legacy" },
  async (): Promise<MoveResult> =>
    guard(async () =>
      moveDue(
        await withGlobal(await getOrm(), (em) =>
          em.execute<{ id: string; business_type: string }[]>(
            `SELECT id::text AS id, business_type FROM tenants
              WHERE type_modules_moved_at IS NULL ORDER BY created_at LIMIT ${MOVE_BATCH}`,
          ),
        ),
      ),
    ),
);

/** The same move for one academy (an operator's re-run, tests); a moved academy is left alone. */
export const moveLegacyTypeOptInsFor = api(
  { expose: false, method: "POST", path: "/internal/tenancy/type-modules/move-legacy/one" },
  async (req: { tenantId: string }): Promise<MoveResult> =>
    guard(async () => {
      const uuid = tryFromPublicId("tenant", req.tenantId);
      if (!uuid) throw coded.notFound("tenancy_academy_not_found", "academy not found");
      return moveDue(
        await withGlobal(await getOrm(), (em) =>
          em.execute<{ id: string; business_type: string }[]>(
            `SELECT id::text AS id, business_type FROM tenants
              WHERE id = ?::uuid AND type_modules_moved_at IS NULL`,
            [uuid],
          ),
        ),
      );
    }),
);

export const _typeModulesMove = new CronJob("tenancy-type-modules-move", {
  title: "Business type: move config's overrides of true into each academy's added modules, once",
  every: "10m",
  endpoint: moveLegacyTypeOptIns,
});
