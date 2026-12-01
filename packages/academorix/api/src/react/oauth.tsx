import { useMutation, useQueryClient } from "@tanstack/react-query";

import type { EndpointSpec } from "../endpoint-registry";
import { useApi } from "./api-context";
import { useEndpointMutation, useEndpointQuery } from "./endpoint-hooks";

/*
 * Outside assistants connecting with OAuth (ACA-2714). The consent page on the sign-in host and
 * the connected apps list read these; the server decides everything (who may allow, which academy,
 * which scopes).
 *
 *   useOAuthConsent      what the screen shows for the request's query string (never cached)
 *   useOAuthDecision     Allow or Cancel: answers where the browser goes next
 *   useOAuthGrants       the person's own connected apps
 *   useRevokeOAuthGrant  revoke one: every token stops at once
 */

const consent: EndpointSpec = { resource: "oauth-consent", op: "get", method: "POST" };

/** The screen for one authorization request; re-read after the academy is switched. */
export const useOAuthConsent = (query: string | null) =>
  useEndpointQuery(consent, { query: query ?? "" }, (api, params) => api.oauthConsent(params), {
    enabled: query !== null && query !== "",
    staleTime: 0,
    retry: false,
  });

/**
 * Allow or Cancel. It mints a code bound to this request each time (no idempotency key: a second
 * press must not return the first code), then the consent and the connected apps are re-read.
 */
export const useOAuthDecision = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Parameters<typeof api.oauthDecision>[0]) => api.oauthDecision(input),
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: [consent.resource] }),
        qc.invalidateQueries({ queryKey: ["oauth-grants"] }),
      ]),
  });
};

const grantsSpec: EndpointSpec = { resource: "oauth-grants", op: "list", method: "GET" };

export const useOAuthGrants = (enabled = true) =>
  useEndpointQuery(grantsSpec, {}, (api) => api.oauthGrants(), { enabled, staleTime: 0 });

const revoke: EndpointSpec = {
  resource: "oauth-grants",
  op: "delete",
  method: "DELETE",
  invalidates: ["oauth-grants"],
};

export const useRevokeOAuthGrant = () =>
  useEndpointMutation(revoke, (api, input: Parameters<typeof api.revokeOAuthGrant>[0]) =>
    api.revokeOAuthGrant(input),
  );
