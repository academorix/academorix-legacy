import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { newIdempotencyKey } from "../idempotency";
import { useApi } from "./api-context";

/*
 * Data lifecycle (docs/policies/tenant-erasure.md): the academy's closure state (Settings →
 * Data & privacy, and the banner every member sees while it is closing), closing it after a
 * step-up, cancelling, and the Operator Console's erasure view. A closure flips the whole academy
 * to read-only, so closing or cancelling refreshes every read.
 */

export const lifecycleKeys = {
  closure: ["tenancy", "closure"] as const,
  operatorErasures: ["support", "operator", "erasures"] as const,
};

export const useAcademyClosure = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: lifecycleKeys.closure,
    queryFn: () => api.academyClosure(),
    enabled,
    staleTime: 60_000,
  });
};

/** Confirm a code from the member's authenticator app (fresh for 10 minutes). */
export const useStepUp = () => {
  const api = useApi();
  return useMutation({ mutationFn: (input: { code: string }) => api.stepUp(input) });
};

export const useCloseAcademy = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { academyName: string; idempotencyKey?: string }) =>
      api.closeAcademy({
        academyName: input.academyName,
        idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
      }),
    // Every write of the academy is refused from now on: refresh everything it shows.
    onSuccess: () => qc.invalidateQueries(),
  });
};

export const useCancelAcademyClosure = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.cancelAcademyClosure({ idempotencyKey: newIdempotencyKey() }),
    onSuccess: () => qc.invalidateQueries(),
  });
};

export const useOperatorErasures = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: lifecycleKeys.operatorErasures,
    queryFn: () => api.operatorErasures(),
    enabled,
    staleTime: 0,
  });
};

export const useOperatorCloseAcademy = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { tenantId: string; reason: string }) =>
      api.operatorCloseAcademy({ ...input, idempotencyKey: newIdempotencyKey() }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["support", "operator"] }),
  });
};

export const useOperatorCancelAcademyClosure = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { tenantId: string; reason: string }) =>
      api.operatorCancelAcademyClosure({ ...input, idempotencyKey: newIdempotencyKey() }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["support", "operator"] }),
  });
};
