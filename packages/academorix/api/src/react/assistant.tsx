import { useMemo } from "react";

import { endpointKeys } from "../generated/query-keys";
import { useRealtime } from "./collaboration";

/*
 * Assistant hooks (services/insights/assistant over services/platform/ai). A capability run is a
 * draft — it writes nothing, so it refreshes only this month's usage (the AI settings read).
 *
 * Generated (row 14.4): `useAiSettings(enabled)` (whether AI is on for this academy and, for
 * staff, provider, secrets and usage; fresh for 60 s), `useUpdateAiSettings` and `useAssistantRun`
 * come from `generated/hooks/assistant.ts` (`pnpm gen:hooks`). Chat stays here: it is a socket
 * per question (`Realtime.assistantChat`), null where no realtime connection exists.
 */

export {
  useAiSettings,
  useAssistantRunMutation as useAssistantRun,
  useUpdateAiSettingsMutation as useUpdateAiSettings,
} from "../generated/hooks/assistant";

export const assistantKeys = { aiSettings: endpointKeys.assistant.aiSettings() };

/** The streaming chat, or null without a realtime connection. */
export function useAssistantChat() {
  const realtime = useRealtime();
  return useMemo(() => realtime?.assistantChat() ?? null, [realtime]);
}
