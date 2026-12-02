/**
 * @file go-live-requirements.tsx
 * @description Hooks for the console Requirements centre (ACA-2585, go-live-requirements.ts).
 *
 *   useGoLiveRequirements   the page: requirements, agreements, the go-live gate, `canAccept`
 *   useAcceptAgreement      accept ONE agreement (fresh idempotency key per press unless a retry
 *                           passes one); the answer replaces the page, and the go-live readiness
 *                           and audit reads refresh
 *
 * Tenant and scope come from the session. Errors are `ApiError`s for the screen to toast;
 * `aborted` (`tenancy_requirements_document_changed`) means the document changed: reload it.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";

import type { GoLiveRequirements } from "../platform/go-live-requirements";
import { useApi } from "./api-context";
import { useIdempotentWrite } from "./idempotent-write";

/** Query keys: the page lives under its own root, refreshed by every acceptance. */
export const goLiveRequirementKeys = { page: ["goLiveRequirements", "page"] as const };

/** The roots an acceptance refreshes: the page, the go-live readiness steps and the audit log. */
export const ACCEPT_AGREEMENT_ROOTS = ["goLiveRequirements", "readiness", "audit"] as const;

/** The requirements page (owners and admins; anyone else gets `permission_denied`). */
export const useGoLiveRequirements = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: goLiveRequirementKeys.page,
    queryFn: () => api.goLiveRequirements(),
    enabled,
    // Legal state: never shown from a stale copy once the page is opened again.
    staleTime: 0,
  });
};

/** Accept one agreement; the server's answer becomes the page at once, then the roots refresh. */
export const useAcceptAgreement = () => {
  const qc = useQueryClient();
  return useIdempotentWrite("acceptAgreement", {
    roots: ACCEPT_AGREEMENT_ROOTS,
    options: {
      onSuccess: (page: GoLiveRequirements) => {
        qc.setQueryData(goLiveRequirementKeys.page, page);
      },
    },
  });
};
