import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
} from "@tanstack/react-query";
import { useMemo } from "react";

import type { SetMemberAiCapInput } from "../../ai-credits";
import type { AiHintKind, UiApp } from "@academorix/domain";

import type {
  AiHints,
  CreateConnectorGrantInput,
  SetAcademyAiFeaturesInput,
  SetAiPermissionsInput,
  SetAiPreferencesInput,
  SaveGuideInput,
} from "../../assistant";
import { withIdempotencyKey } from "../../endpoint-registry";
import {
  useAssistantOperatorFeedbackQuery,
  useAssistantThreadQuery,
  useAssistantThreadsQuery,
  useCreateConnectorGrantMutation,
  useSaveGuideMutation,
  useSavedGuidesQuery,
  useSetMemberAiCapMutation,
} from "../../generated/hooks/assistant";
import { endpointKeys } from "../../generated/query-keys";
import { useApi } from "../api-context";
import { useRealtime } from "../collaboration";
import { notificationKeys } from "../notifications";

/*
 * Assistant hooks (services/insights/assistant over services/platform/ai). A capability run is a
 * draft: it writes nothing, so it refreshes only this month's usage (the AI settings read).
 *
 * Generated (row 14.4, F15j): the settings, the plain reads (availability, credits, allowances,
 * Sidekick settings, hints, permissions, the academy's features, connected apps, workflows), the
 * saved-conversation writes (rename, delete, draft feedback) and the workflow opt-in come from
 * `generated/hooks/assistant.ts` (`pnpm gen:hooks`); `../assistant.tsx` re-exports them under the
 * old names. This file keeps what the generator does not make:
 *
 *   - thin wrappers that keep the screens' arguments: the saved conversations and the guides read
 *     (an options object, an id that may be empty, `(app, enabled)`), the operator feedback read
 *     (`(days, enabled)`), and the three writes whose old input had no idempotency key at all
 *     (the generated write accepts an optional one; the wrapper keeps the narrower input type);
 *   - the writes that put the server's answer straight into the cache (preferences, permissions,
 *     the academy's features, the hint presses, the hint reset);
 *   - the reads that take two arguments (the consent screen) or sit behind an internal endpoint
 *     (the operator spend), the writes that have no idempotency key on the server (revoke a
 *     grant, the two operator assists), and the chat socket.
 *
 * Sensitive: the saved conversations and the draft feedback are marked sensitive in the registry,
 * so the two thread reads are never kept once unused (`gcTime: 0`) and never persisted. The
 * assistant's own answers never carry special-category data: the server screens every draft, and
 * these hooks add nothing to it.
 */

/**
 * The same input with the idempotency key left out: the screens never passed one to these hooks.
 * The compiler checks the narrower input still fits what the generated write takes.
 */
function narrowInput<V>() {
  return <O, I>(
    mutation: UseMutationResult<O, Error, I, unknown>,
    ..._check: [V] extends [I] ? [] : [never]
  ): UseMutationResult<O, Error, V, unknown> =>
    mutation as unknown as UseMutationResult<O, Error, V, unknown>;
}

export const assistantKeys = {
  aiSettings: endpointKeys.assistant.aiSettings(),
  availability: endpointKeys.assistant.assistantAvailability(),
  /** Every saved-conversation read (list and detail), for a refresh after a chat turn. */
  threads: ["assistantThreads"] as const,
  /** AI credits (ADR 0038): the caller's month, the academy's view, operator spend / feedback. */
  myCredits: endpointKeys.assistant.myAiCredits(),
  academyCredits: endpointKeys.assistant.academyAiCredits(),
  allowances: endpointKeys.assistant.aiAllowances(),
  operatorSpend: (months: number) => ["assistant", "ai-operator", "spend", months] as const,
  operatorFeedback: (days: number) =>
    endpointKeys.assistant.assistantOperatorFeedbackQuery({ days }),
  /** The Sidekick settings drawer's answer and the caller's own hint counters (plan §4, §5). */
  sidekick: endpointKeys.assistant.sidekickSettings(),
  hints: endpointKeys.assistant.aiHints(),
  /** AI permissions (plan §14): the caller's effective view and the academy's ceiling. */
  permissions: endpointKeys.assistant.aiPermissions(),
  academyFeatures: endpointKeys.assistant.academyAiFeatures(),
  /** Outside assistants: the consent preview and the caller's Connected apps. */
  /** Every consent preview (any client), for a refresh after a grant. */
  connectorConsents: ["assistant", "connectors", "consent"] as const,
  connectorConsent: (client: string) => ["assistant", "connectors", "consent", client] as const,
  connectorGrants: endpointKeys.assistant.connectorGrants(),
  savedGuides: (app: string) => endpointKeys.assistant.savedGuidesQuery({ app }),
};

/** Set one member's monthly AI credit cap (0 = none, null = the academy's); refreshes the AI reads. */
export const useSetMemberAiCap = () =>
  narrowInput<Omit<SetMemberAiCapInput, "idempotencyKey">>()(useSetMemberAiCapMutation());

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
  return useAssistantOperatorFeedbackQuery({ days }, enabled);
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

/** The caller's saved conversations, most recent first (empty while `ai.threads` is off). */
export const useAssistantThreads = (
  opts: { limit?: number; before?: string | null; enabled?: boolean } = {},
) =>
  useAssistantThreadsQuery(
    { limit: opts.limit ?? 20, ...(opts.before ? { before: opts.before } : {}) },
    opts.enabled ?? true,
  );

/** One saved conversation with its messages (a null id fetches nothing). */
export const useAssistantThread = (id: string | null, enabled = true) =>
  useAssistantThreadQuery(id || null, enabled);

// --- preferences, hints and permissions: writes that put the server's answer into the cache (plan ai-full-scope §4, §5) ---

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
export const useCreateConnectorGrant = () =>
  narrowInput<Omit<CreateConnectorGrantInput, "idempotencyKey">>()(
    useCreateConnectorGrantMutation(),
  );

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
 * The academy's saved AI guides for this app (plan §15, `ai.guides`; not_found while off: pass
 * `enabled: features.guides` from the availability answer). Each is already narrowed to the caller.
 */
export const useSavedGuides = (app: UiApp, enabled = true) => useSavedGuidesQuery({ app }, enabled);

/** Save a reviewed AI guide as a curated walkthrough (owners / admins; the server checks anchors). */
export const useSaveGuide = () =>
  narrowInput<Omit<SaveGuideInput, "idempotencyKey">>()(useSaveGuideMutation());
