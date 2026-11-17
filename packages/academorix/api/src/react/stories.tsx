/*
 * Auto stories hooks (plan ai-full-scope §17). The queue is keyed `storyDrafts`; every write
 * refreshes it.
 *
 * Generated (F15): the create, edit, approve and discard writes come from `generated/hooks/stories.ts`
 * (`pnpm gen:hooks`); the queue read (`useStoryDrafts`, which maps its filter defaults) moved
 * unchanged to `custom/stories.tsx`. This file keeps the names screens import.
 */

export {
  useApproveStoryDraftMutation as useApproveStoryDraft,
  useCreateStoryDraftMutation as useCreateStoryDraft,
  useDiscardStoryDraftMutation as useDiscardStoryDraft,
  useEditStoryDraftMutation as useEditStoryDraft,
} from "../generated/hooks/stories";
export * from "./custom/stories";
