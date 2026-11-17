import type { Id } from "@academorix/domain";
import { useMutation, useQuery } from "@tanstack/react-query";

import type {
  AudiencePreviewInput,
  CampaignQuery,
  MarketingReportQuery,
  ReferralQuery,
} from "../../marketing";
import { useApi } from "../api-context";
import { useFollowJobs } from "../notifications";

/*
 * Marketing hooks (spec 048). Every key sits under "marketing"; any marketing write refreshes
 * all of them (campaign lists, results, overview and consent views move together). Consent
 * views are never cached between mounts (`gcTime: 0` - they hold a person's choices).
 *
 * Generated (F15): thirteen reads and all twenty-four writes come from `generated/hooks/marketing.ts`
 * (`pnpm gen:hooks`); the file next to this one (`../marketing.tsx`) re-exports them under the names
 * screens import. What stays here is hand-written and moved unchanged: the reads that take an options
 * object or two positional arguments (`useMarketingOverview`, `useCampaignResults`, `useSmsProvider`,
 * `useSiteEditor`, `useShortLinkScans`), the audience preview (a POST that only reads), the CSV export
 * (a background job that follows the notification centre) and `marketingKeys`, a public helper.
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
  personConsent: (userId: string) => ["marketing", "consent", userId] as const,
  myConsent: ["marketing", "my-consent"] as const,
  sms: ["marketing", "sms-provider"] as const,
  site: ["marketing", "site"] as const,
  referrals: (q?: ReferralQuery) => ["marketing", "referrals", q ?? {}] as const,
  myReferral: ["marketing", "my-referral"] as const,
  shortLinks: ["marketing", "short-links"] as const,
  shortLinkScans: (id: string, days?: number) =>
    ["marketing", "short-link-scans", id, days ?? null] as const,
};

// --- reads ---------------------------------------------------------------------------------------

export const useMarketingOverview = (opts: { enabled?: boolean } = {}) => {
  const api = useApi();
  return useQuery({
    queryKey: marketingKeys.overview,
    queryFn: () => api.marketingOverview(),
    enabled: opts.enabled ?? true,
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

export const useSmsProvider = (opts: { enabled?: boolean } = {}) => {
  const api = useApi();
  return useQuery({
    queryKey: marketingKeys.sms,
    queryFn: () => api.smsProvider(),
    enabled: opts.enabled ?? true,
  });
};

/** The academy website draft + what is live (Settings → Website). */
export const useSiteEditor = (opts: { enabled?: boolean } = {}) => {
  const api = useApi();
  return useQuery({
    queryKey: marketingKeys.site,
    queryFn: () => api.siteEditor(),
    enabled: opts.enabled ?? true,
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

// --- writes --------------------------------------------------------------------------------------

/**
 * CSV export (5.3) - a background job (row 20.14): answers the job at once and refreshes the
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
