/*
 * The Academorix Assistant — one panel for the whole console (⌘J / the top bar's AssistantPill), docked in
 * the new shell's panel slot (`AssistantRegistrar`) or a drawer in the old shell,
 * context from `useAssistantContext`, "✨ Summarise" chips on records. No AI pages.
 */
export {
  AssistantProvider,
  useAssistant,
  useAssistantContext,
  useCurrentAssistantContext,
  useOptionalAssistant,
  type OpenAssistantOptions,
} from "./assistant-context";
export { AssistantPill, useAssistantPageName } from "./assistant-pill";
export { AssistantRegistrar } from "./assistant-registrar";
export {
  HandToAssistant,
  useHandToAssistant,
  type HandToAssistantRequest,
} from "./hand-to-assistant";
export type { AssistantHandoff } from "./handoff-model";
export { quickActions, suggestedPrompts } from "./prompts";
export { SummariseChip } from "./summarise-chip";
