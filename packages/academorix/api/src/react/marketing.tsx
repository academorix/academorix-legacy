import type { Id } from "@academorix/domain";
import { useMutation, useQuery } from "@tanstack/react-query";

import type { AcademorixClient } from "../client";
import type {
  AudiencePreviewInput,
  CampaignQuery,
  ConsentLedgerQuery,
  MarketingReportQuery,
  ReferralQuery,
} from "../marketing";
import { useApi } from "./api-context";
import { useIdempotentWrite } from "./idempotent-write";
import { useFollowJobs } from "./notifications";

/*
 * Marketing hooks (spec 048). Every key sits under "marketing"; any marketing write refreshes
 * all of them (campaign lists, results, overview and consent views move together). Consent
 * views are never cached between mounts (`gcTime: 0` — they hold a person's choices).
 */

export const marketingKeys = {
  all: ["marketing"] as const,
  overview: ["marketing", "overview"] as const,
  campaigns: (q?: CampaignQuery) => ["marketing", "campaigns", q ?? {}] as const,
  campaign: (id: string) => ["marketing", "campaign", id] as const,
  results: (id: string) => ["marketing", "results", id] as const,
  audiences: ["marketing", "audiences"] as const,
  audienceOptions: ["marketing", "audience-options"] as const,
  preview: (input: AudiencePreviewInput) => ["marketing", "preview", input] as const,
  templates: ["marketing", "templates"] as const,
  automations: ["marketing", "automations"] as const,
  report: (q?: MarketingReportQuery) => ["marketing", "report", q ?? {}] as const,
  settings: ["marketing", "settings"] as const,
  consentLedger: (q?: ConsentLedgerQuery) => ["marketing", "consent-ledger", q ?? {}] as const,
  personConsent: (userId: string) => ["marketing", "consent", userId] as const,
  myConsent: ["marketing", "my-consent"] as const,
  sms: ["marketing", "sms-provider"] as const,
  site: ["marketing", "site"] as const,
  referrals: (q?: ReferralQuery) => ["marketing", "referrals", q ?? {}] as const,
  myReferral: ["marketing", "my-referral"] as const,
  shortLinks: ["marketing", "short-links"] as const,
  imports: ["marketing", "imports"] as const,
  inApp: ["marketing", "in-app"] as const,
  inAppResults: (id: string) => ["marketing", "in-app-results", id] as const,
  myInApp: (format?: string) => ["marketing", "my-in-app", format ?? null] as const,
  shortLinkScans: (id: string, days?: number) =>
    ["marketing", "short-link-scans", id, days ?? null] as const,
  metaAds: ["marketing", "meta-ads"] as const,
  boosts: ["marketing", "boosts"] as const,
  boost: (id: string) => ["marketing", "boost", id] as const,
  boostPictures: ["marketing", "boost-pictures"] as const,
};

function useMarketingWrite<K extends keyof AcademorixClient>(method: K) {
  // marketingKeys.all is the one root ["marketing"]: every marketing read sits under it.
  return useIdempotentWrite(method, { roots: marketingKeys.all });
}

// --- reads ---------------------------------------------------------------------------------------

export const useMarketingOverview = (opts: { enabled?: boolean } = {}) => {
  const api = useApi();
  return useQuery({
    queryKey: marketingKeys.overview,
    queryFn: () => api.marketingOverview(),
    enabled: opts.enabled ?? true,
  });
};

export const useCampaigns = (q?: CampaignQuery) => {
  const api = useApi();
  return useQuery({ queryKey: marketingKeys.campaigns(q), queryFn: () => api.campaigns(q) });
};

export const useCampaign = (campaignId: Id<"campaign"> | null | undefined) => {
  const api = useApi();
  return useQuery({
    queryKey: marketingKeys.campaign(campaignId ?? ""),
    queryFn: () => api.campaign(campaignId!),
    enabled: !!campaignId,
  });
};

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

export const useAudiences = () => {
  const api = useApi();
  return useQuery({ queryKey: marketingKeys.audiences, queryFn: () => api.audiences() });
};

export const useMarketingAudienceOptions = () => {
  const api = useApi();
  return useQuery({
    queryKey: marketingKeys.audienceOptions,
    queryFn: () => api.audienceOptions(),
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

export const useMarketingTemplates = () => {
  const api = useApi();
  return useQuery({ queryKey: marketingKeys.templates, queryFn: () => api.marketingTemplates() });
};

export const useMarketingAutomations = () => {
  const api = useApi();
  return useQuery({ queryKey: marketingKeys.automations, queryFn: () => api.automations() });
};

export const useMarketingReport = (q?: MarketingReportQuery) => {
  const api = useApi();
  return useQuery({ queryKey: marketingKeys.report(q), queryFn: () => api.marketingReport(q) });
};

export const useMarketingSettings = () => {
  const api = useApi();
  return useQuery({ queryKey: marketingKeys.settings, queryFn: () => api.marketingSettings() });
};

/** The consent ledger across people (row R1-96): one page, newest first. */
export const useConsentLedger = (q?: ConsentLedgerQuery) => {
  const api = useApi();
  return useQuery({
    queryKey: marketingKeys.consentLedger(q),
    queryFn: () => api.marketingConsentLedger(q),
    gcTime: 0,
  });
};

export const usePersonMarketingConsent = (userId: Id<"user"> | null | undefined) => {
  const api = useApi();
  return useQuery({
    queryKey: marketingKeys.personConsent(userId ?? ""),
    queryFn: () => api.personMarketingConsent(userId!),
    enabled: !!userId,
    gcTime: 0,
  });
};

export const useMyMarketingConsent = () => {
  const api = useApi();
  return useQuery({
    queryKey: marketingKeys.myConsent,
    queryFn: () => api.myMarketingConsent(),
    gcTime: 0,
  });
};

export const useSmsProvider = (opts: { enabled?: boolean } = {}) => {
  const api = useApi();
  return useQuery({
    queryKey: marketingKeys.sms,
    queryFn: () => api.smsProvider(),
    enabled: opts.enabled ?? true,
  });
};

/** The Referrals dashboard (row 15.25): one page of referrals plus programme totals. */
export const useReferrals = (q?: ReferralQuery) => {
  const api = useApi();
  return useQuery({ queryKey: marketingKeys.referrals(q), queryFn: () => api.referrals(q) });
};

/** The caller's own invite code and counts (mobile invite screen). */
export const useMyReferral = () => {
  const api = useApi();
  return useQuery({ queryKey: marketingKeys.myReferral, queryFn: () => api.myReferral() });
};

/** In-app campaigns per format (row R1-100). */
export const useInAppCampaigns = () => {
  const api = useApi();
  return useQuery({ queryKey: marketingKeys.inApp, queryFn: () => api.inAppCampaigns() });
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

/** The signed-in member's active banner or pop-up (never cached between mounts: consent may change). */
export const useMyInAppMessage = (
  format?: "banner" | "popup",
  opts: { enabled?: boolean } = {},
) => {
  const api = useApi();
  return useQuery({
    queryKey: marketingKeys.myInApp(format),
    queryFn: () => api.myInAppMessage(format),
    enabled: opts.enabled ?? true,
    gcTime: 0,
  });
};

// --- writes --------------------------------------------------------------------------------------

export const useCreateCampaign = () => useMarketingWrite("createCampaign");
export const useUpdateCampaign = () => useMarketingWrite("updateCampaign");
export const useScheduleCampaign = () => useMarketingWrite("scheduleCampaign");
export const useApproveCampaign = () => useMarketingWrite("approveCampaign");
export const useCancelCampaign = () => useMarketingWrite("cancelCampaign");
export const useTestSendCampaign = () => useMarketingWrite("testSendCampaign");
export const useCreateAudience = () => useMarketingWrite("createAudience");
export const useUpdateAudience = () => useMarketingWrite("updateAudience");
export const useCreateMarketingTemplate = () => useMarketingWrite("createMarketingTemplate");
export const useUpdateMarketingTemplate = () => useMarketingWrite("updateMarketingTemplate");
export const useCreateAutomation = () => useMarketingWrite("createAutomation");
export const useUpdateAutomation = () => useMarketingWrite("updateAutomation");
export const useSetAutomationStatus = () => useMarketingWrite("setAutomationStatus");
/** The academy website draft + what is live (Settings → Website). */
export const useSiteEditor = (opts: { enabled?: boolean } = {}) => {
  const api = useApi();
  return useQuery({
    queryKey: marketingKeys.site,
    queryFn: () => api.siteEditor(),
    enabled: opts.enabled ?? true,
  });
};

export const useSaveSite = () => useMarketingWrite("saveSite");
export const usePublishSite = () => useMarketingWrite("publishSite");
export const useUpdateMarketingSettings = () => useMarketingWrite("updateMarketingSettings");
export const useRecordMarketingConsent = () => useMarketingWrite("recordMarketingConsent");
export const useSetMyMarketingConsent = () => useMarketingWrite("setMyMarketingConsent");
export const useUpdateSmsProvider = () => useMarketingWrite("updateSmsProvider");
export const useSetSmsCredentials = () => useMarketingWrite("setSmsCredentials");
export const useVerifySmsProvider = () => useMarketingWrite("verifySmsProvider");
export const useApplyReferralReward = () => useMarketingWrite("applyReferralReward");
/** The member's app marks its own in-app message seen, clicked or dismissed. */
export const useRecordInAppEvent = () => useMarketingWrite("recordInAppEvent");

/** CSV contact imports (row 2.75): counts per import, newest first. */
export const useContactImports = () => {
  const api = useApi();
  return useQuery({ queryKey: marketingKeys.imports, queryFn: () => api.contactImports() });
};

export const useImportContacts = () => useMarketingWrite("importContacts");

/** Short links + QR (row 11.7): the academy's links, newest first. */
export const useShortLinks = () => {
  const api = useApi();
  return useQuery({ queryKey: marketingKeys.shortLinks, queryFn: () => api.shortLinks() });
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

export const useCreateShortLink = () => useMarketingWrite("createShortLink");
export const useRevokeShortLink = () => useMarketingWrite("revokeShortLink");

// --- the Meta ad-account connector + Boost (ACA-1521) ---------------------------------------------
//
// Under the one "marketing" root, so a boost write also refreshes the connection and the reverse (a
// disconnect pauses boosts; a launch can change the connection's state). Off in production: the
// server answers `available: false` and refuses every write while the switches are off.

/**
 * The academy's Meta connection. `waiting`: the member is signing in on Meta's page in another tab,
 * so it is asked again every 3 s until the server says the sign-in came back.
 */
export const useMetaAdsConnection = (opts: { enabled?: boolean; waiting?: boolean } = {}) => {
  const api = useApi();
  return useQuery({
    queryKey: marketingKeys.metaAds,
    queryFn: () => api.metaAdsConnection(),
    enabled: opts.enabled ?? true,
    refetchInterval: opts.waiting ? 3_000 : false,
  });
};

export const useConnectMetaAds = () => useMarketingWrite("connectMetaAds");
export const useChooseMetaAdAccount = () => useMarketingWrite("chooseMetaAdAccount");
export const useDisconnectMetaAds = () => useMarketingWrite("disconnectMetaAds");

/** The academy's boosts, newest first, with Meta's figures as Meta reports them. */
export const useBoosts = (opts: { enabled?: boolean } = {}) => {
  const api = useApi();
  return useQuery({
    queryKey: marketingKeys.boosts,
    queryFn: () => api.boosts(),
    enabled: opts.enabled ?? true,
  });
};

/** One boost with the server's answers (`canManage`, `canApprove`) and its picture's consent check now. */
export const useBoost = (boostId: Id<"boost"> | null | undefined) => {
  const api = useApi();
  return useQuery({
    queryKey: marketingKeys.boost(boostId ?? ""),
    queryFn: () => (boostId ? api.boost(boostId) : Promise.reject(new Error("no boost"))),
    enabled: !!boostId,
  });
};

/**
 * The pictures an advert may use, each with its photo-consent check now. Never cached between
 * mounts (`gcTime: 0`): a family can take back a consent at any time, and the list names athletes.
 */
export const useBoostPictures = (opts: { enabled?: boolean } = {}) => {
  const api = useApi();
  return useQuery({
    queryKey: marketingKeys.boostPictures,
    queryFn: () => api.boostPictures(),
    enabled: opts.enabled ?? true,
    gcTime: 0,
  });
};

export const useCreateBoost = () => useMarketingWrite("createBoost");
export const useUpdateBoost = () => useMarketingWrite("updateBoost");
export const useSubmitBoost = () => useMarketingWrite("submitBoost");
export const useReturnBoost = () => useMarketingWrite("returnBoost");
export const useCancelBoost = () => useMarketingWrite("cancelBoost");
export const useApproveBoost = () => useMarketingWrite("approveBoost");
export const usePauseBoost = () => useMarketingWrite("pauseBoost");
export const useResumeBoost = () => useMarketingWrite("resumeBoost");
export const useEndBoost = () => useMarketingWrite("endBoost");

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
