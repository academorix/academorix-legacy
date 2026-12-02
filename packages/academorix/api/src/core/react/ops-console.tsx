import { useMutation, useQueryClient } from "@tanstack/react-query";

import type { AcademorixClient } from "../client";
import { invalidationKeys, type EndpointSpec } from "../endpoint-registry";
import { useApi } from "./api-context";
import { useEndpointMutation, useEndpointQuery } from "./endpoint-hooks";

/*
 * Ops console hooks (ACA-505): the operator ticket inbox, release policy, the operator roster,
 * the operator trail and technical ops (jobs / dead letters).
 *
 * Generated (row 14.4): the hooks come from `generated/hooks/ops-console.ts` (`pnpm academorix gen hooks`);
 * this file keeps the names screens import. Writes refresh what they change and the trail; a
 * ticket or roster change also refreshes `support`, where the session's capabilities live.
 * Ticket threads are member free text: `specialCategory`, so never kept once unused.
 * `useOperatorTickets({ status }?)` reads one page; `useInfiniteOperatorTickets` page by page
 * (`{ academy }` for one academy's, the workbench). `useInfiniteOperatorTenantRequests({ id })`
 * pages one academy's request log (ACA-2445).
 *
 * Stays here, with its reason: the operator's own endpoints are not in the endpoint registry (they
 * are the roster's, not the academy API's), so a hook here runs over a spec of its own. Of those,
 * `useIssueAcademyInvite` (an answer that holds a code, dropped at once), `useOperatorErasureConfirmation`
 * and `useOperatorRequestedFile` (a signed link asked on press, each ask on the trail) are
 * mutations over a client call with no idempotency key and `gcTime: 0`.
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

/*
 * "Reset second step" (ACA-2707 wave 0) takes two operators: `useResetOperatorFactor` ASKS (roster);
 * `useOperatorFactorResets` lists the requests and `useDecideOperatorFactorReset` approves or
 * declines one (another operator holding `roster` or `platform_config`) or withdraws it (the asker).
 * The server decides who may; `canApprove` / `canCancel` in the list are presentation only.
 */
const opsFactorResets: EndpointSpec = { resource: "opsFactorResets", op: "list", method: "GET" };
const opsFactorResetWrite: EndpointSpec = {
  resource: "opsFactorResets",
  op: "action",
  method: "PUT",
  invalidates: ["opsFactorResets", "opsRoster", "opsTrail"],
};

export const useResetOperatorFactor = () =>
  useEndpointMutation(
    opsFactorResetWrite,
    (api, i: Parameters<typeof api.resetOperatorFactor>[0]) => api.resetOperatorFactor(i),
  );

/** Pending and recent reset requests; never stale (another operator may decide at any time). */
export const useOperatorFactorResets = (enabled = true) =>
  useEndpointQuery(opsFactorResets, {}, (api) => api.operatorFactorResets(), {
    enabled,
    staleTime: 0,
  });

export const useDecideOperatorFactorReset = () =>
  useEndpointMutation(
    opsFactorResetWrite,
    (api, i: Parameters<typeof api.decideOperatorFactorReset>[0]) =>
      api.decideOperatorFactorReset(i),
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
 * Ops sales leads (ACA-2636, roster `support`): the five-stage board and the lead drawer. Like the
 * academy invites, the server takes no idempotency key for these writes (the buttons are disabled
 * while pending). Send invitation answers the invite code once: dropped from the cache as soon as
 * the screen lets go (`gcTime: 0`), and it refreshes the invites and founding places too.
 */
const opsSalesLeads: EndpointSpec = { resource: "opsSalesLeads", op: "list", method: "GET" };
const opsSalesLeadWrite: EndpointSpec = {
  resource: "opsSalesLeads",
  op: "action",
  method: "POST",
  invalidates: ["opsSalesLeads"],
};
const opsSalesLeadInvite: EndpointSpec = {
  resource: "opsSalesLeads",
  op: "action",
  method: "POST",
  invalidates: ["opsSalesLeads", "opsAcademyInvites"],
};

export const useOperatorSalesLeads = () =>
  useEndpointQuery(opsSalesLeads, {}, (api) => api.operatorSalesLeads());

function useSalesLeadWrite<I, O>(
  spec: EndpointSpec,
  call: (api: AcademorixClient, input: I) => Promise<O>,
) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation<O, Error, I>({
    mutationFn: (input) => call(api, input),
    gcTime: 0,
    onSettled: () =>
      Promise.all(invalidationKeys(spec).map((queryKey) => qc.invalidateQueries({ queryKey }))),
  });
}

export const useCreateSalesLead = () =>
  useSalesLeadWrite(
    opsSalesLeadWrite,
    (api, i: Parameters<AcademorixClient["createSalesLead"]>[0]) => api.createSalesLead(i),
  );

export const useUpdateSalesLead = () =>
  useSalesLeadWrite(
    opsSalesLeadWrite,
    (api, i: Parameters<AcademorixClient["updateSalesLead"]>[0]) => api.updateSalesLead(i),
  );

export const useDeleteSalesLead = () =>
  useSalesLeadWrite(opsSalesLeadWrite, (api, id: string) => api.deleteSalesLead(id));

/** The code comes back once, in `data.code`: show it, then `reset()`; never store or log it. */
export const useInviteSalesLead = () =>
  useSalesLeadWrite(
    opsSalesLeadInvite,
    (api, i: Parameters<AcademorixClient["inviteSalesLead"]>[0]) => api.inviteSalesLead(i),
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
 * An academy's erasure from Ops (ACA-2110). The progress is read fresh and polled every 30 seconds
 * while the academy is closing or erasing; starting or taking it back refreshes it, the academy
 * page and lists (`support`) and the trail. Both writes need a fresh second factor: the Ops
 * transport asks for it and sends the same request again with the same idempotency key.
 */
const opsErasure: EndpointSpec = { resource: "opsErasure", op: "get", method: "GET" };
const opsErasureWrite: EndpointSpec = {
  resource: "opsErasure",
  op: "action",
  method: "POST",
  invalidates: ["opsErasure", "support", "opsTrail"],
};

const ERASURE_POLL_MS = 30_000;

export const useOperatorErasure = (id: string | null) =>
  useEndpointQuery(opsErasure, { id: id ?? "" }, (api, p) => api.operatorErasure(p.id), {
    enabled: !!id,
    staleTime: 0,
    refetchInterval: (d) =>
      d && (d.status === "closing" || d.status === "erasing") ? ERASURE_POLL_MS : false,
  });

export const useStartOperatorErasure = () =>
  useEndpointMutation(opsErasureWrite, (api, i: Parameters<typeof api.startOperatorErasure>[0]) =>
    api.startOperatorErasure(i),
  );

export const useCancelOperatorErasure = () =>
  useEndpointMutation(opsErasureWrite, (api, i: Parameters<typeof api.cancelOperatorErasure>[0]) =>
    api.cancelOperatorErasure(i),
  );

/** A signed-link ask that is itself on the trail: settling refreshes the trail only. */
const opsTrailedLinkAsk: EndpointSpec = {
  resource: "opsTrail",
  op: "action",
  method: "POST",
  invalidates: ["opsTrail"],
};

/**
 * The written deletion confirmation's link, asked for when the operator presses Download (each
 * ask is on the trail, so it is never fetched on its own). The link lives five minutes: the
 * answer is dropped from the cache as soon as the screen lets go.
 */
export const useOperatorErasureConfirmation = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation<{ url: string; expiresAt: string }, Error, string>({
    mutationFn: (id) => api.operatorErasureConfirmation(id),
    gcTime: 0,
    onSettled: () =>
      Promise.all(
        invalidationKeys(opsTrailedLinkAsk).map((queryKey) => qc.invalidateQueries({ queryKey })),
      ),
  });
};

/*
 * File requests inside a support case (ACA-949): asking puts the operator's message in the thread
 * and refreshes the ticket and the inbox; the sent file's link is asked for when the operator
 * presses Open (each ask is on the trail) and dropped from the cache at once (five minutes).
 */
const opsTicketFileAsk: EndpointSpec = {
  resource: "opsTickets",
  op: "action",
  method: "POST",
  invalidates: ["opsTickets", "support", "opsTrail"],
};

export const useOperatorRequestFile = () =>
  useEndpointMutation(opsTicketFileAsk, (api, i: Parameters<typeof api.operatorRequestFile>[0]) =>
    api.operatorRequestFile(i),
  );

export const useOperatorRequestedFile = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation<{ url: string; expiresAt: string }, Error, { id: string; requestId: string }>({
    mutationFn: (i) => api.operatorRequestedFile(i),
    gcTime: 0,
    onSettled: () =>
      Promise.all(
        invalidationKeys(opsTrailedLinkAsk).map((queryKey) => qc.invalidateQueries({ queryKey })),
      ),
  });
};

/*
 * Platform incidents (R1-108d, ACA-1054; Ops > Incidents): every operator reads, roster `support`
 * declares and posts updates. Declaring or posting refreshes the list, the incident and the trail.
 */
const opsIncidents: EndpointSpec = { resource: "opsIncidents", op: "list", method: "GET" };
const opsIncident: EndpointSpec = { resource: "opsIncidents", op: "get", method: "GET" };
const opsIncidentWrite: EndpointSpec = {
  resource: "opsIncidents",
  op: "action",
  method: "POST",
  invalidates: ["opsIncidents", "opsTrail"],
};

export const useOperatorIncidents = (
  q: Parameters<AcademorixClient["operatorIncidents"]>[0] = {},
) => useEndpointQuery(opsIncidents, q ?? {}, (api, p) => api.operatorIncidents(p));

/** Pass null (or undefined) until the id is known. */
export const useOperatorIncident = (id: string | null | undefined) =>
  useEndpointQuery(opsIncident, { id: id ?? "" }, (api, p) => api.operatorIncident(p.id), {
    enabled: !!id,
  });

export const useDeclareOperatorIncident = () =>
  useEndpointMutation(
    opsIncidentWrite,
    (api, i: Parameters<typeof api.declareOperatorIncident>[0]) => api.declareOperatorIncident(i),
  );

export const usePostOperatorIncidentUpdate = () =>
  useEndpointMutation(
    opsIncidentWrite,
    (api, i: Parameters<typeof api.postOperatorIncidentUpdate>[0]) =>
      api.postOperatorIncidentUpdate(i),
  );

/*
 * Ops proposals (R1-32c, ACA-1015; Ops > Proposals): every operator reads, roster `billing` writes
 * and moves them. A write refreshes the list, the proposal and the trail.
 */
const opsProposals: EndpointSpec = { resource: "opsProposals", op: "list", method: "GET" };
const opsProposal: EndpointSpec = { resource: "opsProposals", op: "get", method: "GET" };
const opsProposalWrite: EndpointSpec = {
  resource: "opsProposals",
  op: "action",
  method: "POST",
  invalidates: ["opsProposals", "opsTrail"],
};

export const useOperatorProposals = (
  q: Parameters<AcademorixClient["operatorProposals"]>[0] = {},
) => useEndpointQuery(opsProposals, q ?? {}, (api, p) => api.operatorProposals(p));

/** Pass null (or undefined) until the id is known. */
export const useOperatorProposal = (id: string | null | undefined) =>
  useEndpointQuery(opsProposal, { id: id ?? "" }, (api, p) => api.operatorProposal(p.id), {
    enabled: !!id,
  });

export const useCreateOperatorProposal = () =>
  useEndpointMutation(
    opsProposalWrite,
    (api, i: Parameters<typeof api.createOperatorProposal>[0]) => api.createOperatorProposal(i),
  );

export const useMoveOperatorProposal = () =>
  useEndpointMutation(opsProposalWrite, (api, i: Parameters<typeof api.moveOperatorProposal>[0]) =>
    api.moveOperatorProposal(i),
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
