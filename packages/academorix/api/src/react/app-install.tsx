import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";

import { withIdempotencyKey } from "../endpoint-registry";
import { useApi } from "./api-context";

/*
 * Installing an app of the Apps store from the console (ACA-2606), over `AppInstallApi`
 * (src/app-install.ts). The server decides everything (status, price, plan, academy, who may add);
 * these hooks only ask and refresh. Every write carries an idempotency key (`withIdempotencyKey`).
 *
 *   the drawer        useAddOnInstallQuote, useInstallAddOn, useRequestAddOn
 *   Requests tab      useAddOnRequests, useDeclineAddOnRequest
 */

export const appInstallKeys = {
  all: ["tenancy", "add-on-install"] as const,
  quote: (addOn: string) => ["tenancy", "add-on-install", addOn] as const,
  requests: ["tenancy", "add-on-requests"] as const,
  /** The add-ons the academy has (`useAcademyAddOns`): an install changes them. */
  addOns: ["tenancy", "add-ons"] as const,
};

const settle = (qc: QueryClient) => {
  void qc.invalidateQueries({ queryKey: appInstallKeys.all });
  void qc.invalidateQueries({ queryKey: appInstallKeys.requests });
  void qc.invalidateQueries({ queryKey: appInstallKeys.addOns });
};

/** The drawer's quote for one add-on (`own_domain`); null until the address names one. */
export function useAddOnInstallQuote(addOn: string | null) {
  const api = useApi();
  return useQuery({
    queryKey: appInstallKeys.quote(addOn ?? ""),
    queryFn: () => api.addOnInstallQuote(addOn ?? ""),
    enabled: addOn !== null,
    retry: false,
  });
}

/** Add the app (whoever may manage billing). */
export function useInstallAddOn() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (i: { addOn: string }) => api.installAddOn(withIdempotencyKey(i)),
    onSuccess: () => settle(qc),
  });
}

/** Ask the owners to add it (staff who may not); the request carries the server's price. */
export function useRequestAddOn() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (i: { addOn: string }) => api.requestAddOn(withIdempotencyKey(i)),
    onSuccess: () => settle(qc),
  });
}

/** The academy's pending requests (owners; others get `permission_denied`). */
export function useAddOnRequests(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: appInstallKeys.requests,
    queryFn: () => api.addOnRequests(),
    enabled,
    retry: false,
  });
}

/** Decline one request (owners). */
export function useDeclineAddOnRequest() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (i: { id: string }) => api.declineAddOnRequest(withIdempotencyKey(i)),
    onSuccess: () => settle(qc),
  });
}
