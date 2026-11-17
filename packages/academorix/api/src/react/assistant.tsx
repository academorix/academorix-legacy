/*
 * Assistant hooks (services/insights/assistant over services/platform/ai).
 *
 * Generated (row 14.4, F15j): the settings, the plain reads, the saved-conversation writes (rename,
 * delete, draft feedback) and the workflow opt-in come from `generated/hooks/assistant.ts`
 * (`pnpm gen:hooks`). The wrappers that keep the screens' arguments, the writes that put the
 * answer into the cache, the chat socket and the operator reads and assists are in
 * `custom/assistant.tsx`. This file keeps the names screens import.
 */

export {
  useAcademyAiCredits,
  useAcademyAiFeatures,
  useAiAllowances,
  useAiHints,
  useAiPermissions,
  useAiSettings,
  useAssistantAvailability,
  useAssistantDraftFeedbackMutation as useAssistantDraftFeedback,
  useAssistantRunMutation as useAssistantRun,
  useAssistantWorkflows,
  useCheckAiProviderMutation as useCheckAiProvider,
  useConnectorGrants,
  useDeleteAssistantThreadMutation as useDeleteAssistantThread,
  useMyAiCredits,
  useMyAssistantJobs,
  useRenameAssistantThreadMutation as useRenameAssistantThread,
  useSetAssistantWorkflowMutation as useSetAssistantWorkflow,
  useSidekickSettings,
  useUpdateAiSettingsMutation as useUpdateAiSettings,
} from "../generated/hooks/assistant";
export * from "./custom/assistant";
