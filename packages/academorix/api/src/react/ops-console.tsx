import { useMutation, useQueryClient } from "@tanstack/react-query";

import type { AcademorixClient } from "../client";
import { invalidationKeys, type EndpointSpec } from "../endpoint-registry";
import { useApi } from "./api-context";
import { useEndpointMutation, useEndpointQuery } from "./endpoint-hooks";

/*
 * Ops console hooks (ACA-505): the operator ticket inbox, release policy, the operator roster,
 * the operator trail and technical ops (jobs / dead letters).
 *
 * Generated (row 14.4): the hooks come from `generated/hooks/ops-console.ts` (`pnpm gen:hooks`);
 * this file keeps the names screens import. Writes refresh what they change and the trail; a
 * ticket or roster change also refreshes `support`, where the session's capabilities live.
 * Ticket threads are member free text: `sensitive`, so never kept once unused.
 * `useOperatorTickets({ status }?)` reads one page; `useInfiniteOperatorTickets` page by page
 * (`{ academy }` for one academy's, the workbench). `useInfiniteOperatorTenantRequests({ id })`
 * pages one academy's request log (ACA-2445).
 */

export {
  useInfiniteOperatorTenantRequests,
  useInfiniteOperatorTickets,
  useOperatorJobs,
  useOperatorLiveReleases,
  useOperatorReleases,
  useOperatorReplyTicketMutation as useOperatorReplyTicket,
  useOperatorResolveTicketMutation as useOperatorResolveTicket,
  useOperatorRetryDeadLetterMutation as useOperatorRetryDeadLetter,
  useOperatorRoster,
  useOperatorTicket,
  useOperatorTickets,
  useOperatorTrail,
  useRemoveOperatorRosterMutation as useRemoveOperatorRoster,
  useSetOperatorReleaseMutation as useSetOperatorRelease,
  useSetOperatorRosterMutation as useSetOperatorRoster,
} from "../generated/hooks/ops-console";

const opsRosterWrite: EndpointSpec = {
  resource: "opsRoster",
  op: "action",
  method: "PUT",
  invalidates: ["opsRoster", "opsTrail", "support"],
};

/** Invite an operator by email (roster `roster`): the roster and the trail are refetched. */
export const useInviteOperator = () =>
  useEndpointMutation(opsRosterWrite, (api, i: Parameters<typeof api.inviteOperator>[0]) =>
    api.inviteOperator(i),
  );

export const useResetOperatorFactor = () =>
  useEndpointMutation(opsRosterWrite, (api, i: Parameters<typeof api.resetOperatorFactor>[0]) =>
    api.resetOperatorFactor(i),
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

/**
 * ACA-2135: the founding offer's places used / total and terms. Same resource as the invites, so
 * issuing or revoking an invite (which takes or frees a place) refreshes it.
 */
const opsFoundingPlaces: EndpointSpec = {
  resource: "opsAcademyInvites",
  op: "get",
  method: "GET",
};
export const useOperatorFoundingPlaces = () =>
  useEndpointQuery(opsFoundingPlaces, {}, (api) => api.operatorFoundingPlaces());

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

/*
 * Starter policy texts (Ops > Starter policies; roster `platform_config` writes, every operator
 * reads). The list is refreshed by every write, and the trail with it. Never kept across mounts:
 * the screen asks "what is the text now".
 */
const opsStarterPolicies: EndpointSpec = {
  resource: "opsStarterPolicies",
  op: "list",
  method: "GET",
};
const opsStarterPolicyWrite: EndpointSpec = {
  resource: "opsStarterPolicies",
  op: "action",
  method: "POST",
  invalidates: ["opsStarterPolicies", "opsTrail"],
};

export const useOperatorStarterPolicies = () =>
  useEndpointQuery(opsStarterPolicies, {}, (api) => api.operatorStarterPolicies());

export const useSaveOperatorStarterDraft = () =>
  useEndpointMutation(
    opsStarterPolicyWrite,
    (api, i: Parameters<typeof api.saveOperatorStarterDraft>[0]) => api.saveOperatorStarterDraft(i),
  );

export const useDiscardOperatorStarterDraft = () =>
  useEndpointMutation(
    opsStarterPolicyWrite,
    (api, i: Parameters<typeof api.discardOperatorStarterDraft>[0]) =>
      api.discardOperatorStarterDraft(i),
  );

export const useApproveOperatorStarterVersion = () =>
  useEndpointMutation(
    opsStarterPolicyWrite,
    (api, i: Parameters<typeof api.approveOperatorStarterVersion>[0]) =>
      api.approveOperatorStarterVersion(i),
  );

/*
 * The platform's default notification wording (Ops > Notification wording; roster `platform_config`
 * writes, every operator reads). Every write refreshes the lists and the trail; never kept across
 * mounts: the screen asks "what is served now".
 */
const opsNotificationCopy: EndpointSpec = {
  resource: "opsNotificationCopy",
  op: "list",
  method: "GET",
};
const opsNotificationCopyWrite: EndpointSpec = {
  resource: "opsNotificationCopy",
  op: "action",
  method: "POST",
  invalidates: ["opsNotificationCopy", "opsTrail"],
};

export const useOperatorNotificationCopy = () =>
  useEndpointQuery(opsNotificationCopy, {}, (api) => api.operatorNotificationCopy());

export const useOperatorNotificationCopyOne = (key: string | null, locale: "en" | "ar" | "ru") =>
  useEndpointQuery(
    opsNotificationCopy,
    { key, locale },
    (api) => api.operatorNotificationCopyOne({ key: key!, locale }),
    { enabled: key !== null },
  );

export const useSaveOperatorNotificationCopyDraft = () =>
  useEndpointMutation(
    opsNotificationCopyWrite,
    (api, i: Parameters<typeof api.saveOperatorNotificationCopyDraft>[0]) =>
      api.saveOperatorNotificationCopyDraft(i),
  );

export const useDiscardOperatorNotificationCopyDraft = () =>
  useEndpointMutation(
    opsNotificationCopyWrite,
    (api, i: Parameters<typeof api.discardOperatorNotificationCopyDraft>[0]) =>
      api.discardOperatorNotificationCopyDraft(i),
  );

export const usePublishOperatorNotificationCopy = () =>
  useEndpointMutation(
    opsNotificationCopyWrite,
    (api, i: Parameters<typeof api.publishOperatorNotificationCopy>[0]) =>
      api.publishOperatorNotificationCopy(i),
  );

export const useWithdrawOperatorNotificationCopy = () =>
  useEndpointMutation(
    opsNotificationCopyWrite,
    (api, i: Parameters<typeof api.withdrawOperatorNotificationCopy>[0]) =>
      api.withdrawOperatorNotificationCopy(i),
  );
