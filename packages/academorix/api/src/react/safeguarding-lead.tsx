/**
 * @file safeguarding-lead.tsx
 * @description Hooks for naming the safeguarding lead (ACA-2881, safeguarding-lead.ts).
 *
 *   useSafeguardingLead              owners / admins: the open request, `canNominate`, candidates
 *   useNominateSafeguardingLead      ask one staff member (an idempotency key per press)
 *   useCancelSafeguardingLeadNomination  cancel the open request
 *   useMySafeguardingLeadOffer       the person asked: their own request
 *   useAcceptSafeguardingLead        accept (the server asks for a fresh second factor first:
 *                                    `step_up_required`; confirm, then call again)
 *   useDeclineSafeguardingLead       decline
 *   useConfirmSafeguardingLeadGrant  another academy-wide owner confirms a `dsl` grant the 90-day
 *                                    rule held back (ACA-2885); the giver then tries again
 *
 * Purpose: the one way screens read and write these endpoints.
 * Boundary: tenant and scope come from the session; errors are `ApiError`s the screen toasts.
 * Every write refreshes the request, the requirements centre, the go-live steps and the audit log;
 * an acceptance changes what the person may see at all, so every read is refreshed.
 * Runtime: React (console; any app with an `ApiProvider`).
 * Governing contract: Linear ACA-2881, ACA-2885; AGENTS.md rules 1 and 4.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { useApi } from "./api-context";
import { useIdempotentWrite } from "./idempotent-write";

/** Query keys: owners' view and the person-asked view live under one root. */
export const safeguardingLeadKeys = {
  state: ["safeguardingLead", "state"] as const,
  offer: ["safeguardingLead", "offer"] as const,
};

/** What a request write refreshes: the request, the requirements centre, go-live and the audit log. */
export const SAFEGUARDING_LEAD_ROOTS = [
  "safeguardingLead",
  "goLiveRequirements",
  "readiness",
  "audit",
] as const;

/** The open request, whether the caller may ask, and who may be asked (owners and admins). */
export const useSafeguardingLead = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: safeguardingLeadKeys.state,
    queryFn: () => api.safeguardingLead(),
    enabled,
    // Who may be asked changes with every answer: never shown from a stale copy.
    staleTime: 0,
  });
};

/** Ask one staff member to be the safeguarding lead. */
export const useNominateSafeguardingLead = () =>
  useIdempotentWrite("nominateSafeguardingLead", { roots: SAFEGUARDING_LEAD_ROOTS });

/** Cancel the academy's open request. */
export const useCancelSafeguardingLeadNomination = () =>
  useIdempotentWrite("cancelSafeguardingLeadNomination", { roots: SAFEGUARDING_LEAD_ROOTS });

/** The caller's own request (the page the notice opens). */
export const useMySafeguardingLeadOffer = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: safeguardingLeadKeys.offer,
    queryFn: () => api.mySafeguardingLeadOffer(),
    enabled,
    staleTime: 0,
  });
};

/** Accept the request; afterwards every read is refreshed (the person is now a lead). */
export const useAcceptSafeguardingLead = () => {
  const qc = useQueryClient();
  return useIdempotentWrite("acceptSafeguardingLead", {
    roots: SAFEGUARDING_LEAD_ROOTS,
    options: {
      onSuccess: () => {
        void qc.invalidateQueries();
      },
    },
  });
};

/** Decline the request. */
export const useDeclineSafeguardingLead = () =>
  useIdempotentWrite("declineSafeguardingLead", { roots: SAFEGUARDING_LEAD_ROOTS });

/** Confirm a `dsl` grant waiting for another owner (the 90-day rule, ACA-2885). */
export const useConfirmSafeguardingLeadGrant = () =>
  useIdempotentWrite("confirmSafeguardingLeadGrant", { roots: SAFEGUARDING_LEAD_ROOTS });
