import { endpointKeys } from "../generated/query-keys";
import { usePageWrite } from "./page-write";

/*
 * Regions (the scope tree's region level). Writes also refresh "tenancy" (paths move).
 *
 * Generated (row 14.4): the hooks come from `generated/hooks/regions.ts` (`pnpm gen:hooks`); this
 * file keeps the names screens import. A branch's billing region decides what new invoices are
 * priced and taxed in.
 */

export {
  useAdminRegions,
  useArchiveRegionMutation as useArchiveRegion,
  useMoveBranchToRegionMutation as useMoveBranchToRegion,
  useSaveBillingRegionMutation as useSaveBillingRegion,
  useUpdateRegionMutation as useUpdateRegion,
} from "../generated/hooks/regions";

export const regionKeys = { board: endpointKeys.regions.adminRegions() };

/**
 * Create or rename a region node: the region branch of `POST /tenancy/scopes`, which the tenancy
 * hooks own (`useSaveScopeNode`); it moves with them.
 */
export const useSaveRegion = () => usePageWrite("saveRegion", ["regions", "tenancy", "data"]);
