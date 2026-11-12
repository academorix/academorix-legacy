import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import {
  assertDemoSeedAllowed,
  countTenantRows,
  type DemoCoverageRequest,
  type DemoCoverageResponse,
} from "../../lib/seed/tenant-data";
import { isAcademyPlanId, parseId } from "@academorix/domain";
import { TenantPlanRow, TenantRow } from "./entities";
import { getOrm } from "./orm";
import { POLICY_KINDS, starterText } from "./policy-templates";
import { coded } from "../../lib/errors";

/*
 * Demo-world bookkeeping on this service's own database (services/lib/seed/tenant-data.ts):
 * row counts per tenant-owned table for the seed coverage check. Private; only where the seed policy allows
 * demo data (local, development, staging — never production). Counts only, never content.
 */

export const demoCoverage = api(
  { expose: false, method: "POST", path: "/internal/tenancy/demo/coverage" },
  async (req: DemoCoverageRequest): Promise<DemoCoverageResponse> => {
    assertDemoSeedAllowed();
    return { service: "tenancy", tables: await countTenantRows(await getOrm(), req.tenantIds) };
  },
);

// --- demo-world writers (private) -----------------------------------------------------------------

export interface DemoRegionInput {
  name: string;
  currency: string;
  locale: string;
  timezone: string;
  taxBps: number;
  countries: string[];
}

export interface DemoRegionsResponse {
  regions: { id: string; name: string; currency: string }[];
  created: number;
}

/**
 * `structure_regions` — the academy's commercial regions (currency, tax, locale, time zone).
 * No endpoint writes them yet (the console derives one region from the tenant until saved), so
 * the demo world stores its regions here: one per name, never a second, inside `withTenant`.
 */
export const seedDemoRegions = api(
  { expose: false, method: "POST", path: "/internal/tenancy/demo/regions" },
  async (req: { tenantId: string; regions: DemoRegionInput[] }): Promise<DemoRegionsResponse> => {
    assertDemoSeedAllowed();
    fromPublicId("tenant", req.tenantId);
    return withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
      const list = async () =>
        (
          await em.execute<{ region_id: string; profile: { name: string; currency: string } }[]>(
            `SELECT region_id::text AS region_id, profile FROM structure_regions WHERE tenant_id = ?::uuid ORDER BY updated_at`,
            [fromPublicId("tenant", req.tenantId)],
          )
        ).map((r) => ({
          id: toPublicId("region", r.region_id),
          name: r.profile.name,
          currency: r.profile.currency,
        }));
      const have = new Set((await list()).map((r) => r.name));
      let created = 0;
      for (const r of req.regions) {
        if (have.has(r.name)) continue;
        await em.execute(
          `INSERT INTO structure_regions (tenant_id, region_id, profile, updated_at)
           VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?::jsonb, now() + (? * interval '1 millisecond'))`,
          [
            fromPublicId("region", newPublicId("region")),
            JSON.stringify({
              name: r.name,
              currency: r.currency,
              locale: r.locale,
              timezone: r.timezone,
              taxBps: r.taxBps,
              countries: r.countries,
            }),
            created,
          ],
        );
        have.add(r.name);
        created++;
      }
      return { regions: await list(), created };
    });
  },
);

/**
 * The demo academy's plan, active and never read-only. `choosePlan` needs a paid Stripe checkout
 * where billing is live (staging), so the demo world gets its plan here instead — private, and
 * only where the seed policy allows demo data. Real tenants cannot reach it.
 */
export const seedDemoPlan = api(
  { expose: false, method: "POST", path: "/internal/tenancy/demo/plan" },
  async (req: { tenantId: string; plan: string }): Promise<{ created: boolean }> => {
    assertDemoSeedAllowed();
    if (!isAcademyPlanId(req.plan))
      throw coded.invalidArgument("tenancy_unknown_plan", "unknown plan");
    return withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
      const now = new Date();
      const row = await em.findOne(TenantPlanRow, {});
      if (row) {
        row.plan = req.plan;
        row.status = "active";
        row.trialEndsAt = null;
        row.updatedAt = now;
      } else
        em.create(TenantPlanRow, {
          tenantId: parseId("tenant", req.tenantId),
          plan: req.plan,
          source: "demo_seed",
          status: "active",
          trialEndsAt: null,
          trialReminderDay: null,
          startedAt: now,
          updatedAt: now,
        });
      await em.flush();
      return { created: !row };
    });
  },
);

export interface DemoPoliciesRequest {
  tenantId: string;
  /** The demo owner persona who publishes (`usr_…` and display name). */
  publishedBy: string;
  publishedByName: string;
  contactEmail: string | null;
}

/**
 * The academy's policy texts (row E10): one published version per kind (terms, refund, privacy),
 * written from `starterText(kind, facts)` with the demo academy's own facts. Demo-only rows written
 * straight into `policy_versions` / `policy_drafts` (policies.ts keeps the shape: version 1, origin
 * "starter", who + when); the platform `policies.starterTemplates` flag is not touched, so real
 * academies still get no starter text. A draft equal to the text is kept as well, so the
 * Settings page and the coverage check see both tables. A kind that already has a version is
 * left alone (a re-seed adds nothing and never re-creates a draft the owner discarded).
 */
export const seedDemoPolicies = api(
  { expose: false, method: "POST", path: "/internal/tenancy/demo/policies" },
  async (req: DemoPoliciesRequest): Promise<{ published: number }> => {
    assertDemoSeedAllowed();
    fromPublicId("tenant", req.tenantId);
    return withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
      const t = await em.findOne(TenantRow, { id: req.tenantId as never });
      if (!t) throw coded.notFound("tenancy_academy_not_found", "academy not found");
      const facts = {
        name: t.name,
        country: t.country ?? null,
        currency: t.reportingCurrency,
        contactEmail: req.contactEmail,
      };
      let published = 0;
      for (const kind of POLICY_KINDS) {
        const [have] = await em.execute<{ n: string }[]>(
          `SELECT count(*)::text AS n FROM policy_versions WHERE kind = ?`,
          [kind],
        );
        if (Number(have?.n ?? 0) > 0) continue;
        const body = starterText(kind, facts);
        await em.execute(
          `INSERT INTO policy_versions
             (tenant_id, kind, version, body, origin, published_by, published_by_name, published_at)
           VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, 1, ?, 'starter', ?, ?, now())`,
          [kind, body, req.publishedBy, req.publishedByName],
        );
        await em.execute(
          `INSERT INTO policy_drafts (tenant_id, kind, body, origin, updated_by, updated_by_name, updated_at)
           VALUES (NULLIF(current_setting('app.tenant_id', true), '')::uuid, ?, ?, 'starter', ?, ?, now())
           ON CONFLICT (tenant_id, kind) DO NOTHING`,
          [kind, body, req.publishedBy, req.publishedByName],
        );
        published++;
      }
      return { published };
    });
  },
);
