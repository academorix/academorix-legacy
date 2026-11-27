import { DATA_REGION_REGISTRY, type DataRegion } from "@academorix/domain";
import { appMeta } from "encore.dev";
import { warn } from "encore.dev/log";

import { coded } from "./errors";

/*
 * The region-cell resolver and the residency guard (ACA-193, ADR 0046 Phase 0). A tenant's home
 * region is `tenants.data_region` (tenancy `academyDataRegion`, read for the caller's tenant from
 * the session); a cell is the Encore environment serving one region (`currentRegion()`). A
 * request whose tenant lives in another region is cross-region.
 *
 *   platform.residency.enforce  off (default)  the guard only logs a value-free code
 *                               on              the guard refuses with `tenancy_residency_cross_region`
 *
 * The log line carries the region and the cell, never a tenant id, a user or any record. Enabling
 * enforcement in production goes through the owner's production approval; dev and staging may turn
 * it on. The cached reads and the middleware live in `region-guard.ts`.
 */

/** Where a tenant's data lives and which cell serves it. */
export interface RegionCell {
  /** The tenant's home region id (`uae`), or `unknown` when it can't be read. */
  region: string;
  /** The registry entry, when the id is in the registry. */
  entry: DataRegion | null;
  /** The cell (Encore environment) serving that region for this stage; null when none is open. */
  cell: string | null;
}

/** The cell this region is served from, for a stage ("staging" / "production"), from the registry. */
export function resolveRegionCell(
  region: string,
  stage: "staging" | "production" | null,
  registry: readonly DataRegion[] = DATA_REGION_REGISTRY,
): RegionCell {
  const entry = registry.find((r) => r.id === region) ?? null;
  const env =
    stage === null
      ? null
      : (entry?.environments.find((e) => e.stage === stage && e.role === "primary") ??
        entry?.environments.find((e) => e.stage === stage) ??
        null);
  return { region, entry, cell: env?.name ?? null };
}

export type ResidencyDecision =
  /** Same region, or no tenant: nothing to do. */
  | { kind: "allow" }
  /** Cross-region with enforcement off: log the value-free code and go on. */
  | { kind: "log"; code: "residency.cross_region"; region: string; servedRegion: string }
  /** Cross-region with enforcement on: refuse. */
  | {
      kind: "refuse";
      code: "tenancy_residency_cross_region";
      region: string;
      servedRegion: string;
    };

/**
 * The guard's answer for one request. `tenantRegion` null = no tenant in the session (sign-in, the
 * account, operator calls): residency doesn't apply. An unreadable region (`unknown`) is
 * cross-region: a cell never serves data it can't place.
 */
export function residencyDecision(input: {
  tenantRegion: string | null;
  servedRegion: string;
  enforce: boolean;
}): ResidencyDecision {
  const { tenantRegion, servedRegion, enforce } = input;
  if (tenantRegion === null || tenantRegion === servedRegion) return { kind: "allow" };
  return enforce
    ? { kind: "refuse", code: "tenancy_residency_cross_region", region: tenantRegion, servedRegion }
    : { kind: "log", code: "residency.cross_region", region: tenantRegion, servedRegion };
}

/** The value-free log fields of a decision: region and cell only, never a tenant or a person. */
export function residencyLogFields(
  d: Extract<ResidencyDecision, { kind: "log" | "refuse" }>,
  cell: string,
): { code: string; region: string; servedRegion: string; cell: string } {
  return { code: d.code, region: d.region, servedRegion: d.servedRegion, cell };
}

/** Act on a decision: nothing (allow), a value-free warning (log), or the coded refusal. */
export function enforceResidency(decision: ResidencyDecision): ResidencyDecision {
  if (decision.kind === "allow") return decision;
  warn("residency: cross-region request", residencyLogFields(decision, appMeta().environment.name));
  if (decision.kind === "refuse")
    throw coded.failedPrecondition(
      "tenancy_residency_cross_region",
      "this academy's data is held in another region",
    );
  return decision;
}
