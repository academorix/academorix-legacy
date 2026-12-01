import { useMutation, useQueryClient } from "@tanstack/react-query";

import type { EndpointSpec } from "../endpoint-registry";
import { useApi } from "./api-context";
import { useEndpointQuery } from "./endpoint-hooks";

/*
 * Approving a change the assistant proposed by email (ACA-2724). The page an email link opens reads
 * these; the server decides everything (whose link it is, whether it is still open).
 *
 *   useApprovalLink       what the page shows for the link (never cached, never retried)
 *   useApprovalLinkPress  the press: runs the link's control once
 */

const view: EndpointSpec = { resource: "assistant-approval-link", op: "get", method: "POST" };

/** The link's preview and control; re-read after the press. */
export const useApprovalLink = (
  link: { c: string; s: string; locale?: string } | null,
  enabled = true,
) =>
  useEndpointQuery(
    view,
    { c: link?.c ?? "", s: link?.s ?? "", ...(link?.locale ? { locale: link.locale } : {}) },
    (api, params) => api.approvalLinkView(params),
    {
      enabled: enabled && link !== null && link.c !== "" && link.s !== "",
      staleTime: 0,
      retry: false,
      refetchOnWindowFocus: false,
    },
  );

/**
 * The press. No idempotency key on purpose: a second press must answer the fixed message, never
 * repeat the first outcome. The link's view is re-read after it.
 */
export const useApprovalLinkPress = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Parameters<typeof api.approvalLinkPress>[0]) =>
      api.approvalLinkPress(input),
    onSettled: () => qc.invalidateQueries({ queryKey: [view.resource] }),
  });
};
