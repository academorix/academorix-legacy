import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";

import type { SetMemberAiCapInput } from "../ai-credits";
import type { AiHintKind, UiApp } from "@academorix/domain";

import type {
  AiAssistantChannel,
  AiChatStartChannel,
  AiClientBlockInput,
  AiHints,
  CreateConnectorGrantInput,
  OutsideApprovalDeclineInput,
  OutsideApprovalPressInput,
  RecordAiChannelProviderInput,
  SetAiChannelConsentInput,
  SetAiPolicyCeilingInput,
  SetAiPolicyInput,
  SetAcademyAiFeaturesInput,
  SetAiPermissionsInput,
  AssistantDraftFeedbackInput,
  SetAiPreferencesInput,
  DeleteAssistantThreadInput,
  RenameAssistantThreadInput,
  ResetPlatformGuideInput,
  SaveGuideInput,
  SavePlatformGuideInput,
  SetAssistantWorkflowInput,
  EditTermDraftInput,
  SetTermDraftStatusInput,
  ShareTermDraftInput,
} from "../assistant";
import { withIdempotencyKey, type EndpointSpec } from "../endpoint-registry";
import { endpointKeys } from "../generated/query-keys";
import { useApi } from "./api-context";
import { useRealtime } from "./collaboration";
import { useEndpointMutation, useEndpointQuery } from "./endpoint-hooks";
import { notificationKeys } from "./notifications";

/*
 * Assistant hooks (services/insights/assistant over services/platform/ai). A capability run is a
 * draft — it writes nothing, so it refreshes only this month's usage (the AI settings read).
 *
 * Generated (row 14.4): `useAiSettings(enabled)` (whether AI is on for this academy and, for
 * staff, provider, secrets and usage; fresh for 60 s), `useUpdateAiSettings` and `useAssistantRun`
 * come from `generated/hooks/assistant.ts` (`pnpm gen:hooks`). Chat stays here: it is a socket
 * per question (`Realtime.assistantChat`), null where no realtime connection exists. Saved
 * conversations (`ai.threads`) are the caller's own, on the generator's runtime half (keys
 * `["assistantThreads", op, params]`; rename / delete refresh every "assistantThreads" read).
 * Every other write carries an idempotency key from `withIdempotencyKey`.
 */

export {
  useAiSettings,
  useAssistantRunMutation as useAssistantRun,
  useUpdateAiSettingsMutation as useUpdateAiSettings,
  useCheckAiProviderMutation as useCheckAiProvider,
  useMyAssistantJobs,
} from "../generated/hooks/assistant";

export const assistantKeys = {
  aiSettings: endpointKeys.assistant.aiSettings(),
  availability: ["assistant", "availability"] as const,
  /** Every saved-conversation read (list and detail), for a refresh after a chat turn. */
  threads: ["assistantThreads"] as const,
  /** AI credits (ADR 0038): the caller's month, the academy's view, operator spend / feedback. */
  myCredits: ["assistant", "ai-credits", "me"] as const,
  academyCredits: ["assistant", "ai-credits", "academy"] as const,
  allowances: ["assistant", "ai-credits", "allowances"] as const,
  myChannelUsage: ["assistant", "ai-channel-usage", "me"],
  academyChannelUsage: ["assistant", "ai-channel-usage", "academy"],
  operatorSpend: (months: number) => ["assistant", "ai-operator", "spend", months] as const,
  operatorFeedback: (days: number) => ["assistant", "ai-operator", "feedback", days] as const,
  operatorProviders: ["assistant", "ai-operator", "providers"] as const,
  /** The Sidekick settings drawer's answer and the caller's own hint counters (plan §4, §5). */
  sidekick: ["assistant", "sidekick"] as const,
  hints: ["assistant", "hints"] as const,
  /** AI permissions (plan §14): the caller's effective view and the academy's ceiling. */
  permissions: ["assistant", "permissions"] as const,
  academyFeatures: ["assistant", "academy-features"] as const,
  /** Outside assistants: the consent preview and the caller's Connected apps. */
  /** Every consent preview (any client), for a refresh after a grant. */
  connectorConsents: ["assistant", "connectors", "consent"] as const,
  /** Writes outside assistants asked for, waiting on the caller (ACA-2723): the list and one card. */
  outsideApprovals: ["assistant", "approvals", "outside"] as const,
  outsideApproval: (id: string) => ["assistant", "approvals", "outside", id] as const,
  connectorConsent: (client: string) => ["assistant", "connectors", "consent", client] as const,
  connectorGrants: ["assistant", "connectors", "grants"] as const,
  /** Where AI data goes (ACA-2747): the academy admin's view. */
  aiDataFlow: ["assistant", "ai", "data-flow"] as const,
  /** The academy's AI policy (ACA-2744) and an organization's ceiling over its academies. */
  aiPolicy: ["assistant", "ai", "policy"],
  /** The connect buttons for outside assistants (ACA-2748). */
  aiConnectOptions: ["assistant", "ai", "connect-options"],
  aiPolicyCeiling: (accountId: string) => ["assistant", "ai", "policy-ceiling", accountId],
  /** The caller's own Assistant switches per channel (ACA-2755). */
  aiChannelConsents: ["assistant", "ai", "channel-consents"] as const,
  connectorStaffSwitch: ["assistant", "connectors", "staff-switch"] as const,
  /** Linking a chat (ACA-2718): the page's view of a sign-in or step-up link, and Connected apps. */
  // One page, one token: the token itself is never part of a key (nothing persists or logs it).
  channelLinkRequest: ["assistant", "channel-links", "request"] as const,
  channelStepUp: ["assistant", "channel-links", "step-up"] as const,
  channelLinks: ["assistant", "channel-links"] as const,
  /** ACA-2748: the caller's app-started link for one chat (WhatsApp or Telegram). */
  channelLinkStart: (channel: AiChatStartChannel) =>
    ["assistant", "channel-links", "start", channel] as const,
  savedGuides: (app: string) => ["assistant", "guides", app] as const,
  /** The platform scope of the guides store: the apps' read (per app) and Ops' full list. */
  platformGuides: (app: string) => ["assistant", "guides", "platform", app] as const,
  platformGuidesAll: ["assistant", "guides", "platform"] as const,
  operatorPlatformGuides: ["assistant", "guides", "operator"] as const,
  /** Ops: the outside assistant apps an operator blocked (ACA-2746). */
  operatorAiClientBlocks: ["assistant", "ai-clients", "blocks"] as const,
};

/**
 * Whether Academorix AI is available to the signed-in person (DPIA C10: never for an athlete
 * under 18). The apps hide their AI entry points from this answer; the server still refuses.
 */
export function useAssistantAvailability(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: assistantKeys.availability,
    queryFn: () => api.assistantAvailability(),
    enabled,
    staleTime: 5 * 60_000,
  });
}

/**
 * The signed-in person's AI credits this month: used, remaining, their cap and what it is "of",
 * and the reset date. Every figure is the server's ledger (ADR 0038).
 */
export function useMyAiCredits(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: assistantKeys.myCredits,
    queryFn: () => api.myAiCredits(),
    enabled,
    staleTime: 60_000,
  });
}

/** The academy's AI credits: by feature, by member (names), allowance and limits (owners / admins). */
export function useAcademyAiCredits(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: assistantKeys.academyCredits,
    queryFn: () => api.academyAiCredits(),
    enabled,
    staleTime: 60_000,
  });
}

/**
 * The signed-in person's month by channel (in the app, WhatsApp, Telegram, email, Apple, the
 * morning brief: questions and credits) and their outside-assistant calls per app, counted and
 * never charged (ACA-2751). Every figure is the server's ledger.
 */
export function useMyAiChannelUsage(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: assistantKeys.myChannelUsage,
    queryFn: () => api.myAiChannelUsage(),
    enabled,
    staleTime: 60_000,
  });
}

/**
 * The academy's month by channel with member counts, outside-assistant calls per app and what
 * sending on chat apps and email cost (integer minor units; owners / admins, the server decides).
 */
export function useAcademyAiChannelUsage(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: assistantKeys.academyChannelUsage,
    queryFn: () => api.academyAiChannelUsage(),
    enabled,
    staleTime: 60_000,
  });
}

/**
 * The academy's two AI allowances this month (owners / admins): the Sidekick meter (credits) and
 * the Video Analytics meter (videos), each with used / allowance / packs. A pool switched off is
 * null. Every figure is the server's ledger.
 */
export function useAiAllowances(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: assistantKeys.allowances,
    queryFn: () => api.aiAllowances(),
    enabled,
    staleTime: 60_000,
  });
}

/** Set one member's monthly AI credit cap (0 = none, null = the academy's); refreshes both views. */
export function useSetMemberAiCap() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Omit<SetMemberAiCapInput, "idempotencyKey">) =>
      api.setMemberAiCap(withIdempotencyKey(input)),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: assistantKeys.academyCredits });
      void qc.invalidateQueries({ queryKey: assistantKeys.myCredits });
    },
  });
}

/** Platform operators: AI credits and provider cost per academy per month. */
export function useAiOperatorSpend(months = 3, enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: assistantKeys.operatorSpend(months),
    queryFn: () => api.aiOperatorSpend({ months }),
    enabled,
  });
}

/** Platform operators: the health line per AI provider (Ops > System health); each minute. */
export function useAiProviderHealth(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: assistantKeys.operatorProviders,
    queryFn: () => api.aiProviderHealth(),
    enabled,
    refetchInterval: 60_000,
  });
}

/** Platform operators: AI feedback per capability / model / price version over `days`. */
export function useAiOperatorFeedback(days = 30, enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: assistantKeys.operatorFeedback(days),
    queryFn: () => api.assistantOperatorFeedback({ days }),
    enabled,
  });
}

/**
 * Operator assist (phase 4): AI triage of one support request on the operator's press. A
 * mutation (not a query) so a model is called only when the operator asks; nothing is sent or
 * stored — the operator edits the draft and replies through the normal reply hook.
 */
export function useOperatorTicketAiTriage() {
  const api = useApi();
  return useMutation({ mutationFn: (id: string) => api.operatorTicketAiTriage({ id }) });
}

/** Operator assist: an AI summary of one academy's roll-up counts, on the operator's press. */
export function useOperatorAcademyAiHealth() {
  const api = useApi();
  return useMutation({ mutationFn: (id: string) => api.operatorAcademyAiHealth({ id }) });
}

/**
 * The Ops assistant (ACA-1048): a reply and suggested actions on the operator's press. A mutation
 * so a model is called only when asked; it changes nothing. Each suggestion runs only when the
 * operator confirms its card, through the action's own hook (`useOperatorTenantAction`,
 * `useSetAcademySuspended`, `useMarkAcademyLive`).
 */
export function useOperatorAssistant() {
  const api = useApi();
  return useMutation({
    mutationFn: (i: {
      question: string;
      academyId?: string;
      /** ACA-2446: the last turn, for a follow-up. */
      previous?: { question: string; reply: string };
    }) => api.operatorAssistant(i),
  });
}

/** The streaming chat, or null without a realtime connection. */
export function useAssistantChat() {
  const realtime = useRealtime();
  return useMemo(() => realtime?.assistantChat() ?? null, [realtime]);
}

const threadList: EndpointSpec = {
  resource: "assistantThreads",
  op: "list",
  method: "GET",
  params: ["limit", "before"],
  paginated: "cursor",
};
const threadDetail: EndpointSpec = {
  resource: "assistantThreads",
  op: "get",
  method: "GET",
  params: ["id"],
};
const renameThread: EndpointSpec = {
  resource: "assistantThreads",
  op: "update",
  method: "PATCH",
  invalidates: ["assistantThreads"],
};
const deleteThread: EndpointSpec = {
  resource: "assistantThreads",
  op: "delete",
  method: "DELETE",
  invalidates: ["assistantThreads"],
};

/** The caller's saved conversations, most recent first (empty while `ai.threads` is off). */
export const useAssistantThreads = (
  opts: { limit?: number; before?: string | null; enabled?: boolean } = {},
) =>
  useEndpointQuery(
    threadList,
    { limit: opts.limit ?? 20, before: opts.before ?? null },
    (api, p) => api.assistantThreads({ limit: p.limit, ...(p.before ? { before: p.before } : {}) }),
    { enabled: opts.enabled ?? true },
  );

/** One saved conversation with its messages (a null id fetches nothing). */
export const useAssistantThread = (id: string | null, enabled = true) =>
  useEndpointQuery(threadDetail, { id: id ?? "" }, (api, p) => api.assistantThread(p.id), {
    enabled: enabled && !!id,
  });

/** Rename a saved conversation (the owner's own). */
export const useRenameAssistantThread = () =>
  useEndpointMutation(renameThread, (api, input: RenameAssistantThreadInput) =>
    api.renameAssistantThread(input),
  );

/** Delete a saved conversation and its messages (the owner's own). */
export const useDeleteAssistantThread = () =>
  useEndpointMutation(deleteThread, (api, input: DeleteAssistantThreadInput) =>
    api.deleteAssistantThread(input),
  );

const draftFeedback: EndpointSpec = {
  resource: "assistantDrafts",
  op: "action",
  method: "POST",
  // A saved conversation shows the caller's own verdict on each answer.
  invalidates: ["assistantThreads"],
};

/** Thumbs up / down on an AI draft (a chat answer's `draftId`): the asker's own verdict. */
export const useAssistantDraftFeedback = () =>
  useEndpointMutation(draftFeedback, (api, input: AssistantDraftFeedbackInput) =>
    api.assistantDraftFeedback(input),
  );

const workflowList: EndpointSpec = {
  resource: "assistantWorkflows",
  op: "list",
  method: "GET",
};
const setWorkflow: EndpointSpec = {
  resource: "assistantWorkflows",
  op: "update",
  method: "PUT",
  invalidates: ["assistantWorkflows"],
};

/**
 * The scheduled AI workflows (coach morning brief, family weekly summary) with the server's
 * `available` and the caller's `optedIn`. Show a toggle only where `available` is true.
 */
export const useAssistantWorkflows = (enabled = true) =>
  useEndpointQuery(workflowList, {}, (api) => api.assistantWorkflows(), { enabled });

/** Opt in or out of one scheduled AI workflow (the caller's own choice; idempotent). */
export const useSetAssistantWorkflow = () =>
  useEndpointMutation(setWorkflow, (api, input: SetAssistantWorkflowInput) =>
    api.setAssistantWorkflow(input),
  );

const termDraftList: EndpointSpec = {
  resource: "assistantTermDrafts",
  op: "list",
  method: "GET",
  params: ["athleteId", "termKey"],
};
const termDraftWrite: EndpointSpec = {
  resource: "assistantTermDrafts",
  op: "update",
  method: "PUT",
  invalidates: ["assistantTermDrafts"],
};
const termDraftShare: EndpointSpec = {
  resource: "assistantTermDrafts",
  op: "action",
  method: "POST",
  invalidates: ["assistantTermDrafts"],
};

/**
 * The coach's own term report drafts (`ai.workflows.termReports`), optionally for one athlete
 * and / or term. Pass `enabled` from the flag and the server's `available`; never anyone else's.
 */
export const useAssistantTermDrafts = (
  q: { athleteId?: string; termKey?: string } = {},
  enabled = true,
) =>
  useEndpointQuery(
    termDraftList,
    { athleteId: q.athleteId ?? "", termKey: q.termKey ?? "" },
    (api, p) =>
      api.assistantTermDrafts({
        ...(p.athleteId ? { athleteId: p.athleteId } : {}),
        ...(p.termKey ? { termKey: p.termKey } : {}),
      }),
    { enabled },
  );

/** Replace a term draft's text (the coach's own; idempotent). */
export const useEditAssistantTermDraft = () =>
  useEndpointMutation(termDraftWrite, (api, input: EditTermDraftInput) =>
    api.editAssistantTermDraft(input),
  );

/** Keep or discard a term draft (the coach's own; idempotent). */
export const useSetAssistantTermDraftStatus = () =>
  useEndpointMutation(termDraftWrite, (api, input: SetTermDraftStatusInput) =>
    api.setAssistantTermDraftStatus(input),
  );

/** Share a kept term draft with the family as a coach note (once; idempotent). */
export const useShareAssistantTermDraft = () =>
  useEndpointMutation(termDraftShare, (api, input: ShareTermDraftInput) =>
    api.shareAssistantTermDraft(input),
  );

// --- the Sidekick settings drawer, preferences and hints (plan ai-full-scope §4, §5) ---------

/**
 * The Sidekick settings drawer: the tabs this person gets (the server's answer, never a client
 * role check) and their own preferences. not_found while `ai.sidekick.settings` is off — pass
 * `enabled` from `useAssistantAvailability().data?.features?.settings`.
 */
export function useSidekickSettings(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: assistantKeys.sidekick,
    queryFn: () => api.sidekickSettings(),
    enabled,
    staleTime: 60_000,
  });
}

/** Set the caller's own tone / length / reply language / dictation / hint suggestions. */
export function useSetAiPreferences() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Omit<SetAiPreferencesInput, "idempotencyKey">) =>
      api.setAiPreferences(withIdempotencyKey(input)),
    onSuccess: (s) => {
      qc.setQueryData(assistantKeys.sidekick, s);
      void qc.invalidateQueries({ queryKey: assistantKeys.hints });
      void qc.invalidateQueries({ queryKey: notificationKeys.all });
    },
  });
}

/** The caller's own hint counters (`ai.hints`; pass `enabled` from `features.hints`). */
export function useAiHints(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: assistantKeys.hints,
    queryFn: () => api.aiHints(),
    enabled,
    staleTime: 5 * 60_000,
  });
}

type HintPress = "shown" | "used" | "dismissed";

/**
 * Tell the server a hint was shown / used / dismissed. `shown` answers whether it may show at all
 * (the server applies the frequency rules); render the hint only when `show` is true.
 */
export function useAiHintPress() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      press,
      kind,
    }: {
      press: HintPress;
      kind: AiHintKind;
    }): Promise<AiHints & { show?: boolean }> => {
      const input = withIdempotencyKey({ kind });
      if (press === "shown") return api.aiHintShown(input);
      if (press === "used") return api.aiHintUsed(input);
      return api.aiHintDismissed(input);
    },
    onSuccess: (h) =>
      qc.setQueryData<AiHints>(assistantKeys.hints, {
        suggest: h.suggest,
        state: h.state,
        day: h.day,
      }),
  });
}

/** Settings → Me → Reset: every hint counter back to zero. */
export function useResetAiHints() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.resetAiHints(withIdempotencyKey({})),
    onSuccess: (h) => qc.setQueryData(assistantKeys.hints, h),
  });
}

/**
 * What Academorix AI may do for me (`ai.permissions`): groups, counts and locked rows, all the
 * server's answer. Pass `enabled` from `useAssistantAvailability().data?.features?.permissions`.
 */
export function useAiPermissions(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: assistantKeys.permissions,
    queryFn: () => api.aiPermissions(),
    enabled,
    staleTime: 60_000,
  });
}

/** Set the caller's preset (+ Custom switches). The tool list follows on the next question. */
export function useSetAiPermissions() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Omit<SetAiPermissionsInput, "idempotencyKey">) =>
      api.setAiPermissions(withIdempotencyKey(input)),
    onSuccess: (v) => {
      qc.setQueryData(assistantKeys.permissions, v);
      // Web search and Studio entry points follow the person's permissions.
      void qc.invalidateQueries({ queryKey: assistantKeys.availability });
    },
  });
}

/** The academy's AI ceiling (owners / admins: pass `enabled` from the Academy tab). */
export function useAcademyAiFeatures(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: assistantKeys.academyFeatures,
    queryFn: () => api.academyAiFeatures(),
    enabled,
    staleTime: 60_000,
  });
}

/** Switch areas of Academorix AI on or off for the whole academy. */
export function useSetAcademyAiFeatures() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Omit<SetAcademyAiFeaturesInput, "idempotencyKey">) =>
      api.setAcademyAiFeatures(withIdempotencyKey(input)),
    onSuccess: (r) => {
      qc.setQueryData(assistantKeys.academyFeatures, r);
      void qc.invalidateQueries({ queryKey: assistantKeys.permissions });
      void qc.invalidateQueries({ queryKey: assistantKeys.availability });
    },
  });
}

/** The consent screen for one outside assistant (`ai.connectors.consent`). */
export function useConnectorConsent(client: string, name?: string, enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: assistantKeys.connectorConsent(client),
    queryFn: () => api.connectorConsent({ client, ...(name ? { name } : {}) }),
    enabled: enabled && !!client,
  });
}

/** Allow: returns the grant and its token (shown once). */
export function useCreateConnectorGrant() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Omit<CreateConnectorGrantInput, "idempotencyKey">) =>
      api.createConnectorGrant(withIdempotencyKey(input)),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: assistantKeys.connectorGrants });
      void qc.invalidateQueries({ queryKey: assistantKeys.connectorConsents });
    },
  });
}

/** Connected apps: the caller's live grants. */
export function useConnectorGrants(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: assistantKeys.connectorGrants,
    queryFn: () => api.connectorGrants(),
    enabled,
  });
}

/** Revoke one of the caller's grants. */
export function useRevokeConnectorGrant() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.revokeConnectorGrant({ id }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: assistantKeys.connectorGrants }),
  });
}

/**
 * Writes an outside assistant asked for, still waiting on the caller (ACA-2723,
 * `ai.approvals.outside`; not_found while off, permission_denied off a first-party session). Read
 * again every 15 s while shown: a card lives ten minutes at most. Never kept once unused.
 */
export function useOutsideApprovals(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: assistantKeys.outsideApprovals,
    queryFn: () => api.outsideApprovals(),
    enabled,
    staleTime: 0,
    gcTime: 0,
    refetchInterval: 15_000,
  });
}

/** One of the caller's own approvals in any state (the page the push opens); not_found otherwise. */
export function useOutsideApproval(id: string | null, enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: assistantKeys.outsideApproval(id ?? ""),
    queryFn: () => api.outsideApproval({ id: id ?? "" }),
    enabled: enabled && !!id,
    staleTime: 0,
    gcTime: 0,
  });
}

/**
 * Approve exactly the card shown (its `previewHash`). No idempotency key on purpose: a second
 * press answers the fixed words. A refusal (`failed_precondition`, or `step_up_required`) is the
 * server's; the list and the card are read again whatever the answer.
 */
export function useApproveOutsideApproval() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: OutsideApprovalPressInput) => api.approveOutsideApproval(input),
    onSettled: (_out, _err, input) => {
      void qc.invalidateQueries({ queryKey: assistantKeys.outsideApprovals, exact: true });
      void qc.invalidateQueries({ queryKey: assistantKeys.outsideApproval(input.id) });
    },
  });
}

/** Decline: the assistant's confirmation is dropped, so nothing it holds can run. */
export function useDeclineOutsideApproval() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: OutsideApprovalDeclineInput) => api.declineOutsideApproval(input),
    onSettled: (_out, _err, input) => {
      void qc.invalidateQueries({ queryKey: assistantKeys.outsideApprovals, exact: true });
      void qc.invalidateQueries({ queryKey: assistantKeys.outsideApproval(input.id) });
    },
  });
}

/**
 * Where this academy's AI data goes (ACA-2747, `ai.policies`; not_found while off): owners /
 * admins only (permission_denied otherwise). Pass `enabled` from the server's answer.
 */
export function useAiDataFlow(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: assistantKeys.aiDataFlow,
    queryFn: () => api.aiDataFlow(),
    enabled,
  });
}

/** Record the provider a chat channel passes through (settings.tenant.edit; audited). */
export function useRecordAiChannelProvider() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Omit<RecordAiChannelProviderInput, "idempotencyKey">) =>
      api.recordAiChannelProvider(withIdempotencyKey(input)),
    onSuccess: (flow) => qc.setQueryData(assistantKeys.aiDataFlow, flow),
  });
}

/** Remove a chat channel's provider record (the channel stops). */
export function useRemoveAiChannelProvider() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (channel: AiAssistantChannel) => api.removeAiChannelProvider({ channel }),
    onSuccess: (flow) => qc.setQueryData(assistantKeys.aiDataFlow, flow),
  });
}

/**
 * The academy's AI policy (ACA-2744, `ai.policies`): owners / admins only (permission_denied
 * otherwise; `available` false while off). Show what the server answers (`effective`, `locks`);
 * never decide from it here: the server reads the policy on every call (rule 5).
 */
export function useAiPolicy(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: assistantKeys.aiPolicy,
    queryFn: () => api.aiPolicy(),
    enabled,
  });
}

/**
 * Change parts of the academy's AI policy; the idempotency key is added. `step_up_required` asks
 * for a fresh second factor, `aborted` means someone saved since (reload). A saved policy changes
 * what the Assistant offers, so every Assistant read is refreshed.
 */
export function useSetAiPolicy() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Omit<SetAiPolicyInput, "idempotencyKey">) =>
      api.setAiPolicy(withIdempotencyKey(input)),
    onSuccess: (view) => {
      qc.setQueryData(assistantKeys.aiPolicy, view);
      void qc.invalidateQueries({ queryKey: ["assistant"] });
    },
  });
}

/**
 * The connect buttons for outside assistants (ACA-2748) for the caller in this academy: draw the
 * hosts the server answered, in its order, and nothing when `available` is false. Never decide
 * here which ones show (the academy's flags and AI policy, read on the server; rule 5). A saved
 * policy or a revoked grant refreshes every Assistant read, this one too.
 */
export function useAiConnectOptions(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: assistantKeys.aiConnectOptions,
    queryFn: () => api.aiConnectOptions(),
    enabled,
  });
}

/** An organization's AI ceiling (ACA-2744): its members only (not_found otherwise). */
export function useAiPolicyCeiling(accountId: string, enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: assistantKeys.aiPolicyCeiling(accountId),
    queryFn: () => api.aiPolicyCeiling({ accountId }),
    enabled: enabled && accountId.length > 0,
  });
}

/**
 * Set an organization's AI ceiling (owners, admins reaching every academy; a fresh second factor).
 * It bounds every academy at once, so every Assistant read is refreshed.
 */
export function useSetAiPolicyCeiling() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Omit<SetAiPolicyCeilingInput, "idempotencyKey">) =>
      api.setAiPolicyCeiling(withIdempotencyKey(input)),
    onSuccess: (view, input) => {
      qc.setQueryData(assistantKeys.aiPolicyCeiling(input.accountId), view);
      void qc.invalidateQueries({ queryKey: ["assistant"] });
    },
  });
}

/**
 * The caller's own Assistant switches in this academy (ACA-2755): each channel and the morning
 * brief, whether the academy allows it, the current answer and the link. Never cached across
 * members: the key is per session's academy, set by the server.
 */
export function useAiChannelConsents(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: assistantKeys.aiChannelConsents,
    queryFn: () => api.aiChannelConsents(),
    enabled,
  });
}

/** Switch one on (only where `available`) or off (always); the idempotency key is added. */
export function useSetAiChannelConsent() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Omit<SetAiChannelConsentInput, "idempotencyKey">) =>
      api.setAiChannelConsent(withIdempotencyKey(input)),
    onSuccess: (v) => qc.setQueryData(assistantKeys.aiChannelConsents, v),
  });
}

/** Unlink a chat channel (its links revoked, its consent withdrawn; never refused). */
export function useUnlinkAiChannel() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (channel: AiAssistantChannel) => api.unlinkAiChannel({ channel }),
    onSuccess: (v) => qc.setQueryData(assistantKeys.aiChannelConsents, v),
  });
}

/**
 * The academy's switch for staff outside assistants (`ai.connectors.staff`; ACA-2716). not_found
 * while the flag is off, permission_denied for anyone who doesn't manage the academy's AI: both
 * mean "don't show it" (no retry).
 */
export function useConnectorStaffSwitch(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: assistantKeys.connectorStaffSwitch,
    queryFn: () => api.connectorStaffSwitch(),
    enabled,
    retry: false,
  });
}

/** Turn staff outside assistants on or off (the academy's owner only; the server decides). */
export function useSetConnectorStaffSwitch() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (on: boolean) => api.setConnectorStaffSwitch(withIdempotencyKey({ on })),
    onSuccess: (data) => {
      qc.setQueryData(assistantKeys.connectorStaffSwitch, data);
      void qc.invalidateQueries({ queryKey: assistantKeys.connectorGrants });
      void qc.invalidateQueries({ queryKey: assistantKeys.connectorConsents });
    },
  });
}

/**
 * Linking a chat (ACA-2718): what the sign-in link in the chat would link, for the session's
 * academy (switching academies resets and refetches it, useSwitchTenant). `token` is the URL fragment's; never retried on
 * not_found (an unknown, used or expired link), never cached past the page.
 */
export function useChannelLinkRequest(token: string | null) {
  const api = useApi();
  return useQuery({
    queryKey: assistantKeys.channelLinkRequest,
    queryFn: () => api.channelLinkRequest({ token: token ?? "" }),
    enabled: !!token,
    retry: false,
    gcTime: 0,
    meta: { persist: false },
  });
}

/** Confirm a chat link: the code to type back in the chat (shown once). */
export function useConfirmChannelLink() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (token: string) => api.confirmChannelLinkRequest({ token }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: assistantKeys.channelLinks });
      void qc.invalidateQueries({ queryKey: assistantKeys.aiChannelConsents });
    },
  });
}

/** Connected apps: the caller's live chat links in this academy (WhatsApp, Telegram, email, Apple). */
export function useChannelLinks(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: assistantKeys.channelLinks,
    queryFn: () => api.channelLinks(),
    enabled,
  });
}

/** Revoke one of the caller's chat links (the chat gets the sign-in reply again). */
export function useRevokeChannelLink() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.revokeChannelLink({ id }),
    onSuccess: (v) => {
      qc.setQueryData(assistantKeys.channelLinks, v);
      void qc.invalidateQueries({ queryKey: assistantKeys.aiChannelConsents });
    },
  });
}

/**
 * ACA-2748: a WhatsApp or Telegram connect button pressed. Answers the deeplink to open once (the
 * assistant's chat with a start code in it); never store or show it. Draw the button only when
 * `useAiConnectOptions().data.chats` has the channel (the server decides; rule 5).
 */
export function useStartChannelLink() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { channel: AiChatStartChannel; locale?: string }) =>
      api.startChannelLink(input),
    onSuccess: (v) => {
      void qc.invalidateQueries({ queryKey: assistantKeys.channelLinkStart(v.channel) });
    },
  });
}

/**
 * Where the caller's start stands: polled every 3 s while it waits for the chat, then still until
 * the person confirms. Never cached past the screen.
 */
export function useChannelLinkStart(channel: AiChatStartChannel, enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: assistantKeys.channelLinkStart(channel),
    queryFn: () => api.channelLinkStart({ channel }),
    enabled,
    retry: false,
    gcTime: 0,
    meta: { persist: false },
    refetchInterval: (q) => (q.state.data?.state === "waiting" ? 3_000 : false),
  });
}

/** Confirm the chat that claimed the start: it is linked (Connected apps updates). */
export function useConfirmChannelLinkStart() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (channel: AiChatStartChannel) => api.confirmChannelLinkStart({ channel }),
    onSuccess: (v, channel) => {
      qc.setQueryData(assistantKeys.channelLinks, v);
      void qc.invalidateQueries({ queryKey: assistantKeys.channelLinkStart(channel) });
      void qc.invalidateQueries({ queryKey: assistantKeys.aiConnectOptions });
      void qc.invalidateQueries({ queryKey: assistantKeys.aiChannelConsents });
    },
  });
}

/** Move the caller's link for a channel to the session's academy (it keeps its 90 days). */
export function useMoveChannelLink() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (channel: AiAssistantChannel) => api.moveChannelLink({ channel }),
    onSuccess: (v) => {
      qc.setQueryData(assistantKeys.channelLinks, v);
      void qc.invalidateQueries({ queryKey: assistantKeys.aiChannelConsents });
    },
  });
}

/** What a step-up link from the chat is for (the caller's own; not_found otherwise). */
export function useChannelStepUp(token: string | null) {
  const api = useApi();
  return useQuery({
    queryKey: assistantKeys.channelStepUp,
    queryFn: () => api.channelStepUp({ token: token ?? "" }),
    enabled: !!token,
    retry: false,
    gcTime: 0,
    meta: { persist: false },
  });
}

/** Step up a chat link (needs a fresh second factor on this session). */
export function useConfirmChannelStepUp() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (token: string) => api.confirmChannelStepUp({ token }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: assistantKeys.channelLinks }),
  });
}

/**
 * The academy's saved AI guides for this app (plan §15, `ai.guides`; not_found while off — pass
 * `enabled: features.guides` from the availability answer). Each is already narrowed to the caller.
 */
export function useSavedGuides(app: UiApp, enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: assistantKeys.savedGuides(app),
    queryFn: () => api.savedGuides({ app }),
    enabled,
  });
}

/** Save a reviewed AI guide as a curated walkthrough (owners / admins; the server checks anchors). */
export function useSaveGuide() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Omit<SaveGuideInput, "idempotencyKey">) =>
      api.saveGuide(withIdempotencyKey(input)),
    onSuccess: (_r, input) =>
      void qc.invalidateQueries({ queryKey: assistantKeys.savedGuides(input.app) }),
  });
}

/*
 * Platform tours (ACA-1540): the tours Ops manages. The apps read them and merge them over their
 * code catalogues (`mergePlatformStories` in `@academorix/domain`); a switched-off tour arrives as
 * `enabled: false` with no slides and hides the code's tour. Nothing is shown from them until the
 * server answers, and an error leaves the code's tours in place.
 */

/** The platform tours of this app (stories, What's new, the welcome tour), the switched-off ones as `enabled: false` with no slides. */
export function usePlatformGuides(app: UiApp, enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: assistantKeys.platformGuides(app),
    queryFn: () => api.platformGuides({ app }),
    enabled,
    staleTime: 5 * 60_000,
    // A failed read is not worth a retry storm: the code's tours are the fallback.
    retry: false,
  });
}

/** Ops: every tour (the code seed overlaid with the stored records). */
export function useOperatorPlatformGuides(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: assistantKeys.operatorPlatformGuides,
    queryFn: () => api.operatorPlatformGuides(),
    enabled,
  });
}

const refreshPlatformGuides = (qc: ReturnType<typeof useQueryClient>) => {
  void qc.invalidateQueries({ queryKey: assistantKeys.operatorPlatformGuides });
  void qc.invalidateQueries({ queryKey: assistantKeys.platformGuidesAll });
};

/** Ops: save one tour. A refusal for a stale second factor carries `operator_step_up_required`. */
export function useSavePlatformGuide() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Omit<SavePlatformGuideInput, "idempotencyKey">) =>
      api.savePlatformGuide(withIdempotencyKey(input)),
    onSuccess: () => refreshPlatformGuides(qc),
  });
}

/** Ops: give a tour back to the code. */
export function useResetPlatformGuide() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Omit<ResetPlatformGuideInput, "idempotencyKey">) =>
      api.resetPlatformGuide(withIdempotencyKey(input)),
    onSuccess: () => refreshPlatformGuides(qc),
  });
}

/** Ops: store the code tours that have no record yet. */
export function useSeedPlatformGuides() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { reason: string }) => api.seedPlatformGuides(withIdempotencyKey(input)),
    onSuccess: () => refreshPlatformGuides(qc),
  });
}

/**
 * Ops > AI > Assistant apps (ACA-2746): the blocked outside assistant apps and whether this operator
 * may change the list (`canEdit`, the server's answer). Read fresh each time it is shown.
 */
export function useOperatorAiClientBlocks(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: assistantKeys.operatorAiClientBlocks,
    queryFn: () => api.operatorAiClientBlocks(),
    enabled,
    staleTime: 0,
  });
}

/** Ops: block an app in every academy. A stale second factor answers `operator_step_up_required`. */
export function useBlockAiClient() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Omit<AiClientBlockInput, "idempotencyKey">) =>
      api.blockAiClient(withIdempotencyKey(input)),
    onSuccess: () => void qc.invalidateQueries({ queryKey: assistantKeys.operatorAiClientBlocks }),
  });
}

/** Ops: take an app's block off. */
export function useUnblockAiClient() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Omit<AiClientBlockInput, "idempotencyKey">) =>
      api.unblockAiClient(withIdempotencyKey(input)),
    onSuccess: () => void qc.invalidateQueries({ queryKey: assistantKeys.operatorAiClientBlocks }),
  });
}
