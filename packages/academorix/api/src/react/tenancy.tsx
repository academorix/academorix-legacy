import type { TenantScopeConfig } from "@academorix/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { EndpointSpec } from "../endpoint-registry";
import { newIdempotencyKey } from "../idempotency";
import type { ScopeNodeInput } from "../tenancy";
import { useApi } from "./api-context";
import { useEndpointMutation, useEndpointQuery } from "./endpoint-hooks";

/*
 * Tenancy hooks — the data `@academorix/tenancy`'s TenantProvider is fed from.
 * Switching tenant changes every read, so it resets the whole cache (see `useSwitchTenant`).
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
      // Nothing read in the previous academy may show in the next one, not even while it
      // refetches: cancel what is in flight, then *reset* every read (data dropped, active ones
      // refetched) instead of invalidating it (which keeps the old data on screen until then).
      // The snapshot is replaced; `me` (the person, not the academy) is refreshed in place.
      const academyRead = (q: { queryKey: readonly unknown[] }) =>
        q.queryKey[0] !== tenancyKeys.snapshot[0] && q.queryKey[0] !== "me";
      await qc.cancelQueries({ predicate: academyRead });
      qc.setQueryData(tenancyKeys.snapshot, snapshot);
      await Promise.all([
        qc.resetQueries({ predicate: academyRead }),
        qc.invalidateQueries({ queryKey: ["me"] }),
      ]);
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

/*
 * Closing the academy (docs/policies/tenant-erasure.md), owner only: the server checks
 * `settings.ownership.transfer`; the console only hides the card from everyone else.
 */
const academyClosureSpec: EndpointSpec = { resource: "academyClosure", op: "get", method: "GET" };
const moveClosure: EndpointSpec = {
  resource: "academyClosure",
  op: "action",
  method: "POST",
  invalidates: ["academyClosure"],
};

export const useAcademyClosure = (enabled = true) =>
  useEndpointQuery(academyClosureSpec, {}, (api) => api.academyClosure(), { enabled });

export const useCloseAcademy = () =>
  useEndpointMutation(moveClosure, (api, input: Parameters<typeof api.closeAcademy>[0]) =>
    api.closeAcademy(input),
  );

export const useCancelAcademyClosure = () =>
  useEndpointMutation(moveClosure, (api, input: Parameters<typeof api.cancelAcademyClosure>[0]) =>
    api.cancelAcademyClosure(input),
  );
