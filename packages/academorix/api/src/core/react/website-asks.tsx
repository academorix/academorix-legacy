/*
 * The website asks and the platform pieces behind the Website editor (sites revamp, 15 Nov
 * 2026), over `WebsiteAsksApi` (src/core/comms/website-asks.ts). The server decides who may ask and who may
 * answer; these hooks never decide either.
 *
 *   Ask more staff (editor)       useAskSiteCoaches, useSiteCoachAsks
 *   The 18+ staff declaration     useStaffDeclaration, useConfirmStaffDeclaration
 *   Website profile (staff app)   useMyWebsiteProfile, useSaveMyWebsiteProfile
 *   Ask a guardian (editor)       useSiteQuoteAsks, useAskSiteQuote
 *   the guardian's answers (app)  useMyQuoteAsks, useMyQuoteAsk, useAnswerQuoteAsk,
 *                                 useWithdrawQuoteAsk
 *   add-ons (EditorDomain)        useAcademyAddOns
 *   hub on its own domain         useOrgHubDomains, useAddOrgHubDomain, useVerifyOrgHubDomain,
 *                                 useRemoveOrgHubDomain, useSetOrgHubDomainMain,
 *                                 useEmailOrgHubDomainSteps
 *
 * Generated (ACA-183): every hook here comes from `generated/hooks/website-asks.ts` (`pnpm gen:hooks`;
 * resource "websiteAsks" in services/endpoints.json, the "website-asks" domain of hooks.config.json).
 * A write adds its idempotency key and refreshes "websiteAsks" and the "marketing" / "tenancy" roots
 * the reads keep. A save or an answer no longer writes its answer into the cache first (the hand-
 * written hooks did, then refreshed the list); the refetch brings it, so one more request, never a
 * stale screen. The `siteAskKeys` object is gone: nothing outside this file read it.
 */

export {
  useAddOrgHubDomainMutation as useAddOrgHubDomain,
  useAcademyAddOns,
  useAnswerQuoteAskMutation as useAnswerQuoteAsk,
  useAskSiteCoachesMutation as useAskSiteCoaches,
  useAskSiteQuoteMutation as useAskSiteQuote,
  useConfirmStaffDeclarationMutation as useConfirmStaffDeclaration,
  useEmailOrgHubDomainStepsMutation as useEmailOrgHubDomainSteps,
  useMyQuoteAsk,
  useMyQuoteAsks,
  useMyWebsiteProfile,
  useOrgHubDomains,
  useRemoveOrgHubDomainMutation as useRemoveOrgHubDomain,
  useSaveMyWebsiteProfileMutation as useSaveMyWebsiteProfile,
  useSetOrgHubDomainMainMutation as useSetOrgHubDomainMain,
  useSiteCoachAsks,
  useSiteQuoteAsks,
  useStaffDeclaration,
  useVerifyOrgHubDomainMutation as useVerifyOrgHubDomain,
  useWithdrawQuoteAskMutation as useWithdrawQuoteAsk,
} from "../generated/hooks/website-asks";
