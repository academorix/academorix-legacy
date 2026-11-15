import { useOversightRead, useOversightWrite } from "./hooks";

/** Whether the Assistant is on for this authority and official, and what it suggests. */
export const useAssistant = (enabled = true) =>
  useOversightRead("assistant", "getAssistant", undefined, { enabled });

/** Asks a suggested question (`questionId`) or a free one (`text`). Nothing on screen changes. */
export const useAskAssistant = () => useOversightWrite("askAssistant", []);

/** The official sends a draft the Assistant wrote. Nothing else changes, so nothing is re-read. */
export const useSendAssistantDraft = () => useOversightWrite("sendAssistantDraft", []);
