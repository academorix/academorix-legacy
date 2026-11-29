/*
 * Website content hooks (Ops > Website > Pages, Page detail, Structure, Redirects, Activity): the content
 * bridge (`services/platform/website`, `content-*`) — the words stay in the content engine (Sanity), Ops is
 * the door. Reads: every operator. Writes: the roster capability `website`; publish, restore, schedule, a
 * structure publish and every redirect change need a fresh second factor and refuse with
 * `operator_step_up_required` (ask for the factor, then send the same request again). A restore needs a
 * reason (10-500). Without the capability an operator gets `not_found`: `canEdit` on every read says so.
 * The contract and the redirects document the landing edge reads: `../website-content`.
 *
 * Generated (row 14.4): the hooks come from `generated/hooks/website-content.ts` (`pnpm academorix gen hooks`); this
 * file keeps the names screens import.
 */

export {
  useCreateWebsiteRedirectMutation as useCreateWebsiteRedirect,
  useDeleteWebsiteRedirectMutation as useDeleteWebsiteRedirect,
  useDiscardWebsiteStructureMutation as useDiscardWebsiteStructure,
  useImportWebsiteRedirectsMutation as useImportWebsiteRedirects,
  usePreviewWebsiteRedirectImportMutation as usePreviewWebsiteRedirectImport,
  usePublishWebsitePageMutation as usePublishWebsitePage,
  usePublishWebsiteStructureMutation as usePublishWebsiteStructure,
  useRestoreWebsitePageVersionMutation as useRestoreWebsitePageVersion,
  useSaveWebsiteStructureMutation as useSaveWebsiteStructure,
  useScheduleWebsitePageMutation as useScheduleWebsitePage,
  useUnscheduleWebsitePageMutation as useUnscheduleWebsitePage,
  useUpdateWebsiteRedirectMutation as useUpdateWebsiteRedirect,
  useWebsiteActivity,
  useWebsiteContentOverview,
  useWebsiteFallbacks,
  useWebsitePage,
  useWebsitePagePublishPreview,
  useWebsitePages,
  useWebsiteRedirectCheck,
  useWebsiteRedirects,
  useWebsiteStructure,
  useWebsiteStructureCheck,
} from "../generated/hooks/website-content";
export { usePublicWebsiteRedirects } from "../generated/hooks/website";
