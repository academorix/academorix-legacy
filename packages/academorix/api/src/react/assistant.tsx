import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";

import type { AssistantRunInput, UpdateAiSettingsInput } from "../assistant";
import { newIdempotencyKey } from "../idempotency";
import { useApi } from "./api-context";
import { useRealtime } from "./collaboration";

/*
 * Assistant hooks (services/insights/assistant over services/platform/ai). A capability run is a draft — it
 * writes nothing, so nothing is invalidated but this month's usage. Chat is a socket per
 * question (`Realtime.assistantChat`), null where no realtime connection exists.
 */

export const assistantKeys = {
  aiSettings: ["assistant", "ai-settings"] as const,
  availability: ["assistant", "availability"] as const,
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
