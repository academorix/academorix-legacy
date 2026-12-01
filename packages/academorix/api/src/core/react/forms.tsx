/*
 * Settings → Forms and the published-form renderer (row 12.37). Every write refreshes "forms"
 * (list, drafts and published versions share the root) plus "audit".
 *
 * Generated (row 14.4): the hooks come from `generated/hooks/forms.ts` (`pnpm academorix gen hooks`); this
 * file keeps the names screens import. `usePublishedForm({ key, version? })` reads a published
 * version only — what families and the registration flow draw; pass null until the key is known.
 * Assigning registration's form changes what the registration options carry: it refreshes those.
 */

export {
  useAssignFormMutation as useAssignForm,
  useDiscardFormDraftMutation as useDiscardFormDraft,
  useFormDraft,
  useForms,
  usePublishedForm,
  usePublishFormMutation as usePublishForm,
  useSaveFormDraftMutation as useSaveFormDraft,
} from "../generated/hooks/forms";
