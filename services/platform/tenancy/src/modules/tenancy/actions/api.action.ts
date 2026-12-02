import { fromPublicId, withTenant } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { api, type Header } from "encore.dev/api";
import { identity } from "~encore/clients";

import { recordAudit } from "../functions/audit-publish.function";
import { requirePermission, tenantCaller } from "#lib/authz";
import { coded, guard } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { idempotencyStore } from "../../../infra/cache";
import { getOrm } from "../../../database/orm";
import { assertBranchRoom, liveBranchCount, planOf } from "./plans.action";
import { assertPlanRoom } from "#lib/plan-limits";
import { ScopeRow } from "../../../database/entities/entities";
import {
  buildSnapshot,
  nodeWire,
  planLevels,
  publishScope,
  saveNode,
} from "../services/tree.service";
import { driveProvision, startProvisionIn } from "../services/workflows.service";
import type {
  ScopeLevelsResultWire,
  ScopeNodeWire,
  TenancySnapshotWire,
  TenantScopeConfigWire,
} from "#lib/contracts/tenancy";
import { gate } from "./gate";

async function snapshotForCaller(): Promise<TenancySnapshotWire> {
  const a = tenantCaller();
  const { memberships } = await identity.myMemberships();
  const orm = await getOrm();
  return withTenant(orm, a, (em) => buildSnapshot(em, a, memberships));
}

/** `GET /tenancy/context` — the active tenant's structure for TenantProvider. */
export const context = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/tenancy/context" },
  async (): Promise<TenancySnapshotWire> => guard(snapshotForCaller),
);

interface SaveScopeNodeRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  /** Set to rename or move an existing node. */
  id?: string;
  type: string;
  parentId: string | null;
  name: string;
}

/**
 * Create, rename or move a scope node (owners / admins: `structure.edit` on the parent — or on
 * the node itself for a rename). A new node is created `provisioning`, then activated.
 */
export const saveScopeNode = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/tenancy/scopes" },
  async (req: SaveScopeNodeRequest): Promise<ScopeNodeWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("structure", a.tenantID);
      const orm = await getOrm();
      const tenantUuid = fromPublicId("tenant", a.tenantID);
      const pathOf = async (em: EntityManager, id: string | null | undefined) =>
        id
          ? ((
              await em.execute<{ path: string }[]>(
                "SELECT path::text AS path FROM scopes WHERE tenant_id = ?::uuid AND id = ?",
                [tenantUuid, idOf(id)],
              )
            )[0]?.path ?? null)
          : null;
      const pathsOf = (em: EntityManager) =>
        Promise.all([
          pathOf(em, req.id ?? req.parentId),
          req.id && req.parentId ? pathOf(em, req.parentId) : Promise.resolve(null),
        ]);
      // Authorise before the helper (C-37): a replay never runs the callback. `structure.edit` on
      // the node (rename / move) or the parent (create), and on the destination of a move.
      const [target, dest] = await withTenant(orm, a, pathsOf);
      if ((req.id || req.parentId) && !target)
        throw coded.notFound("tenancy_scope_not_found", "scope not found");
      requirePermission(a, "structure.edit", target);
      if (req.id && req.parentId) {
        if (!dest) throw coded.notFound("tenancy_parent_scope_not_found", "parent scope not found");
        requirePermission(a, "structure.edit", dest);
      }
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "saveScopeNode",
          key: req.idempotencyKey,
        },
        async () => {
          const result = await withTenant(orm, a, async (em) => {
            // The check above held for the tree as it was; a node moved in between is refused.
            const [nowTarget, nowDest] = await pathsOf(em);
            if (nowTarget !== target || nowDest !== dest)
              throw coded.aborted(
                "tenancy_structure_changed_reload",
                "The structure changed. Reload and try again.",
              );
            // The academy's plan caps its branches (Free: 1) — checked in the same transaction.
            if (!req.id && req.type === "branch") await assertBranchRoom(em);
            const saved = await saveNode(em, a.tenantID, {
              id: req.id,
              type: req.type,
              parentId: req.parentId,
              name: req.name,
            });
            // BL 14.15: a new node is provisioned by its own durable run, started in this commit.
            if (saved.created) await startProvisionIn(em, a.tenantID, a.userID, saved.node.id);
            return saved;
          });
          let node = result.node;
          if (result.created) {
            // Announce `created`, activate, announce `activated` — now, in this request; a
            // crash in between is finished by the workflow tick.
            await driveProvision(node.id);
            node =
              (await withTenant(orm, a, (em) => em.findOne(ScopeRow, { id: node.id as never }))) ??
              node;
          }
          if (result.moved) await publishScope(a.tenantID, node, "moved", result.moved.from);
          if (result.renamed && !result.created) await publishScope(a.tenantID, node, "renamed");
          await recordAudit(a, a.tenantID, {
            action: "scope.saved",
            scopePath: node.path,
            target: { type: "scope", id: node.id, label: node.name },
            changes: [
              ...(result.created ? [{ field: "name", after: node.name, class: "public" }] : []),
              ...(result.moved
                ? [
                    {
                      field: "path",
                      before: result.moved.from,
                      after: result.moved.to,
                      class: "public",
                    },
                  ]
                : []),
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return nodeWire(node);
        },
      );
    }),
);

interface SetScopeLevelsRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  config: TenantScopeConfigWire;
  dryRun: boolean;
}

/** Change the levels the tenant uses. `dryRun` returns the preview; a commit applies it in one step. */
export const setScopeLevels = api(
  { expose: true, sensitive: true, auth: true, method: "POST", path: "/tenancy/scope-levels" },
  async (req: SetScopeLevelsRequest): Promise<ScopeLevelsResultWire> =>
    guard(async () => {
      const a = tenantCaller();
      await gate.requireModule("structure", a.tenantID);
      requirePermission(a, "structure.edit", rootOf(a.grantedPaths));
      const run = async (): Promise<ScopeLevelsResultWire> => {
        const orm = await getOrm();
        const applied = await withTenant(orm, a, async (em) => {
          const plan = await planLevels(em, a.tenantID, req.config);
          if (req.dryRun) return { preview: plan.preview, changes: null };
          const before = await liveBranchCount(em);
          const changes = await plan.apply();
          // A level change that adds branches past the plan rolls back with the upgrade prompt.
          const added = (await liveBranchCount(em)) - before;
          if (added > 0) {
            const s = await planOf(em);
            assertPlanRoom(s?.plan ?? null, "branches", before, added, s?.status);
          }
          return { preview: plan.preview, changes };
        });
        if (applied.changes) {
          for (const c of applied.changes.created) await publishScope(a.tenantID, c, "created");
          for (const m of applied.changes.moves)
            await publishScope(a.tenantID, m.node, "moved", m.from);
          for (const r of applied.changes.archived) await publishScope(a.tenantID, r, "archived");
          await recordAudit(a, a.tenantID, {
            action: "settings.updated",
            scopePath: rootOf(a.grantedPaths) ?? "root",
            target: { type: "settings", id: `${a.tenantID}:scope-levels`, label: "Scope levels" },
            changes: [{ field: "enabled", after: req.config.enabled, class: "public" }],
            idempotencyKey: req.idempotencyKey,
          });
        }
        return {
          preview: applied.preview,
          applied: !!applied.changes,
          snapshot: await snapshotForCaller(),
        };
      };
      return req.dryRun
        ? run()
        : idempotent(
            idempotencyStore,
            {
              tenant: a.tenantID,
              actor: idempotencyActor(a),
              op: "setScopeLevels",
              key: req.idempotencyKey,
            },
            run,
          );
    }),
);

/** Raw SQL needs the row uuid; a wrong-kind id fails here as invalid_argument. */
function idOf(publicId: string): string {
  return fromPublicId("scope", publicId);
}

/** The shortest granted path (the academy root for an owner). */
function rootOf(paths: readonly string[]): string | null {
  return [...paths].sort((x, y) => x.split(".").length - y.split(".").length)[0] ?? null;
}
