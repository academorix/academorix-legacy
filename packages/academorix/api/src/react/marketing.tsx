/*
 * Marketing hooks (spec 048). Every key sits under "marketing"; any marketing write refreshes
 * all of them (campaign lists, results, overview and consent views move together). Consent
 * views are never cached between mounts (`gcTime: 0` - they hold a person's choices).
 *
 * Generated (F15): thirteen reads and all twenty-four writes come from `generated/hooks/marketing.ts`
 * (`pnpm gen:hooks`); the rest moved unchanged to `custom/marketing.tsx`. This file keeps the names
 * screens import. `scheduleCampaign` and `approveCampaign` keep their idempotency keys (every
 * generated write adds one).
 */

export {
  useApplyReferralRewardMutation as useApplyReferralReward,
  useApproveCampaignMutation as useApproveCampaign,
  useAudiences,
  useCampaign,
  useCampaigns,
  useCancelCampaignMutation as useCancelCampaign,
  useCreateAudienceMutation as useCreateAudience,
  useCreateAutomationMutation as useCreateAutomation,
  useCreateCampaignMutation as useCreateCampaign,
  useCreateMarketingTemplateMutation as useCreateMarketingTemplate,
  useCreateShortLinkMutation as useCreateShortLink,
  useMarketingAudienceOptions,
  useMarketingAutomations,
  useMarketingReport,
  useMarketingSettings,
  useMarketingTemplates,
  useMyMarketingConsent,
  useMyReferral,
  usePersonMarketingConsent,
  usePublishSiteMutation as usePublishSite,
  useRecordMarketingConsentMutation as useRecordMarketingConsent,
  useReferrals,
  useRevokeShortLinkMutation as useRevokeShortLink,
  useSaveSiteMutation as useSaveSite,
  useScheduleCampaignMutation as useScheduleCampaign,
  useSetAutomationStatusMutation as useSetAutomationStatus,
  useSetMyMarketingConsentMutation as useSetMyMarketingConsent,
  useSetSmsCredentialsMutation as useSetSmsCredentials,
  useShortLinks,
  useTestSendCampaignMutation as useTestSendCampaign,
  useUpdateAudienceMutation as useUpdateAudience,
  useUpdateAutomationMutation as useUpdateAutomation,
  useUpdateCampaignMutation as useUpdateCampaign,
  useUpdateMarketingSettingsMutation as useUpdateMarketingSettings,
  useUpdateMarketingTemplateMutation as useUpdateMarketingTemplate,
  useUpdateSmsProviderMutation as useUpdateSmsProvider,
  useVerifySmsProviderMutation as useVerifySmsProvider,
} from "../generated/hooks/marketing";
export * from "./custom/marketing";
