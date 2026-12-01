import type { WebsiteWordsApi } from "../comms/website-words";
import { useSiteTemplatePreviewFor } from "../generated/hooks/website-words";

/*
 * The platform word catalogue, starter templates, policies and trial / VAT words (sites revamp wave
 * 3g), over `WebsiteWordsApi` (src/core/comms/website-words.ts). The server decides who may do what (the
 * operator capability, the second operator, the editor permission); these hooks never decide.
 *
 *   Website editor   useSiteWords, useSaveSiteWord · useSitePolicies, useSitePolicy, useStartSitePolicy,
 *                    useSaveSitePolicy, usePublishSitePolicy, useDiscardSitePolicyDraft,
 *                    useRestoreSitePolicy, useReviewSitePolicy, useSaveSiteTerms ·
 *                    useSiteTemplates, useUseSiteTemplate
 *   Ops policies     useOpsPolicyTemplates, useOpsPublishPolicyTemplate
 *   (Ops words and starter templates: `OpsWebsiteApi`, react/ops-website.tsx)
 *
 * Generated (ACA-183): every hook here comes from `generated/hooks/website-words.ts` (`pnpm gen:hooks`;
 * resource "websiteWords" in services/endpoints.json, the "website-words" domain of
 * hooks.config.json). A write adds its idempotency key and refreshes "websiteWords" and the
 * "marketing" root the reads keep (a site publish refreshes that root too), so a policy save also
 * refreshes the words and templates: one refetch more than the hand-written hooks made, never one
 * less. A save no longer writes its answer into the cache first; the refetch brings it.
 *
 * The `siteWordKeys` object is gone: nothing outside this file read it. Stays here:
 * `useSiteTemplatePreview`, which takes the key and the answers apart and idles until both are there.
 */

export {
  useDiscardSitePolicyDraftMutation as useDiscardSitePolicyDraft,
  useOpsPolicyTemplates,
  useOpsPublishPolicyTemplateMutation as useOpsPublishPolicyTemplate,
  usePublishSitePolicyMutation as usePublishSitePolicy,
  useRestoreSitePolicyMutation as useRestoreSitePolicy,
  useReviewSitePolicyMutation as useReviewSitePolicy,
  useSaveSitePolicyMutation as useSaveSitePolicy,
  useSaveSiteTermsMutation as useSaveSiteTerms,
  useSaveSiteWordMutation as useSaveSiteWord,
  useSitePolicies,
  useSitePolicy,
  useSiteTemplates,
  useSiteWords,
  useStartSitePolicyMutation as useStartSitePolicy,
  useUseSiteTemplateMutation as useUseSiteTemplate,
} from "../generated/hooks/website-words";

/**
 * The server's starting document for the same answers, without recording a use (a live preview).
 * The Start step builds its own from the choice's words; this is the check against the server.
 */
export function useSiteTemplatePreview(
  key: string | null,
  input: Parameters<WebsiteWordsApi["previewSiteTemplate"]>[0]["input"] | null,
) {
  return useSiteTemplatePreviewFor(key && input ? { key, input } : null);
}
