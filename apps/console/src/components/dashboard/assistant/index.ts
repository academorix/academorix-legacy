/*
 * The Academorix Assistant — one panel for the whole console (⌘J / the ✨ header button),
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
export { AssistantPanel } from "./assistant-panel";
export { ASSISTANT_ABILITIES, suggestedPrompts } from "./prompts";
export { SummariseChip } from "./summarise-chip";
