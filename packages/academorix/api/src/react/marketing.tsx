import type { Id } from "@academorix/domain";
import { useMutation, useQuery } from "@tanstack/react-query";

import type {
  AudiencePreviewInput,
  CampaignQuery,
  ConsentLedgerQuery,
  MarketingReportQuery,
  ReferralQuery,
} from "../marketing";
import { useApi } from "./api-context";
import { useFollowJobs } from "./notifications";

import { useMyInAppMessageFor } from "../generated/hooks/marketing";
import { endpointKeys } from "../generated/query-keys";

/*
 * Marketing hooks (spec 048). Every key sits under "marketing"; any marketing write refreshes
 * all of them (campaign lists, results, overview and consent views move together). Consent
 * views are never cached between mounts (`gcTime: 0` — they hold a person's choices).
 *
 * Generated (ACA-183): 20 reads and the 26 writes come from `generated/hooks/marketing.ts`
 * (`pnpm gen:hooks`; resource "marketing" in services/endpoints.json, the "marketing" domain of
 * hooks.config.json). Each read is keyed ["marketing", <name>, params]; the consent reads
 * (ledger, one person's, the member's own, the in-app message) are `sensitive`, so they keep
 * `gcTime: 0` and are never persisted. A write refreshes the whole "marketing" root. This file
 * keeps the names and arguments screens import.
 *
 * Stays here, with its reason:
 *   - `useCampaignResults`, `useInAppResults`: the poll (every 30 s) is switched by a `live`
 *     option of the caller, which a generated read cannot take.
 *   - `useMarketingAudiencePreview`: a POST read (the audience filters are the body), which the
 *     registry counts as a write; it keeps the previous count while the filters change.
 *   - `useShortLinkScans`: the client method takes an id and a day count as two arguments.
 *   - `useMarketingReportCsv`: a background export job, which also follows the job in the
 *     notification centre.
 */

export const marketingKeys = {
  all: ["marketing"] as const,
  overview: endpointKeys.marketing.marketingOverview(),
  campaigns: (q?: CampaignQuery) => endpointKeys.marketing.campaigns(q ?? {}),
  campaign: (id: string) => endpointKeys.marketing.campaign(id),
  results: (id: string) => ["marketing", "results", id] as const,
  audiences: endpointKeys.marketing.audiences(),
  audienceOptions: endpointKeys.marketing.marketingAudienceOptions(),
  preview: (input: AudiencePreviewInput) => ["marketing", "preview", input] as const,
  templates: endpointKeys.marketing.marketingTemplates(),
  automations: endpointKeys.marketing.marketingAutomations(),
  report: (q?: MarketingReportQuery) => endpointKeys.marketing.marketingReport(q ?? {}),
  settings: endpointKeys.marketing.marketingSettings(),
  consentLedger: (q?: ConsentLedgerQuery) => endpointKeys.marketing.consentLedger(q ?? {}),
  personConsent: (userId: string) => endpointKeys.marketing.personMarketingConsent(userId),
  myConsent: endpointKeys.marketing.myMarketingConsent(),
  sms: endpointKeys.marketing.smsProvider(),
  site: endpointKeys.marketing.siteEditor(),
  referrals: (q?: ReferralQuery) => endpointKeys.marketing.referrals(q ?? {}),
  myReferral: endpointKeys.marketing.myReferral(),
  shortLinks: endpointKeys.marketing.shortLinks(),
  imports: endpointKeys.marketing.contactImports(),
  inApp: endpointKeys.marketing.inAppCampaigns(),
  inAppResults: (id: string) => ["marketing", "in-app-results", id] as const,
  myInApp: (format?: string) => endpointKeys.marketing.myInAppMessageFor(format),
  shortLinkScans: (id: string, days?: number) =>
    ["marketing", "short-link-scans", id, days ?? null] as const,
};

export {
  useAudiences,
  useCampaign,
  useCampaigns,
  useConsentLedger,
  useContactImports,
  useInAppCampaigns,
  useMarketingAudienceOptions,
  useMarketingAutomations,
  useMarketingOverview,
  useMarketingReport,
  useMarketingSettings,
  useMarketingTemplates,
  useMyMarketingConsent,
  useMyReferral,
  usePersonMarketingConsent,
  useReferrals,
  useShortLinks,
  useSiteEditor,
  useSmsProvider,
  useCreateCampaignMutation as useCreateCampaign,
  useUpdateCampaignMutation as useUpdateCampaign,
  useScheduleCampaignMutation as useScheduleCampaign,
  useApproveCampaignMutation as useApproveCampaign,
  useCancelCampaignMutation as useCancelCampaign,
  useTestSendCampaignMutation as useTestSendCampaign,
  useCreateAudienceMutation as useCreateAudience,
  useUpdateAudienceMutation as useUpdateAudience,
  useCreateMarketingTemplateMutation as useCreateMarketingTemplate,
  useUpdateMarketingTemplateMutation as useUpdateMarketingTemplate,
  useCreateAutomationMutation as useCreateAutomation,
  useUpdateAutomationMutation as useUpdateAutomation,
  useSetAutomationStatusMutation as useSetAutomationStatus,
  useSaveSiteMutation as useSaveSite,
  usePublishSiteMutation as usePublishSite,
  useUpdateMarketingSettingsMutation as useUpdateMarketingSettings,
  useRecordMarketingConsentMutation as useRecordMarketingConsent,
  useSetMyMarketingConsentMutation as useSetMyMarketingConsent,
  useUpdateSmsProviderMutation as useUpdateSmsProvider,
  useSetSmsCredentialsMutation as useSetSmsCredentials,
  useVerifySmsProviderMutation as useVerifySmsProvider,
  useApplyReferralRewardMutation as useApplyReferralReward,
  useRecordInAppEventMutation as useRecordInAppEvent,
  useImportContactsMutation as useImportContacts,
  useCreateShortLinkMutation as useCreateShortLink,
  useRevokeShortLinkMutation as useRevokeShortLink,
} from "../generated/hooks/marketing";

/** The member's app shows its in-app message: a banner or a popup, never kept once unmounted. */
export const useMyInAppMessage = (format?: "banner" | "popup", opts: { enabled?: boolean } = {}) =>
  useMyInAppMessageFor(format, opts);

/** Results refresh every 30 s while the campaign is sending (delivery webhooks keep arriving). */
export const useCampaignResults = (
  campaignId: Id<"campaign"> | null | undefined,
  opts: { live?: boolean } = {},
) => {
  const api = useApi();
  return useQuery({
    queryKey: marketingKeys.results(campaignId ?? ""),
    queryFn: () => api.campaignResults(campaignId!),
    enabled: !!campaignId,
    refetchInterval: opts.live ? 30_000 : false,
  });
};

/** Live recipient counts for the audience step (2.2). */
export const useMarketingAudiencePreview = (
  input: AudiencePreviewInput | null,
  opts: { enabled?: boolean } = {},
) => {
  const api = useApi();
  return useQuery({
    queryKey: marketingKeys.preview(input ?? { filters: {} as never, channels: [] }),
    queryFn: () => api.previewMarketingAudience(input!),
    enabled: !!input && (opts.enabled ?? true),
    placeholderData: (prev) => prev,
  });
};

/** One in-app campaign's counts; refresh every 30 s while it is showing. */
export const useInAppResults = (
  campaignId: Id<"campaign"> | null | undefined,
  opts: { live?: boolean } = {},
) => {
  const api = useApi();
  return useQuery({
    queryKey: marketingKeys.inAppResults(campaignId ?? ""),
    queryFn: () => api.inAppResults(campaignId!),
    enabled: !!campaignId,
    refetchInterval: opts.live ? 30_000 : false,
  });
};

/** Scans per UTC day for one link (PII-free counters). */
export const useShortLinkScans = (linkId: Id<"shortLink"> | null | undefined, days?: number) => {
  const api = useApi();
  return useQuery({
    queryKey: marketingKeys.shortLinkScans(linkId ?? "", days),
    queryFn: () => api.shortLinkScans(linkId!, days),
    enabled: !!linkId,
  });
};

/**
 * CSV export (5.3) — a background job (row 20.14): answers the job at once and refreshes the
 * notification centre, where it runs and then offers the file.
 */
export const useMarketingReportCsv = () => {
  const api = useApi();
  const follow = useFollowJobs();
  return useMutation({
    mutationFn: (q?: MarketingReportQuery) => api.marketingReportCsv(q),
    onSuccess: () => follow(),
  });
};
