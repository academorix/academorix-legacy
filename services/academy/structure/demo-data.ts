import { withTenant } from "@academorix/db";
import { parseId } from "@academorix/domain";
import { api } from "encore.dev/api";

import {
  assertDemoSeedAllowed,
  countTenantRows,
  type DemoCoverageRequest,
  type DemoCoverageResponse,
} from "../../lib/seed/tenant-data";
import {
  AgeRuleRow,
  BranchRow,
  OrganizationRow,
  RegionRow,
  RegistrationWindowRow,
  SeasonRow,
  TeamProfileRow,
} from "./entities";
import { getOrm } from "./orm";
import { seasonStatus } from "./season-status";

/*
 * Demo-world bookkeeping on this service's own database (services/lib/seed/tenant-data.ts):
 * row counts per tenant-owned table for the seed coverage check. Private; only where the seed policy allows
 * demo data (local, development, staging — never production). Counts only, never content.
 */

export const demoCoverage = api(
  { expose: false, method: "POST", path: "/internal/structure/demo/coverage" },
  async (req: DemoCoverageRequest): Promise<DemoCoverageResponse> => {
    assertDemoSeedAllowed();
    return { service: "structure", tables: await countTenantRows(await getOrm(), req.tenantIds) };
  },
);

// --- demo-world writer (private) ------------------------------------------------------------------

export interface DemoStructureRequest {
  /** Public tenant id (`ten_…`) of the demo academy. */
  tenantId: string;
  organizations: { scopeId: string; scopePath: string; name: string; isDefault: boolean }[];
  regions: { id: string; name: string; currency: string; taxBps: number; countries: string[] }[];
  branches: {
    scopeId: string;
    scopePath: string;
    organizationScopeId: string;
    regionId: string;
    name: string;
    address: string;
    city: string;
    sports: string[];
    capacity: number | null;
    facilities: string[];
  }[];
  seasons: {
    id: string;
    organizationScopeId: string;
    name: string;
    status: string;
    startsOn: string;
    endsOn: string;
    ageCutoff: string;
  }[];
  windows: {
    id: string;
    seasonId: string;
    teamId: string | null;
    name: string;
    opensAt: string;
    closesAt: string;
    capacity: number | null;
    registered: number;
  }[];
  ageRules: {
    id: string;
    seasonId: string;
    ageGroup: string;
    cutoff: string;
    minAge: number | null;
    maxAge: number;
  }[];
  teams: {
    teamId: string;
    scopeId: string;
    scopePath: string;
    seasonId: string | null;
    name: string;
    sportKey: string;
    ageGroup: string;
    level: string;
    capacity: number;
    status: string;
  }[];
}

export interface DemoStructureResponse {
  /** Rows created per table on this call (0 everywhere on a rerun). */
  created: Record<string, number>;
}

/**
 * The demo academy's structure in this service's tables, mirrored from tenancy (which owns the
 * tree, seasons, windows and age rules and is what every screen reads today). Nothing feeds
 * these tables yet — no subscription, and structure's own season / window / rule writers mint
 * new ids and publish tenancy's `season-changed`, which would announce a second copy of every
 * season to people, scheduling and reports — so the demo world copies tenancy's rows here under
 * the SAME public ids, without events. Insert-only (an existing row is left as it is), inside
 * `withTenant`; RLS stays FORCE.
 */
export const seedDemoStructure = api(
  { expose: false, method: "POST", path: "/internal/structure/demo/structure" },
  async (req: DemoStructureRequest): Promise<DemoStructureResponse> => {
    assertDemoSeedAllowed();
    const tenantId = parseId("tenant", req.tenantId);
    const created: Record<string, number> = {
      structure_organizations: 0,
      structure_regions: 0,
      structure_branches: 0,
      structure_seasons: 0,
      structure_registration_windows: 0,
      structure_age_rules: 0,
      structure_team_profiles: 0,
    };
    const bump = (t: string) => {
      created[t] = (created[t] ?? 0) + 1;
    };
    await withTenant(await getOrm(), { tenantID: req.tenantId }, async (em) => {
      const now = new Date();
      for (const o of req.organizations) {
        const scopeId = parseId("scope", o.scopeId);
        if (await em.findOne(OrganizationRow, { scopeId })) continue;
        em.create(OrganizationRow, {
          tenantId,
          scopeId,
          scopePath: o.scopePath,
          name: o.name,
          isDefault: o.isDefault,
          createdAt: now,
          updatedAt: now,
        });
        bump("structure_organizations");
      }
      for (const r of req.regions) {
        const id = parseId("region", r.id);
        if (await em.findOne(RegionRow, { id })) continue;
        em.create(RegionRow, {
          tenantId,
          id,
          name: r.name,
          currency: r.currency,
          taxRate: r.taxBps,
          countries: r.countries,
          createdAt: now,
          updatedAt: now,
        });
        bump("structure_regions");
      }
      for (const b of req.branches) {
        const scopeId = parseId("scope", b.scopeId);
        if (await em.findOne(BranchRow, { scopeId })) continue;
        em.create(BranchRow, {
          tenantId,
          scopeId,
          scopePath: b.scopePath,
          organizationScopeId: parseId("scope", b.organizationScopeId),
          regionId: parseId("region", b.regionId),
          name: b.name,
          address: b.address,
          city: b.city,
          sports: b.sports,
          capacity: b.capacity,
          facilities: b.facilities,
          createdAt: now,
          updatedAt: now,
        });
        bump("structure_branches");
      }
      for (const s of req.seasons) {
        const id = parseId("season", s.id);
        if (await em.findOne(SeasonRow, { id })) continue;
        em.create(SeasonRow, {
          tenantId,
          id,
          organizationScopeId: parseId("scope", s.organizationScopeId),
          name: s.name,
          status: seasonStatus(s.status),
          startsOn: s.startsOn,
          endsOn: s.endsOn,
          ageCutoff: s.ageCutoff,
          createdAt: now,
          updatedAt: now,
        });
        bump("structure_seasons");
      }
      for (const w of req.windows) {
        const id = parseId("window", w.id);
        if (await em.findOne(RegistrationWindowRow, { id })) continue;
        em.create(RegistrationWindowRow, {
          tenantId,
          id,
          seasonId: parseId("season", w.seasonId),
          teamId: w.teamId ? parseId("team", w.teamId) : null,
          name: w.name,
          opensAt: new Date(w.opensAt),
          closesAt: new Date(w.closesAt),
          capacity: w.capacity,
          registered: w.registered,
          scope: w.teamId ? "team" : "season",
          createdAt: now,
          updatedAt: now,
        });
        bump("structure_registration_windows");
      }
      for (const r of req.ageRules) {
        const id = parseId("ageRule", r.id);
        if (await em.findOne(AgeRuleRow, { id })) continue;
        em.create(AgeRuleRow, {
          tenantId,
          id,
          seasonId: parseId("season", r.seasonId),
          ageGroup: r.ageGroup,
          cutoff: r.cutoff,
          minAge: r.minAge,
          maxAge: r.maxAge,
          createdAt: now,
          updatedAt: now,
        });
        bump("structure_age_rules");
      }
      for (const t of req.teams) {
        const teamId = parseId("team", t.teamId);
        if (await em.findOne(TeamProfileRow, { teamId })) continue;
        em.create(TeamProfileRow, {
          tenantId,
          teamId,
          scopeId: parseId("scope", t.scopeId),
          scopePath: t.scopePath,
          seasonId: t.seasonId ? parseId("season", t.seasonId) : null,
          name: t.name,
          sportKey: t.sportKey,
          ageGroup: t.ageGroup,
          level: t.level,
          capacity: t.capacity,
          status: t.status,
          coaches: [],
          createdAt: now,
          updatedAt: now,
        });
        bump("structure_team_profiles");
      }
      await em.flush();
    });
    return { created };
  },
);
