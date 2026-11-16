import { useOversightRead, useOversightWrite } from "./hooks";

/** Whether the Assistant is on for this authority and official, and what it suggests. */
export const useAssistant = (enabled = true) =>
  useOversightRead("assistant", "getAssistant", undefined, { enabled });

/** Asks a suggested question (`questionId`) or a free one (`text`). Nothing on screen changes. */
export const useAskAssistant = () => useOversightWrite("askAssistant", []);

/** The official sends a draft the Assistant wrote. Nothing else changes, so nothing is re-read. */
export const useSendAssistantDraft = () => useOversightWrite("sendAssistantDraft", []);

/**
 * Starts a question and answers `{ runId }`; read the run with `useAssistantRun` and stop it with
 * `useStopAssistantRun`. Replaces `useAskAssistant`, which waits for the whole answer.
 */
export const useStartAssistantRun = () => useOversightWrite("startAssistantRun", []);
/** A run, polled by the server's hint while it is `running` (about every second). */
export const useAssistantRun = (runId: string | null, running = true) =>
  useOversightRead(
    "assistant",
    "getAssistantRun",
    { runId: runId ?? "" },
    {
      enabled: runId !== null,
      refetchInterval: running ? 1000 : undefined,
      staleTime: 0,
    },
  );
export const useStopAssistantRun = () => useOversightWrite("stopAssistantRun", ["assistant"]);
