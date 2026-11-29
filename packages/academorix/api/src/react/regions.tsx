import { endpointKeys } from "../generated/query-keys";

/*
 * Regions (the scope tree's region level). Writes also refresh "tenancy" (paths move).
 *
 * Generated (row 14.4): the hooks come from `generated/hooks/regions.ts` (`pnpm academorix gen hooks`); this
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

/**
 * Create or rename a region node: the region branch of `POST /tenancy/scopes`, generated with
 * the tenancy hooks (that endpoint is theirs).
 */
export { useSaveRegionMutation as useSaveRegion } from "../generated/hooks/tenancy";

export const regionKeys = { board: endpointKeys.regions.adminRegions() };
