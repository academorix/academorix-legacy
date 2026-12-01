import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { Id } from "@academorix/domain";

import type { CreateApiKeyInput } from "../platform/academy-admin";
import { newIdempotencyKey } from "../idempotency";
import { type EndpointSpec } from "../endpoint-registry";
import { useApi } from "./api-context";
import { useEndpointMutation } from "./endpoint-hooks";

import {
  useConfirmReplyToMutation,
  useDomainConnectOfferFor,
  useReplyToVerificationFor,
  useSendReplyToCodeMutation,
} from "../generated/hooks/academy-admin";
import { endpointKeys } from "../generated/query-keys";

/*
 * Settings → Integrations & API (API keys), Domains (custom domains) and Data & privacy (an
 * athlete's data export). Writes add an idempotency key and refresh the list they change; the
 * audit log follows. A created key's secret is in the mutation's answer only — never cached.
 *
 * Generated (ACA-183): 5 reads and 11 writes come from `generated/hooks/academy-admin.ts`
 * (`pnpm gen:hooks`; resource "academyAdmin" in services/endpoints.json, the "academy-admin"
 * domain of hooks.config.json). The reads keep the "admin" key root the console's other writes
 * refresh (["admin", <name>, params]); a write refreshes it, and the data export the audit log.
 * Copying the sandbox to live refreshes every read; the Reply-To saves put their answer into the
 * cache first (generated `onSuccess`) and refresh the audit log; the Reply-To read takes the caller's
 * poll (`pollMs`) through the generated read's `extra`.
 *
 * Stays here, with its reason:
 *   - `useCreateApiKey`: a key may be limited to one scope (`scopePath`), which the
 *     tenant-and-scope rule keeps out of a generated hook.
 *   - `useChangeWorkspaceSlug`: refreshes the session's academy list (`me`), a resource of its own.
 */

export const academyAdminKeys = {
  apiKeys: endpointKeys.academyAdmin.apiKeys(),
  domains: endpointKeys.academyAdmin.customDomains(),
  sandbox: endpointKeys.academyAdmin.sandbox(),
  replyTo: endpointKeys.academyAdmin.replyToVerificationFor(),
};

export {
  useAddCustomDomainMutation as useAddCustomDomain,
  useAthleteDataExportMutation as useAthleteDataExport,
  useApiKeys,
  useCopySandboxToLiveMutation as useCopySandboxToLive,
  useCreateSandboxMutation as useCreateSandbox,
  useCustomDomains,
  useEmailCustomDomainStepsMutation as useEmailCustomDomainSteps,
  useRemoveCustomDomainMutation as useRemoveCustomDomain,
  useRevokeApiKeyMutation as useRevokeApiKey,
  useRotateApiKeyMutation as useRotateApiKey,
  useSandbox,
  useVerifyCustomDomainMutation as useVerifyCustomDomain,
} from "../generated/hooks/academy-admin";

/** One-click DNS setup offer for a pending domain (Domain Connect); manual records stay. */
export const useDomainConnectOffer = (domainId: Id<"customDomain">, enabled = true) =>
  useDomainConnectOfferFor({ domainId }, enabled);

export const useCreateApiKey = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateApiKeyInput & { idempotencyKey?: string }) =>
      api.createApiKey({ ...input, idempotencyKey: input.idempotencyKey ?? newIdempotencyKey() }),
    onSettled: () => qc.invalidateQueries({ queryKey: academyAdminKeys.apiKeys }),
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

/**
 * The academy's Reply-To verification (spec 057 V.7). `pollMs` re-reads while a save's code is
 * still on its way (the code is mailed by a background step after the setting is saved).
 */
export const useReplyToVerification = (options: { enabled?: boolean; pollMs?: number } = {}) =>
  useReplyToVerificationFor(options.enabled ?? true, { refetchInterval: options.pollMs ?? false });

/** Mail a new code to the saved Reply-To address. */
export const useSendReplyToCode = () => {
  const qc = useQueryClient();
  return useSendReplyToCodeMutation({
    onSuccess: (view) => qc.setQueryData(academyAdminKeys.replyTo, view),
  });
};

/** Enter the mailed code. A wrong code is an `invalid_argument` on the `code` field. */
export const useConfirmReplyTo = () => {
  const qc = useQueryClient();
  return useConfirmReplyToMutation({
    onSuccess: (view) => qc.setQueryData(academyAdminKeys.replyTo, view),
  });
};
