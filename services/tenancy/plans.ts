import { ACADEMY_PLANS, isAcademyPlanId, type AcademyPlanId } from "@academorix/domain";
import { withTenant } from "@academorix/db";
import { api, APIError } from "encore.dev/api";
import type { EntityManager } from "@mikro-orm/postgresql";

import { tenantCaller } from "../lib/authz";
import { guard } from "../lib/errors";
import { assertPlanRoom } from "../lib/plan-limits";
import { ScopeRow, TenantPlanRow } from "./entities";
import { getOrm } from "./orm";

/*
 * The academy's Academorix plan (`tenant_plans`, RLS). Read by the console (`GET /tenancy/plan`)
 * and by the services that enforce its limits (`planOf`, internal). Tenant from AuthData only.
 */

/** The plan of the tenant `em` is bound to; null = no plan record (no limits). */
export async function planOf(em: EntityManager): Promise<AcademyPlanId | null> {
  const row = await em.findOne(TenantPlanRow, {});
  return row && isAcademyPlanId(row.plan) ? row.plan : null;
}

export async function liveBranchCount(em: EntityManager): Promise<number> {
  return em.count(ScopeRow, { type: "branch", status: { $ne: "archived" } });
}

/** Refuse (upgrade prompt) when `adding` more branches would pass the plan. */
export async function assertBranchRoom(em: EntityManager, adding = 1): Promise<void> {
  assertPlanRoom(await planOf(em), "branches", await liveBranchCount(em), adding);
}

export interface AcademyPlanWire {
  plan: string | null;
  name: string;
  limits: {
    athletes: number | null;
    athletesHardCap: boolean;
    branches: number | null;
    staffLogins: number | null;
  } | null;
  usage: { branches: number; athletes: number | null; staffLogins: number | null };
}

export async function planView(em: EntityManager): Promise<AcademyPlanWire> {
  const plan = await planOf(em);
  const def = plan ? ACADEMY_PLANS[plan] : null;
  return {
    plan,
    name: def?.name ?? "Custom",
    limits: def ? { ...def.limits } : null,
    usage: { branches: await liveBranchCount(em), athletes: null, staffLogins: null },
  };
}

/** `GET /tenancy/plan` — the active academy's plan, its limits and the branches it uses. */
export const academyPlan = api(
  { expose: true, auth: true, method: "GET", path: "/tenancy/plan" },
  async (): Promise<AcademyPlanWire> =>
    guard(async () => {
      const a = tenantCaller();
      return withTenant(await getOrm(), a, planView);
    }),
);

/** Internal: the caller's academy plan id (people / iam enforce its limits). */
export const planLimits = api(
  { expose: false, auth: true, method: "POST", path: "/internal/tenancy/plan-limits" },
  async (): Promise<{ plan: string | null }> =>
    guard(async () => {
      const a = tenantCaller();
      return { plan: await withTenant(await getOrm(), a, planOf) };
    }),
);

/**
 * Internal: set the caller's academy plan (billing, when it exists; tests). Upgrades take
 * effect at once; nothing is removed on a downgrade — the limits only stop new additions.
 */
export const setAcademyPlan = api(
  { expose: false, auth: true, method: "POST", path: "/internal/tenancy/plan" },
  async (req: { plan: string; source?: string }): Promise<{ plan: string }> =>
    guard(async () => {
      const a = tenantCaller();
      if (!isAcademyPlanId(req.plan)) throw APIError.invalidArgument("unknown plan");
      await withTenant(await getOrm(), a, async (em) => {
        const now = new Date();
        const row = await em.findOne(TenantPlanRow, {});
        if (row) {
          row.plan = req.plan;
          row.updatedAt = now;
        } else
          em.create(TenantPlanRow, {
            tenantId: a.tenantID as never,
            plan: req.plan,
            source: req.source ?? "sales",
            startedAt: now,
            updatedAt: now,
          });
        await em.flush();
      });
      return { plan: req.plan };
    }),
);
