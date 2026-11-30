import { useMutation, useQueryClient } from "@tanstack/react-query";

import type { AcademorixClient } from "../client";
import { endpointKeys } from "../generated/query-keys";
import { useApi } from "./api-context";

/*
 * Academorix ID links (cross-academy). Keys sit under "personLinks"; a request, decision or end
 * also refreshes "audit" (every step is audited).
 *
 * Generated (row 14.4): the hooks come from `generated/hooks/person-links.ts` (`pnpm academorix gen hooks`);
 * this file keeps the names screens import. Each open of the shared record is an audited read:
 * it never goes stale, never refetches on focus and never retries.
 *
 * The lookup stays here: it is rate limited and logged and answers exactly `{ found }`, so it is a
 * plain call (no idempotency key, never a background query, never retried) and is not a registry
 * write.
 */

export {
  useDecidePersonLinkMutation as useDecidePersonLink,
  useMyAcademorixIds,
  usePersonLinks,
  useRequestPersonLinkMutation as useRequestPersonLink,
  useRevokePersonLinkMutation as useRevokePersonLink,
  useSharedPersonRecord,
  useWithdrawPersonLinkMutation as useWithdrawPersonLink,
} from "../generated/hooks/person-links";

export const personLinkKeys = {
  overview: endpointKeys.personLinks.personLinks(),
  shared: (linkId: string) => endpointKeys.personLinks.sharedPersonRecord(linkId),
  family: endpointKeys.personLinks.myAcademorixIds(),
};

export const useLookupAcademorixId = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Parameters<AcademorixClient["lookupAcademorixId"]>[0]) =>
      api.lookupAcademorixId(input),
    retry: false,
    onSettled: () => qc.invalidateQueries({ queryKey: personLinkKeys.overview }),
  });
};
