import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Id } from "@academorix/domain";

import type { CreateApiKeyInput, CustomDomainPurpose } from "../platform/academy-admin";
import { newIdempotencyKey } from "../core/idempotency";
import { withIdempotencyKey, type EndpointSpec } from "../endpoint-registry";
import { useApi } from "./api-context";
import { useEndpointMutation } from "./endpoint-hooks";

/*
 * Settings → Integrations & API (API keys), Domains (custom domains) and Data & privacy (an
 * athlete's data export). Writes add an idempotency key and refresh the list they change; the
 * audit log follows. A created key's secret is in the mutation's answer only — never cached.
 */

export const academyAdminKeys = {
  apiKeys: ["admin", "api-keys"] as const,
  domains: ["admin", "custom-domains"] as const,
  sandbox: ["admin", "sandbox"] as const,
  replyTo: ["admin", "reply-to"] as const,
};

/** Is the active academy a sandbox, and which is its pair (row 20.28). */
export const useSandbox = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: academyAdminKeys.sandbox,
    queryFn: () => api.sandboxStatus(),
    enabled,
  });
};

/** From the live academy: create its sandbox (or get the one it has). */
export const useCreateSandbox = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { idempotencyKey?: string } = {}) =>
      api.createSandbox({ idempotencyKey: input.idempotencyKey ?? newIdempotencyKey() }),
    onSettled: () => qc.invalidateQueries({ queryKey: academyAdminKeys.sandbox }),
  });
};

/** From the live academy: copy the sandbox's settings onto it; everything may have changed. */
export const useCopySandboxToLive = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { idempotencyKey?: string } = {}) =>
      api.copySandboxToLive({ idempotencyKey: input.idempotencyKey ?? newIdempotencyKey() }),
    onSettled: () => qc.invalidateQueries(),
  });
};

export const useApiKeys = (enabled = true) => {
  const api = useApi();
  return useQuery({ queryKey: academyAdminKeys.apiKeys, queryFn: () => api.apiKeys(), enabled });
};

export const useCreateApiKey = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateApiKeyInput & { idempotencyKey?: string }) =>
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

export const useRotateApiKey = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { keyId: Id<"apiKey">; idempotencyKey?: string }) =>
      api.rotateApiKey({ ...input, idempotencyKey: input.idempotencyKey ?? newIdempotencyKey() }),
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

/** One-click DNS setup offer for a pending domain (Domain Connect); manual records stay. */
export const useDomainConnectOffer = (domainId: Id<"customDomain">, enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: [...academyAdminKeys.domains, "connect", domainId],
    queryFn: () => api.domainConnectOffer({ domainId }),
    enabled,
    staleTime: 60_000,
  });
};

export const useAddCustomDomain = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      hostname: string;
      purpose?: CustomDomainPurpose;
      idempotencyKey?: string;
    }) =>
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

/** "Send these steps by email": the DNS records to the caller's address or the one given. */
export const useEmailCustomDomainSteps = () => {
  const api = useApi();
  return useMutation({
    mutationFn: (input: { domainId: Id<"customDomain">; to?: string }) =>
      api.emailCustomDomainSteps(withIdempotencyKey(input)),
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

/**
 * The academy's Reply-To verification (spec 057 V.7). `pollMs` re-reads while a save's code is
 * still on its way (the code is mailed by a background step after the setting is saved).
 */
export const useReplyToVerification = (options: { enabled?: boolean; pollMs?: number } = {}) => {
  const api = useApi();
  return useQuery({
    queryKey: academyAdminKeys.replyTo,
    queryFn: () => api.replyToVerification(),
    enabled: options.enabled ?? true,
    refetchInterval: options.pollMs ?? false,
  });
};

/** Mail a new code to the saved Reply-To address. */
export const useSendReplyToCode = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.sendReplyToCode({ idempotencyKey: newIdempotencyKey() }),
    onSuccess: (view) => qc.setQueryData(academyAdminKeys.replyTo, view),
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: academyAdminKeys.replyTo }),
        qc.invalidateQueries({ queryKey: ["audit"] }),
      ]),
  });
};

/** Enter the mailed code. A wrong code is an `invalid_argument` on the `code` field. */
export const useConfirmReplyTo = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { code: string }) =>
      api.confirmReplyTo({ ...input, idempotencyKey: newIdempotencyKey() }),
    onSuccess: (view) => qc.setQueryData(academyAdminKeys.replyTo, view),
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: academyAdminKeys.replyTo }),
        qc.invalidateQueries({ queryKey: ["audit"] }),
      ]),
  });
};

const changeWorkspaceSlug: EndpointSpec = {
  resource: "workspaceSlug",
  op: "update",
  method: "PUT",
  invalidates: ["me"],
};

/** Change the workspace address; the session's academy list (`me`) carries the new slug. */
export const useChangeWorkspaceSlug = () =>
  useEndpointMutation(
    changeWorkspaceSlug,
    (api, input: Parameters<typeof api.changeWorkspaceSlug>[0]) => api.changeWorkspaceSlug(input),
  );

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
