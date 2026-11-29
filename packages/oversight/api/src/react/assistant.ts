import { useState } from "react";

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
/**
 * How long to wait before reading a running run again: the server's hint (`retryAfterSeconds`), never
 * under a third of a second (a block should show as soon as it is written) and never over five seconds;
 * a second until the first answer. Pure.
 */
export function assistantRunPaceMs(retryAfterSeconds: number | undefined): number {
  if (retryAfterSeconds === undefined) return 1000;
  return Math.min(5000, Math.max(300, Math.round(retryAfterSeconds * 1000)));
}

/**
 * A run, polled while it is `running` at the pace the last answer asked for. `running: false` stops the
 * polling (a finished run is read once and kept).
 */
export const useAssistantRun = (runId: string | null, running = true) => {
  const [pace, setPace] = useState(1000);
  const run = useOversightRead(
    "assistant",
    "getAssistantRun",
    { runId: runId ?? "" },
    {
      enabled: runId !== null,
      refetchInterval: running ? pace : undefined,
      staleTime: 0,
    },
  );
  const hint =
    run.data?.state === "running" ? assistantRunPaceMs(run.data.retryAfterSeconds) : undefined;
  if (hint !== undefined && hint !== pace) setPace(hint);
  return run;
};
export const useStopAssistantRun = () => useOversightWrite("stopAssistantRun", ["assistant"]);
