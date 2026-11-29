/*
 * Website control hooks (Ops > Website): promotions, status chips, providers, the price catalogue
 * (operator; the roster capability `website` writes) and the public reads the marketing site uses.
 * Not to be confused with `./website` (the academy website builder).
 *
 * Generated (row 14.4): the hooks come from `generated/hooks/website.ts` (`pnpm academorix gen hooks`); this
 * file keeps the names screens import. Writes carry their idempotency key and refresh what they
 * change, the operator trail and the public reads. Approving, pausing, ending, scheduling and
 * setting a status or provider need a fresh second factor and a reason (10-500): a refusal
 * `operator_step_up_required` means "ask for the factor, then send the same request again".
 * The public hooks (`usePublicWebsite...`) need no sign-in and carry no personal data.
 */

export {
  useApproveWebsiteCatalogueVersionMutation as useApproveWebsiteCatalogueVersion,
  useApproveWebsitePromotionMutation as useApproveWebsitePromotion,
  useCancelWebsiteCatalogueScheduleMutation as useCancelWebsiteCatalogueSchedule,
  useCreateWebsiteCatalogueVersionMutation as useCreateWebsiteCatalogueVersion,
  useCreateWebsitePromotionMutation as useCreateWebsitePromotion,
  useEndWebsitePromotionMutation as useEndWebsitePromotion,
  useImportWebsiteCatalogueMutation as useImportWebsiteCatalogue,
  usePauseWebsitePromotionMutation as usePauseWebsitePromotion,
  usePublicWebsiteCatalogue,
  usePublicWebsitePrivacyLead,
  usePublicWebsitePromotions,
  usePublicWebsiteProviders,
  usePublicWebsiteStatuses,
  useRejectWebsiteCatalogueVersionMutation as useRejectWebsiteCatalogueVersion,
  useRejectWebsitePromotionMutation as useRejectWebsitePromotion,
  useResumeWebsitePromotionMutation as useResumeWebsitePromotion,
  useScheduleWebsiteCatalogueVersionMutation as useScheduleWebsiteCatalogueVersion,
  useSetWebsiteProviderMutation as useSetWebsiteProvider,
  useSetWebsiteStatusMutation as useSetWebsiteStatus,
  useSubmitWebsiteCatalogueVersionMutation as useSubmitWebsiteCatalogueVersion,
  useSubmitWebsitePromotionMutation as useSubmitWebsitePromotion,
  useUpdateWebsiteCatalogueVersionMutation as useUpdateWebsiteCatalogueVersion,
  useUpdateWebsitePromotionMutation as useUpdateWebsitePromotion,
  useWebsiteCatalogue,
  useWebsiteCatalogueChecks,
  useWebsiteCatalogueDiff,
  useWebsiteCatalogueHistory,
  useWebsiteCatalogueStripeDryRun,
  useWebsiteCatalogueValidate,
  useWebsiteCatalogueVersion,
  useWebsitePlaceholders,
  useWebsitePromotion,
  useWebsitePromotionHistory,
  useWebsitePromotions,
  useWebsiteProviderHistory,
  useWebsiteProviders,
  useWebsiteStatusHistory,
  useWebsiteStatuses,
} from "../generated/hooks/website";
