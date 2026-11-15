/*
 * The editor's wording hooks in one place (sites revamp wave 3g): the academy's own words for the
 * fixed list (Words drawer), its policies, the trial and VAT words (Policies drawer) and the
 * starter templates (Start). The hooks and wire types are the API package's; this file only
 * names what the editor uses, so the screens never import the API's own names twice.
 */
export {
  useSaveSitePolicy,
  useSaveSiteTerms,
  useSaveSiteWord,
  useSitePolicies,
  useSitePolicy,
  useSiteTemplatePreview,
  useSiteTemplates,
  useSiteWords,
  useStartSitePolicy,
  useUseSiteTemplate,
  usePublishSitePolicy,
  useDiscardSitePolicyDraft,
  useRestoreSitePolicy,
  useReviewSitePolicy,
} from "@academorix/api/react";
