import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Id } from "@academorix/domain";

import type { ApiKeyAccess } from "../academy-admin";
import { newIdempotencyKey } from "../idempotency";
import { useApi } from "./api-context";

/*
 * Settings → Integrations & API (API keys), Domains (custom domains) and Data & privacy (an
 * athlete's data export). Writes add an idempotency key and refresh the list they change; the
 * audit log follows. A created key's secret is in the mutation's answer only — never cached.
 */

export const academyAdminKeys = {
  apiKeys: ["admin", "api-keys"] as const,
  domains: ["admin", "custom-domains"] as const,
};

export const useApiKeys = (enabled = true) => {
  const api = useApi();
  return useQuery({ queryKey: academyAdminKeys.apiKeys, queryFn: () => api.apiKeys(), enabled });
};

export const useCreateApiKey = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { name: string; access: ApiKeyAccess; idempotencyKey?: string }) =>
      api.createApiKey({ ...input, idempotencyKey: input.idempotencyKey ?? newIdempotencyKey() }),
    onSettled: () => qc.invalidateQueries({ queryKey: academyAdminKeys.apiKeys }),
  });
};

export const useRevokeApiKey = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { keyId: Id<"apiKey">; idempotencyKey?: string }) =>
      api.revokeApiKey({ ...input, idempotencyKey: input.idempotencyKey ?? newIdempotencyKey() }),
    onSettled: () => qc.invalidateQueries({ queryKey: academyAdminKeys.apiKeys }),
  });
};

export const useCustomDomains = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: academyAdminKeys.domains,
    queryFn: () => api.customDomains(),
    enabled,
  });
};

export const useAddCustomDomain = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { hostname: string; idempotencyKey?: string }) =>
      api.addCustomDomain({
        ...input,
        idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
      }),
    onSettled: () => qc.invalidateQueries({ queryKey: academyAdminKeys.domains }),
  });
};

export const useVerifyCustomDomain = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { domainId: Id<"customDomain"> }) =>
      api.verifyCustomDomain({ ...input, idempotencyKey: newIdempotencyKey() }),
    onSettled: () => qc.invalidateQueries({ queryKey: academyAdminKeys.domains }),
  });
};

export const useRemoveCustomDomain = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { domainId: Id<"customDomain"> }) =>
      api.removeCustomDomain({ ...input, idempotencyKey: newIdempotencyKey() }),
    onSettled: () => qc.invalidateQueries({ queryKey: academyAdminKeys.domains }),
  });
};

/** One athlete's data export (DSAR); the answer is the document to hand over. */
export const useAthleteDataExport = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { athleteId: Id<"athlete"> }) =>
      api.athleteDataExport({ ...input, idempotencyKey: newIdempotencyKey() }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["audit"] }),
  });
};
