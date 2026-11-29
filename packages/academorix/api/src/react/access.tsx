import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type {
  ChangeAccessGrantInput,
  GiveAccessGrantInput,
  SaveCustomRoleInput,
  UpdateCustomRoleInput,
} from "../platform/access";
import { newIdempotencyKey } from "../core/idempotency";
import { useApi } from "./api-context";

/*
 * Access-grant hooks (Settings → Users & access). Every key sits under "access"; a write also
 * refreshes "me" (the signed-in person's own grants and console role may have changed).
 */

export const accessKeys = {
  grants: (q?: { subjectUserId?: string; includeRevoked?: boolean }) =>
    ["access", "grants", q ?? {}] as const,
  customRoles: () => ["access", "custom-roles"] as const,
};

type WithoutKey<T> = Omit<T, "idempotencyKey"> & { idempotencyKey?: string };

export const useAccessGrants = (
  q?: { subjectUserId?: string; includeRevoked?: boolean },
  enabled = true,
) => {
  const api = useApi();
  return useQuery({
    queryKey: accessKeys.grants(q),
    queryFn: () => api.accessGrants(q),
    enabled,
  });
};

function useAccessWrite<I extends { idempotencyKey: string }, R>(run: (input: I) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: WithoutKey<I>) =>
      run({ ...input, idempotencyKey: input.idempotencyKey ?? newIdempotencyKey() } as I),
    onSettled: () =>
      Promise.all(["access", "me"].map((r) => qc.invalidateQueries({ queryKey: [r] }))),
  });
}

export const useGiveAccessGrant = () => {
  const api = useApi();
  return useAccessWrite((input: GiveAccessGrantInput) => api.giveAccessGrant(input));
};

export const useChangeAccessGrant = () => {
  const api = useApi();
  return useAccessWrite((input: ChangeAccessGrantInput) => api.changeAccessGrant(input));
};

export const useRevokeAccessGrant = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.revokeAccessGrant(id),
    onSettled: () =>
      Promise.all(["access", "me"].map((r) => qc.invalidateQueries({ queryKey: [r] }))),
  });
};

/** Custom roles (ADR 0032). A write also refreshes grants (holders' roles and counts change). */
export const useCustomRoles = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: accessKeys.customRoles(),
    queryFn: () => api.customRoles(),
    enabled,
  });
};

export const useCreateCustomRole = () => {
  const api = useApi();
  return useAccessWrite((input: SaveCustomRoleInput) => api.createCustomRole(input));
};

export const useUpdateCustomRole = () => {
  const api = useApi();
  return useAccessWrite((input: UpdateCustomRoleInput) => api.updateCustomRole(input));
};

export const useDeleteCustomRole = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.deleteCustomRole(id),
    onSettled: () =>
      Promise.all(["access", "me"].map((r) => qc.invalidateQueries({ queryKey: [r] }))),
  });
};
