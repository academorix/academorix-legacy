/**
 * The fixture adapter's Regions module — the scope tree's optional "region" level.
 *
 * Reads the active tenant's tree (the same arrays the tenancy module owns) and its level
 * config; creates, renames and moves nodes through the tenancy contract (`saveScopeNode`),
 * which rewrites paths below a moved branch and keeps teams / branches in step. Archiving is
 * here: a region still holding an active branch can't be archived. Every write is audited
 * (`scope.saved`).
 */
import {
  ACADEMORIX_SCOPE_TYPES,
  resolveScopeLevels,
  type Id,
  type ScopeNode,
  type User,
} from "@academorix/domain";

import { ApiError } from "../errors";
import type { RegionBranch, RegionRow, RegionsApi, RegionsBoard } from "../regions";
import { auditSnapshot } from "./audit";
import { pageAccess, type PageModuleContext } from "./page-access";

type Methods = Pick<RegionsApi, keyof RegionsApi>;

export function regionsModule(ctx: PageModuleContext): { methods: Methods } {
  const { world, currentUser, run, idempotent, recordAudit } = ctx;
  const access = pageAccess(world);

  /** The session's tenant id (tenancy decides; a coach never gets here). */
  const tenantIdOf = async (u: User) => {
    access.requireWorkspace(u);
    const snap = await ctx.client().tenancy();
    return snap.tenant.id;
  };
  const treeOf = (tenantId: string): ScopeNode[] => {
    const tree = world.tenancy.trees.get(tenantId);
    if (!tree) throw new ApiError("not_found", "Academy not found");
    return tree;
  };
  const levelsOf = (tenantId: string) =>
    resolveScopeLevels(
      ACADEMORIX_SCOPE_TYPES,
      world.tenancy.scopeConfigs.get(tenantId) ?? { enabled: ACADEMORIX_SCOPE_TYPES.keys },
    );

  const branchView = (tree: readonly ScopeNode[], n: ScopeNode): RegionBranch => {
    const b = world.branches.find((x) => x.scopeId === n.id);
    const billing = b ? world.regions.find((r) => r.id === b.regionId) : undefined;
    return {
      scopeId: n.id,
      name: n.name,
      city: b?.city ?? null,
      billing: billing
        ? {
            id: billing.id,
            name: billing.name,
            currency: billing.currency,
            taxBps: billing.taxBps,
            timezone: billing.timezone,
          }
        : null,
      teamCount: tree.filter(
        (t) => t.type === "team" && t.status !== "archived" && t.path.startsWith(`${n.path}.`),
      ).length,
    };
  };

  function board(u: User, tenantId: string): RegionsBoard {
    const tree = treeOf(tenantId);
    const levels = levelsOf(tenantId);
    const level = levels.all.find((l) => l.key === "region")!;
    const byId = new Map(tree.map((n) => [n.id as string, n]));
    const regionOfBranch = (n: ScopeNode): ScopeNode | undefined => {
      let p = n.parentId ? byId.get(n.parentId) : undefined;
      while (p && p.type !== "region") p = p.parentId ? byId.get(p.parentId) : undefined;
      return p;
    };
    const branches = tree.filter((n) => n.type === "branch" && n.status !== "archived");
    const regions: RegionRow[] = tree
      .filter((n) => n.type === "region")
      .map((node) => {
        const mine = branches.filter((b) => regionOfBranch(b)?.id === node.id);
        const views = mine.map((b) => branchView(tree, b));
        return {
          node: { ...node, status: node.status ?? "active" },
          parentName: (node.parentId && byId.get(node.parentId)?.name) || "",
          branchCount: mine.length,
          branches: views,
          currencies: [
            ...new Set(views.map((v) => v.billing?.currency).filter((c): c is string => !!c)),
          ],
        };
      })
      .sort(
        (a, b) =>
          Number(a.node.status === "archived") - Number(b.node.status === "archived") ||
          a.node.name.localeCompare(b.node.name),
      );
    const parentKeys = new Set(level.parentsInUse as readonly string[]);
    return {
      label: level.label,
      pluralLabel: level.pluralLabel,
      levelEnabled: level.enabled,
      parents: tree
        .filter((n) => parentKeys.has(n.type) && n.status !== "archived")
        .map((n) => ({ id: n.id, name: n.name, type: n.type })),
      regions,
      unassigned: branches.filter((b) => !regionOfBranch(b)).map((b) => branchView(tree, b)),
      canManage: access.can(u, "structure.edit"),
    };
  }

  const regionOr404 = (tree: readonly ScopeNode[], id: string) => {
    const n = tree.find((x) => x.id === id && x.type === "region");
    if (!n) throw new ApiError("not_found", "Region not found");
    return n;
  };
  const requireManage = (u: User) =>
    access.need(u, "structure.edit", "change regions — owners and admins only");

  const methods: Methods = {
    async adminRegions() {
      const u = currentUser();
      const tenantId = await tenantIdOf(u);
      return run(() => board(u, tenantId));
    },

    async saveRegion(input) {
      const u = currentUser();
      requireManage(u);
      const tenantId = await tenantIdOf(u);
      const level = levelsOf(tenantId).all.find((l) => l.key === "region")!;
      if (!level.enabled)
        throw new ApiError(
          "failed_precondition",
          `Turn on the ${level.label} level first (Settings › Structure)`,
        );
      const tree = treeOf(tenantId);
      const before = input.id ? auditSnapshot(regionOr404(tree, input.id)) : null;
      if (input.id && regionOr404(tree, input.id).status === "archived")
        throw new ApiError("failed_precondition", "Archived regions can't be renamed");
      const node = await ctx.client().saveScopeNode({
        idempotencyKey: `region:${input.idempotencyKey}`,
        id: input.id,
        type: "region",
        parentId: input.parentId,
        name: input.name,
      });
      return idempotent("saveRegion", input.idempotencyKey, () => {
        recordAudit({
          action: "scope.saved",
          target: { type: "scope", id: node.id, label: node.name },
          before,
          after: node,
          idempotencyKey: input.idempotencyKey,
          scopePath: node.path,
        });
        return node;
      });
    },

    async moveBranchToRegion(input) {
      const u = currentUser();
      requireManage(u);
      const tenantId = await tenantIdOf(u);
      const tree = treeOf(tenantId);
      const branch = tree.find((n) => n.id === input.branchId && n.type === "branch");
      if (!branch) throw new ApiError("not_found", "Branch not found");
      let parentId: Id<"scope">;
      if (input.regionId) {
        const region = regionOr404(tree, input.regionId);
        if (region.status === "archived")
          throw new ApiError("failed_precondition", "That region is archived");
        parentId = region.id;
      } else {
        const current = tree.find((n) => n.id === branch.parentId);
        if (current?.type !== "region") return run(() => board(u, tenantId));
        parentId = current.parentId!;
      }
      const before = auditSnapshot(branch);
      if (branch.parentId !== parentId)
        await ctx.client().saveScopeNode({
          idempotencyKey: `region-move:${input.idempotencyKey}`,
          id: branch.id,
          type: "branch",
          parentId,
          name: branch.name,
        });
      return idempotent("moveBranchToRegion", input.idempotencyKey, () => {
        recordAudit({
          action: "scope.saved",
          target: { type: "scope", id: branch.id, label: branch.name },
          before,
          after: branch,
          reason: input.regionId ? "Moved into a region" : "Moved out of its region",
          idempotencyKey: input.idempotencyKey,
          scopePath: branch.path,
        });
        return board(u, tenantId);
      });
    },

    async archiveRegion(input) {
      const u = currentUser();
      requireManage(u);
      const tenantId = await tenantIdOf(u);
      return idempotent("archiveRegion", input.idempotencyKey, () => {
        const tree = treeOf(tenantId);
        const region = regionOr404(tree, input.regionId);
        if (region.status === "archived") return { ...region };
        const active = tree.filter(
          (n) =>
            n.type === "branch" && n.status !== "archived" && n.path.startsWith(`${region.path}.`),
        );
        if (active.length)
          throw new ApiError(
            "failed_precondition",
            `Move its ${active.length === 1 ? "branch" : `${active.length} branches`} out first`,
          );
        const before = auditSnapshot(region);
        region.status = "archived";
        recordAudit({
          action: "scope.saved",
          target: { type: "scope", id: region.id, label: region.name },
          before,
          after: region,
          reason: "Archived",
          idempotencyKey: input.idempotencyKey,
          scopePath: region.path,
        });
        return { ...region };
      });
    },
  };
  return { methods };
}
