import { useMutation, useQueryClient } from "@tanstack/react-query";

import type { AcademorixClient } from "../client";
import { invalidationKeys, type EndpointSpec } from "../endpoint-registry";
import type { SupportTicketStatus } from "../support";
import { useApi } from "./api-context";
import { useEndpointMutation, useEndpointQuery } from "./endpoint-hooks";

/*
 * Ops console hooks (ACA-505) on the generator's runtime half: the operator ticket inbox,
 * release policy, the operator roster, the operator trail and technical ops (jobs / dead letters). Keys `[resource, op, params]`;
 * writes carry an idempotency key and refresh what they change (a roster change also refreshes
 * `support`, where the session's capabilities live). Ticket threads are member free text:
 * `sensitive`, so never kept once unused.
 */

const opsTickets: EndpointSpec = {
  resource: "opsTickets",
  op: "list",
  method: "GET",
  params: ["status", "cursor", "limit"],
  paginated: "cursor",
};
const opsTicket: EndpointSpec = {
  resource: "opsTickets",
  op: "get",
  method: "GET",
  params: ["id"],
  sensitive: true,
};
const opsTicketWrite: EndpointSpec = {
  resource: "opsTickets",
  op: "action",
  method: "POST",
  invalidates: ["opsTickets", "support"],
};
const opsReleases: EndpointSpec = { resource: "opsReleases", op: "list", method: "GET" };
const setOpsRelease: EndpointSpec = {
  resource: "opsReleases",
  op: "update",
  method: "PUT",
  invalidates: ["opsReleases", "opsTrail"],
};
const opsRoster: EndpointSpec = { resource: "opsRoster", op: "list", method: "GET" };
const opsRosterWrite: EndpointSpec = {
  resource: "opsRoster",
  op: "action",
  method: "PUT",
  invalidates: ["opsRoster", "opsTrail", "support"],
};
const opsTrail: EndpointSpec = { resource: "opsTrail", op: "list", method: "GET" };
const opsJobs: EndpointSpec = { resource: "opsJobs", op: "list", method: "GET" };
const opsJobRetry: EndpointSpec = {
  resource: "opsJobs",
  op: "action",
  method: "POST",
  invalidates: ["opsJobs", "opsTrail"],
};

export const useOperatorTickets = (status?: SupportTicketStatus) =>
  useEndpointQuery(opsTickets, { status: status ?? null }, (api, p) =>
    api.operatorTickets(p.status ? { status: p.status } : {}),
  );

export const useOperatorTicket = (id: string | null) =>
  useEndpointQuery(opsTicket, { id: id ?? "" }, (api, p) => api.operatorTicket(p.id), {
    enabled: !!id,
  });

export const useOperatorReplyTicket = () =>
  useEndpointMutation(opsTicketWrite, (api, i: Parameters<typeof api.operatorReplyTicket>[0]) =>
    api.operatorReplyTicket(i),
  );

export const useOperatorResolveTicket = () =>
  useEndpointMutation(opsTicketWrite, (api, i: Parameters<typeof api.operatorResolveTicket>[0]) =>
    api.operatorResolveTicket(i),
  );

export const useOperatorReleases = () =>
  useEndpointQuery(opsReleases, {}, (api) => api.operatorReleases());

export const useSetOperatorRelease = () =>
  useEndpointMutation(setOpsRelease, (api, i: Parameters<typeof api.setOperatorRelease>[0]) =>
    api.setOperatorRelease(i),
  );

export const useOperatorRoster = () =>
  useEndpointQuery(opsRoster, {}, (api) => api.operatorRoster());

export const useSetOperatorRoster = () =>
  useEndpointMutation(opsRosterWrite, (api, i: Parameters<typeof api.setOperatorRoster>[0]) =>
    api.setOperatorRoster(i),
  );

export const useRemoveOperatorRoster = () =>
  useEndpointMutation(opsRosterWrite, (api, i: Parameters<typeof api.removeOperatorRoster>[0]) =>
    api.removeOperatorRoster(i),
  );

export const useResetOperatorFactor = () =>
  useEndpointMutation(opsRosterWrite, (api, i: Parameters<typeof api.resetOperatorFactor>[0]) =>
    api.resetOperatorFactor(i),
  );

export const useOperatorTrail = () => useEndpointQuery(opsTrail, {}, (api) => api.operatorTrail());

/** Technical ops (ACA-505): background jobs, dead letters, crons. */
export const useOperatorJobs = () => useEndpointQuery(opsJobs, {}, (api) => api.operatorJobs());

export const useOperatorRetryDeadLetter = () =>
  useEndpointMutation(opsJobRetry, (api, i: Parameters<typeof api.operatorRetryDeadLetter>[0]) =>
    api.operatorRetryDeadLetter(i),
  );

/*
 * Academy invites (invite-only sign-up, roster `support`). The server takes no idempotency key
 * for these two writes, so they do not go through `useEndpointMutation`: issuing twice makes two
 * codes (the button is disabled while pending) and revoking twice is harmless.
 */
const opsAcademyInvites: EndpointSpec = {
  resource: "opsAcademyInvites",
  op: "list",
  method: "GET",
};
const opsAcademyInviteWrite: EndpointSpec = {
  resource: "opsAcademyInvites",
  op: "action",
  method: "POST",
  invalidates: ["opsAcademyInvites"],
};

export const useOperatorAcademyInvites = () =>
  useEndpointQuery(opsAcademyInvites, {}, (api) => api.operatorAcademyInvites());

function useAcademyInviteWrite<I, O>(call: (api: AcademorixClient, input: I) => Promise<O>) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation<O, Error, I>({
    mutationFn: (input) => call(api, input),
    // The answer to an issue holds the code: dropped from the cache as soon as the screen lets go.
    gcTime: 0,
    onSettled: () =>
      Promise.all(
        invalidationKeys(opsAcademyInviteWrite).map((queryKey) =>
          qc.invalidateQueries({ queryKey }),
        ),
      ),
  });
}

/** The code comes back once, in `data.code`: show it, then `reset()`; never store or log it. */
export const useIssueAcademyInvite = () =>
  useAcademyInviteWrite((api, i: Parameters<AcademorixClient["issueAcademyInvite"]>[0]) =>
    api.issueAcademyInvite(i),
  );

export const useRevokeAcademyInvite = () =>
  useAcademyInviteWrite((api, id: string) => api.revokeAcademyInvite(id));

/** Frees the founding place a redeemed invite holds; `data.released` false means it held none. */
export const useReleaseFoundingOfferPlace = () =>
  useAcademyInviteWrite((api, i: Parameters<AcademorixClient["releaseFoundingOfferPlace"]>[0]) =>
    api.releaseFoundingOfferPlace(i),
  );

/*
 * Mark an academy live (pilot go-live, roster `support`): a reason and an idempotency key, audited
 * server-side. The academy page, the lists and the trail live under `support` / `opsTrail`.
 */
const opsMarkLive: EndpointSpec = {
  resource: "opsAcademyLive",
  op: "action",
  method: "POST",
  invalidates: ["support", "opsTrail"],
};

export const useMarkAcademyLive = () =>
  useEndpointMutation(opsMarkLive, (api, i: Parameters<typeof api.markAcademyLive>[0]) =>
    api.markAcademyLive(i),
  );
