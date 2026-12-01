import type { TenantScopeConfig } from "@academorix/domain";
import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";

import { withIdempotencyKey } from "../endpoint-registry";
import { useSwitchTenantMutation } from "../generated/hooks/tenancy";
import { endpointKeys } from "../generated/query-keys";
import { useApi } from "./api-context";

/*
 * Tenancy hooks — the data `@academorix/tenancy`'s TenantProvider is fed from.
 * Switching tenant changes every read, so it resets the whole cache (see `useSwitchTenant`).
 *
 * Generated (row 14.4): `useTenancy(enabled)` (fresh for 5 min), `useSaveScopeNode`, the academy
 * closure hooks (with the certificate of erasure link, ACA-854), the staff branch assignments and transfers (M8) and the regions page's
 * `useSaveRegion` come from `generated/hooks/tenancy.ts`
 * (`pnpm academorix gen hooks`). Closing the academy (apps/academorix/docs/src/internal/policies/tenant-erasure.md) is owner only: the
 * server checks `settings.ownership.transfer`; the console only hides the card from everyone else.
 * `useSwitchTenant` is the generated write with its typed `onSuccess`: a reset of every academy
 * read, not an invalidation. One hook stays here because a generated write cannot express it: the
 * scope levels (refreshed only when applied).
 */

export {
  useAcademyClosure,
  useCancelAcademyClosureMutation as useCancelAcademyClosure,
  useCloseAcademyMutation as useCloseAcademy,
  useClosureCertificateLink,
  useAssignStaffMutation as useAssignStaff,
  useDecideStaffTransferMutation as useDecideStaffTransfer,
  useRequestStaffTransferMutation as useRequestStaffTransfer,
  useSaveScopeNodeMutation as useSaveScopeNode,
  useStaffAssignments,
  useStaffTransferInbox,
  useTenancy,
} from "../generated/hooks/tenancy";

export const tenancyKeys = {
  snapshot: endpointKeys.tenancy.tenancy(),
};

/**
 * What a tenant switch does to the cache once the server answered with the new academy's
 * snapshot. Nothing read in the previous academy may show in the next one, not even while it
 * refetches: cancel what is in flight, then *reset* every read (data dropped, active ones
 * refetched) instead of invalidating it (which keeps the old data on screen until then).
 * The snapshot is replaced; `me` (the person, not the academy) is refreshed in place.
 */
export async function resetAcademyReads(
  qc: Pick<QueryClient, "cancelQueries" | "setQueryData" | "resetQueries" | "invalidateQueries">,
  snapshot: unknown,
): Promise<void> {
  const academyRead = (q: { queryKey: readonly unknown[] }) =>
    q.queryKey[0] !== tenancyKeys.snapshot[0] && q.queryKey[0] !== "me";
  await qc.cancelQueries({ predicate: academyRead });
  qc.setQueryData(tenancyKeys.snapshot, snapshot);
  await Promise.all([
    qc.resetQueries({ predicate: academyRead }),
    qc.invalidateQueries({ queryKey: ["me"] }),
  ]);
}

export const useSwitchTenant = () => {
  const qc = useQueryClient();
  // Runs (and is awaited) before the write's own refresh of the snapshot.
  return useSwitchTenantMutation({ onSuccess: (snapshot) => resetAcademyReads(qc, snapshot) });
};

const STRUCTURE_ROOTS = ["tenancy", "admin", "tenant", "data"];

export const useSetScopeLevels = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { config: TenantScopeConfig; dryRun: boolean; idempotencyKey?: string }) =>
      api.setScopeLevels(withIdempotencyKey(input)),
    onSettled: (result) =>
      result?.applied
        ? Promise.all(STRUCTURE_ROOTS.map((r) => qc.invalidateQueries({ queryKey: [r] })))
        : undefined,
  });
};
