import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";

import type { AiHintKind, UiApp } from "@academorix/domain";

import type {
  AiHints,
  AssistantDraftFeedbackInput,
  DeleteAssistantThreadInput,
  EditTermDraftInput,
  RenameAssistantThreadInput,
  SetAssistantWorkflowInput,
  SetTermDraftStatusInput,
  ShareTermDraftInput,
} from "../assistant";
import { withIdempotencyKey, type EndpointSpec } from "../endpoint-registry";
import {
  useAiOperatorFeedbackFor,
  useAiOperatorSpendFor,
  useConnectorConsentFor,
  usePlatformGuidesFor,
  useSavedGuidesFor,
  useSetAcademyAiFeaturesMutation,
  useSetAiPermissionsMutation,
  useSetAiPreferencesMutation,
  useResetAiHintsMutation,
} from "../generated/hooks/assistant";
import { endpointKeys } from "../generated/query-keys";
import { useApi } from "./api-context";
import { useRealtime } from "./collaboration";
import { useEndpointMutation, useEndpointQuery } from "./endpoint-hooks";

/*
 * Assistant hooks (services/insights/assistant over services/platform/ai). A capability run is a
 * draft — it writes nothing, so it refreshes only this month's usage (the AI settings read).
 *
 * Generated (ACA-183): the AI settings and the capability run, and every read and write of the
 * availability, the credits, the operator spend, the Sidekick drawer, the hints, the permissions, the
 * academy's ceiling, the outside assistants and the guides come from `generated/hooks/assistant.ts`
 * (`pnpm gen:hooks`; resources "assistant", "aiAvailability", "aiCredits", "aiOperator", "aiSidekick",
 * "aiHintPresses", "aiPermissions", "aiConnectors" and "aiGuides" in services/endpoints.json, the
 * "assistant" domain of hooks.config.json). Each resource has its own key root, so a hint press or a
 * preference save refreshes its own reads and not the whole assistant. A run, and a change to the AI
 * settings, also refresh the credits the run spent (and, for the settings, what follows from them).
 * Chat stays here: it is a socket per question (`Realtime.assistantChat`), null where no realtime
 * connection exists. Saved conversations (`ai.threads`), the scheduled workflows and the term drafts
 * are the caller's own, on the generator's runtime half (keys `["assistantThreads", op, params]`;
 * rename / delete refresh every "assistantThreads" read).
 *
 * Stays here, with its reason:
 *   - `useOperatorTicketAiTriage`, `useOperatorAcademyAiHealth`, `useOperatorAssistant`: a model is
 *     called only on the operator's press, and the server takes no idempotency key (or the call is a
 *     read taken on a press), so they cannot be generated writes.
 *   - `useAiHintPress`: one hook over three endpoints (shown, used, dismissed), which put their answer
 *     into the hints read and refresh nothing.
 *   - `useRevokeConnectorGrant`: the server takes no idempotency key for the revoke.
 */

export {
  useAcademyAiCredits,
  useAcademyAiFeatures,
  useAiAllowances,
  useAiHints,
  useAiPermissions,
  useAiProviderHealth,
  useAiSettings,
  useAssistantAvailability,
  useAssistantRunMutation as useAssistantRun,
  useCheckAiProviderMutation as useCheckAiProvider,
  useConnectorGrants,
  useCreateConnectorGrantMutation as useCreateConnectorGrant,
  useMyAiCredits,
  useMyAssistantJobs,
  useOperatorPlatformGuides,
  useResetPlatformGuideMutation as useResetPlatformGuide,
  useSaveGuideMutation as useSaveGuide,
  useSavePlatformGuideMutation as useSavePlatformGuide,
  useSeedPlatformGuidesMutation as useSeedPlatformGuides,
  useSetMemberAiCapMutation as useSetMemberAiCap,
  useSidekickSettings,
  useUpdateAiSettingsMutation as useUpdateAiSettings,
} from "../generated/hooks/assistant";

export const assistantKeys = {
  aiSettings: endpointKeys.assistant.aiSettings(),
  /** The generated availability read's key (`useAssistantAvailability`): seed or refresh it here. */
  availability: endpointKeys.assistant.assistantAvailability(),
  /** Every saved-conversation read (list and detail), for a refresh after a chat turn. */
  threads: ["assistantThreads"] as const,
  sidekick: endpointKeys.assistant.sidekickSettings(),
  hints: endpointKeys.assistant.aiHints(),
  permissions: endpointKeys.assistant.aiPermissions(),
  academyFeatures: endpointKeys.assistant.academyAiFeatures(),
  connectorGrants: endpointKeys.assistant.connectorGrants(),
};

/** Platform operators: AI credits and provider cost per academy per month. */
export const useAiOperatorSpend = (months = 3, enabled = true) =>
  useAiOperatorSpendFor({ months }, enabled);

/** Platform operators: AI feedback per capability / model / price version over `days`. */
export const useAiOperatorFeedback = (days = 30, enabled = true) =>
  useAiOperatorFeedbackFor({ days }, enabled);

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

/** Set the caller's own tone / length / reply language / dictation / hint suggestions. */
export const useSetAiPreferences = () => {
  const qc = useQueryClient();
  return useSetAiPreferencesMutation({
    onSuccess: (s) => qc.setQueryData(assistantKeys.sidekick, s),
  });
};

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
export const useResetAiHints = () => {
  const qc = useQueryClient();
  return useResetAiHintsMutation({ onSuccess: (h) => qc.setQueryData(assistantKeys.hints, h) });
};

/** Set the caller's preset (+ Custom switches). The tool list follows on the next question. */
export const useSetAiPermissions = () => {
  const qc = useQueryClient();
  return useSetAiPermissionsMutation({
    // Web search and Studio entry points follow the person's permissions (the availability read
    // is refreshed by the write).
    onSuccess: (v) => qc.setQueryData(assistantKeys.permissions, v),
  });
};

/** Switch areas of Academorix AI on or off for the whole academy. */
export const useSetAcademyAiFeatures = () => {
  const qc = useQueryClient();
  return useSetAcademyAiFeaturesMutation({
    onSuccess: (r) => qc.setQueryData(assistantKeys.academyFeatures, r),
  });
};

/** The consent screen for one outside assistant (`ai.connectors.consent`). */
export const useConnectorConsent = (client: string, name?: string, enabled = true) =>
  useConnectorConsentFor({ client, ...(name ? { name } : {}) }, enabled && !!client);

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
 * The academy's saved AI guides for this app (plan §15, `ai.guides`; not_found while off — pass
 * `enabled: features.guides` from the availability answer). Each is already narrowed to the caller.
 */
export const useSavedGuides = (app: UiApp, enabled = true) => useSavedGuidesFor({ app }, enabled);

/*
 * Platform tours (ACA-1540): the tours Ops manages. The apps read them and merge them over their
 * code catalogues (`mergePlatformStories` in `@academorix/domain`); a switched-off tour arrives as
 * `enabled: false` with no slides and hides the code's tour. Nothing is shown from them until the
 * server answers, and an error leaves the code's tours in place.
 */

/** The platform tours of this app (stories, What's new, the welcome tour), the switched-off ones as `enabled: false` with no slides. */
export const usePlatformGuides = (app: UiApp, enabled = true) =>
  usePlatformGuidesFor({ app }, enabled);
