import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";

import type {
  AssistantDraftFeedbackInput,
  AssistantRunInput,
  DeleteAssistantThreadInput,
  RenameAssistantThreadInput,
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
    onSettled: () => qc.invalidateQueries({ queryKey: assistantKeys.aiSettings }),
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
