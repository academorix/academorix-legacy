import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";

import type { SetMemberAiCapInput } from "../ai-credits";
import type { AiHintKind, UiApp } from "@academorix/domain";

import type {
  AiHints,
  CreateConnectorGrantInput,
  SetAcademyAiFeaturesInput,
  SetAiPermissionsInput,
  AssistantDraftFeedbackInput,
  AssistantRunInput,
  SetAiPreferencesInput,
  DeleteAssistantThreadInput,
  RenameAssistantThreadInput,
  SaveGuideInput,
  SetAssistantWorkflowInput,
  UpdateAiSettingsInput,
} from "../assistant";
import type { EndpointSpec } from "../endpoint-registry";
import { newIdempotencyKey } from "../idempotency";
import { useApi } from "./api-context";
import { useRealtime } from "./collaboration";
import { useEndpointMutation, useEndpointQuery } from "./endpoint-hooks";

/*
 * Assistant hooks (services/insights/assistant over services/platform/ai). A capability run is a draft — it
 * writes nothing, so nothing is invalidated but this month's usage. Chat is a socket per
 * question (`Realtime.assistantChat`), null where no realtime connection exists. Saved
 * conversations (`ai.threads`) are the caller's own, on the generator's runtime half (keys
 * `["assistantThreads", op, params]`; rename / delete refresh every "assistantThreads" read).
 */

export const assistantKeys = {
  aiSettings: ["assistant", "ai-settings"] as const,
  availability: ["assistant", "availability"] as const,
  /** Every saved-conversation read (list and detail), for a refresh after a chat turn. */
  threads: ["assistantThreads"] as const,
  /** AI credits (ADR 0038): the caller's month, the academy's view, operator spend / feedback. */
  myCredits: ["assistant", "ai-credits", "me"] as const,
  academyCredits: ["assistant", "ai-credits", "academy"] as const,
  operatorSpend: (months: number) => ["assistant", "ai-operator", "spend", months] as const,
  operatorFeedback: (days: number) => ["assistant", "ai-operator", "feedback", days] as const,
  /** The Sidekick settings drawer's answer and the caller's own hint counters (plan §4, §5). */
  sidekick: ["assistant", "sidekick"] as const,
  hints: ["assistant", "hints"] as const,
  /** AI permissions (plan §14): the caller's effective view and the academy's ceiling. */
  permissions: ["assistant", "permissions"] as const,
  academyFeatures: ["assistant", "academy-features"] as const,
  /** Outside assistants: the consent preview and the caller's Connected apps. */
  connectorConsent: (client: string) => ["assistant", "connectors", "consent", client] as const,
  connectorGrants: ["assistant", "connectors", "grants"] as const,
  savedGuides: (app: string) => ["assistant", "guides", app] as const,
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

/** Whether AI is on for this academy (and, for staff, provider, secrets and usage). */
export function useAiSettings(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: assistantKeys.aiSettings,
    queryFn: () => api.aiSettings(),
    enabled,
    staleTime: 60_000,
  });
}

export function useUpdateAiSettings() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Omit<UpdateAiSettingsInput, "idempotencyKey">) =>
      api.updateAiSettings({ ...input, idempotencyKey: newIdempotencyKey() }),
    onSuccess: (s) => qc.setQueryData(assistantKeys.aiSettings, s),
  });
}

/** Run one AI capability; the result is an AI-labelled draft the person edits before use. */
export function useAssistantRun() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Omit<AssistantRunInput, "idempotencyKey">) =>
      api.assistantRun({ ...input, idempotencyKey: newIdempotencyKey() }),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: assistantKeys.aiSettings });
      void qc.invalidateQueries({ queryKey: assistantKeys.myCredits });
    },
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

/** Set one member's monthly AI credit cap (0 = none, null = the academy's); refreshes both views. */
export function useSetMemberAiCap() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Omit<SetMemberAiCapInput, "idempotencyKey">) =>
      api.setMemberAiCap({ ...input, idempotencyKey: newIdempotencyKey() }),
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
      api.setAiPreferences({ ...input, idempotencyKey: newIdempotencyKey() }),
    onSuccess: (s) => {
      qc.setQueryData(assistantKeys.sidekick, s);
      void qc.invalidateQueries({ queryKey: assistantKeys.hints });
      void qc.invalidateQueries({ queryKey: ["notifications"] });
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
      const input = { kind, idempotencyKey: newIdempotencyKey() };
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
    mutationFn: () => api.resetAiHints({ idempotencyKey: newIdempotencyKey() }),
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
      api.setAiPermissions({ ...input, idempotencyKey: newIdempotencyKey() }),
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
      api.setAcademyAiFeatures({ ...input, idempotencyKey: newIdempotencyKey() }),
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
      api.createConnectorGrant({ ...input, idempotencyKey: newIdempotencyKey() }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: assistantKeys.connectorGrants });
      void qc.invalidateQueries({ queryKey: ["assistant", "connectors", "consent"] });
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
      api.saveGuide({ ...input, idempotencyKey: newIdempotencyKey() }),
    onSuccess: (_r, input) =>
      void qc.invalidateQueries({ queryKey: assistantKeys.savedGuides(input.app) }),
  });
}
