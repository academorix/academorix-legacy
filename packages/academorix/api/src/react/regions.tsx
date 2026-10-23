import { useQuery } from "@tanstack/react-query";

import { useApi } from "./api-context";
import { usePageWrite } from "./page-write";

/* Regions (the scope tree's region level). Writes also refresh "tenancy" (paths move). */

export const regionKeys = { board: ["regions", "board"] as const };

export const useAdminRegions = () => {
  const api = useApi();
  return useQuery({ queryKey: regionKeys.board, queryFn: () => api.adminRegions() });
};
export const useSaveRegion = () => usePageWrite("saveRegion", ["regions", "tenancy", "data"]);
export const useMoveBranchToRegion = () =>
  usePageWrite("moveBranchToRegion", ["regions", "tenancy", "data"]);
export const useUpdateRegion = () => usePageWrite("updateRegion", ["regions", "tenancy"]);
export const useArchiveRegion = () => usePageWrite("archiveRegion", ["regions", "tenancy"]);
/** A branch's billing region decides what new invoices are priced and taxed in. */
export const useSaveBillingRegion = () =>
  usePageWrite("saveBillingRegion", ["regions", "tenancy", "data", "commerce"]);
