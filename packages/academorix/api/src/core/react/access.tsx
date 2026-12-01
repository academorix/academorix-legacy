import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { GiveAccessGrantInput } from "../platform/access";
import { endpointKeys } from "../generated/query-keys";
import { newIdempotencyKey } from "../idempotency";
import { useApi } from "./api-context";

/*
 * Access-grant hooks (Settings → Users & access). Every key sits under "access"; a write also
 * refreshes "me" (the signed-in person's own grants and console role may have changed).
 *
 * Generated (ACA-183): the custom roles read and the writes that carry no target scope (create and
 * update a custom role, change a grant) come from `generated/hooks/access.ts` (`pnpm gen:hooks`;
 * resource "access" in services/endpoints.json, the "access" domain of hooks.config.json). A write
 * refreshes "access" and "me".
 *
 * Stays here, with its reason:
 *   - `useAccessGrants`, `useGiveAccessGrant`: the list filters by `scopePath` and a new grant names
 *     the node it applies to (`scopeId`), which the tenant-and-scope rule refuses as a hook
 *     parameter until the owner says how a target scope may be sent.
 *   - `useRevokeAccessGrant`, `useDeleteCustomRole`: the endpoints take no idempotency key (a bare
 *     id, repeated safely), so they are not registry writes.
 */

export const accessKeys = {
  grants: (q?: { subjectUserId?: string; includeRevoked?: boolean }) =>
    ["access", "grants", q ?? {}] as const,
  customRoles: () => endpointKeys.access.customRoles(),
};

export {
  useChangeAccessGrantMutation as useChangeAccessGrant,
  useCreateCustomRoleMutation as useCreateCustomRole,
  useCustomRoles,
  useUpdateCustomRoleMutation as useUpdateCustomRole,
} from "../generated/hooks/access";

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

export const useRevokeAccessGrant = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.revokeAccessGrant(id),
    onSettled: () =>
      Promise.all(["access", "me"].map((r) => qc.invalidateQueries({ queryKey: [r] }))),
  });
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
