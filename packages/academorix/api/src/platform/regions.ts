import type { Id, Region, ScopeNode } from "@academorix/domain";

import type { Idempotent } from "../core/idempotency";

/*
 * Regions — the scope tree's optional "region" level (`platform/tenancy` scope types):
 * academy / organization → region → branch. A region is a scope node, so grants, filters and
 * reports can target it; its branches keep their own commercial region (currency, tax,
 * locale, time zone), listed in `billingRegions` and edited with `saveBillingRegion`.
 *
 * Writes go through the tenancy scope-node contract (`saveScopeNode`: create, rename, move a
 * branch under a region) plus `updateRegion` / `archiveRegion` / `saveBillingRegion` here. Owners and admins only (`structure.edit`);
 * everyone else with the workspace reads. Coaches never open /regions.
 */

export interface RegionBranch {
  scopeId: Id<"scope">;
  name: string;
  city: string | null;
  /** The branch's commercial region (currency / tax) — null when none is set. */
  billing: Pick<Region, "id" | "name" | "currency" | "taxBps" | "timezone"> | null;
  teamCount: number;
}

export interface RegionRow {
  node: ScopeNode;
  /** The region's commercial profile: ISO-3166 country, ISO-4217 currency, default tax, IANA zone. */
  country: string;
  currency: string;
  taxBps: number;
  timezone: string;
  /** The parent's name ("Elite Sports Academy" / "Elite Sport"). */
  parentName: string;
  branchCount: number;
  branches: readonly RegionBranch[];
  /** Distinct currencies across its branches ("AED"), for the list. */
  currencies: readonly string[];
}

export interface RegionsBoard {
  /** The tenant's label for the level ("Region" / "Territory"). */
  label: string;
  pluralLabel: string;
  /** False until the tenant turns the level on (Settings › Structure, or here). */
  levelEnabled: boolean;
  /** Where a new region may sit (academy / organizations), for the create flow. */
  parents: readonly { id: Id<"scope">; name: string; type: string }[];
  /** Active and archived region nodes; archived ones keep their history. */
  regions: readonly RegionRow[];
  /** Branches not under any region. */
  unassigned: readonly RegionBranch[];
  /**
   * The commercial regions branches bill under (currency, tax, locale, time zone) — a different
   * thing from the scope-level regions above. `saved` is false for the one derived from the
   * academy's country until someone edits it.
   */
  billingRegions: readonly BillingRegionRow[];
  /** `structure.edit` (owners / admins). */
  canManage: boolean;
}

export interface BillingRegionRow {
  region: Region;
  saved: boolean;
  /** The branches that bill under it. */
  branches: readonly { scopeId: Id<"scope">; name: string }[];
}

export interface RegionsApi {
  /** `GET /tenancy/regions` — the region level with branch counts (workspace roles). */
  adminRegions(): Promise<RegionsBoard>;
  /** Create (no `id`) or rename a region node. */
  saveRegion(
    input: Idempotent & { id?: Id<"scope">; name: string; parentId: Id<"scope"> },
  ): Promise<ScopeNode>;
  /** Move a branch under a region, or back out of it (`regionId: null` → the region's parent). */
  moveBranchToRegion(
    input: Idempotent & { branchId: Id<"scope">; regionId: Id<"scope"> | null },
  ): Promise<RegionsBoard>;
  /**
   * `PATCH /tenancy/regions/:regionId` — rename and edit the commercial profile (`structure.edit`).
   * `failed_precondition` when the currency changes once the region has invoices.
   */
  updateRegion(
    input: Idempotent & {
      regionId: Id<"scope">;
      name?: string;
      country?: string;
      currency?: string;
      taxBps?: number;
      timezone?: string;
    },
  ): Promise<RegionRow>;
  /**
   * `POST /tenancy/billing-regions` — create (no `id`) or edit a commercial region: currency
   * (ISO 4217), tax (basis points), locale, time zone, countries — and move branches under it
   * (`branchIds`; others keep theirs). The commercial `Region` stays on each branch; this edits
   * what it says. Owners and admins (`structure.edit`).
   */
  saveBillingRegion(
    input: Idempotent & {
      id?: Id<"region">;
      name: string;
      currency: string;
      locale: string;
      timezone: string;
      taxBps: number;
      countries: readonly string[];
      branchIds?: readonly Id<"scope">[];
    },
  ): Promise<RegionsBoard>;
  /** `failed_precondition` while it still holds active branches. History is kept. */
  archiveRegion(input: Idempotent & { regionId: Id<"scope"> }): Promise<ScopeNode>;
}
