import type { TenantScopeConfig } from "@academorix/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { newIdempotencyKey } from "../idempotency";
import type { ScopeNodeInput } from "../tenancy";
import { useApi } from "./api-context";

/*
 * Tenancy hooks — the data `@academorix/tenancy`'s TenantProvider is fed from.
 * Switching tenant changes every read, so it invalidates the whole cache.
 */

export const tenancyKeys = {
  snapshot: ["tenancy"] as const,
};

export const useTenancy = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: tenancyKeys.snapshot,
    queryFn: () => api.tenancy(),
    enabled,
    staleTime: 5 * 60_000,
  });
};

export const useSwitchTenant = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { tenantId: string; idempotencyKey?: string }) =>
      api.switchTenant({
        tenantId: input.tenantId,
        idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
      }),
    onSuccess: async (snapshot) => {
      qc.setQueryData(tenancyKeys.snapshot, snapshot);
      await qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== tenancyKeys.snapshot[0] });
    },
  });
};

const STRUCTURE_ROOTS = ["tenancy", "admin", "tenant", "data"];

export const useSaveScopeNode = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: ScopeNodeInput & { idempotencyKey?: string }) =>
      api.saveScopeNode({ ...input, idempotencyKey: input.idempotencyKey ?? newIdempotencyKey() }),
    onSettled: () =>
      Promise.all(STRUCTURE_ROOTS.map((r) => qc.invalidateQueries({ queryKey: [r] }))),
  });
};

export const useSetScopeLevels = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { config: TenantScopeConfig; dryRun: boolean; idempotencyKey?: string }) =>
      api.setScopeLevels({ ...input, idempotencyKey: input.idempotencyKey ?? newIdempotencyKey() }),
    onSettled: (result) =>
      result?.applied
        ? Promise.all(STRUCTURE_ROOTS.map((r) => qc.invalidateQueries({ queryKey: [r] })))
        : undefined,
  });
};
