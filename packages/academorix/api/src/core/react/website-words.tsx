import { useMutation, useQuery, useQueryClient, type QueryKey } from "@tanstack/react-query";

import { withIdempotencyKey } from "../endpoint-registry";
import type { SitePolicyRecordKind, WebsiteWordsApi } from "../comms/website-words";
import { useApi } from "./api-context";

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
 * Every write carries an idempotency key (`withIdempotencyKey`). The editor's keys sit under
 * "marketing" (a site publish refreshes them), Ops' under "marketing", "ops".
 */

export const siteWordKeys = {
  words: ["marketing", "site-words"] as const,
  policies: ["marketing", "site-policies"] as const,
  policy: (kind: string) => ["marketing", "site-policies", kind] as const,
  templates: ["marketing", "site-templates"] as const,
  /** The templates for one shape of site (branches and sports counts): under `templates`, so a refresh of that root covers it. */
  templatesFor: (branches: number, sports: number) =>
    ["marketing", "site-templates", branches, sports] as const,
  preview: (key: string | null, input: unknown) =>
    ["marketing", "site-templates", "preview", key, input] as const,
  opsPolicyTemplates: ["marketing", "ops", "site-policy-templates"] as const,
};

type Writes = {
  [K in keyof WebsiteWordsApi]: WebsiteWordsApi[K] extends (input: infer I) => Promise<infer O>
    ? [I, O]
    : never;
};

/** A write: the key is added, then these query roots are refreshed. */
function useWrite<K extends keyof Writes, I = Omit<Writes[K][0] & object, "idempotencyKey">>(
  name: K,
  invalidate: readonly QueryKey[],
) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (i: I) =>
      (api[name] as unknown as (x: unknown) => Promise<Writes[K][1]>)(
        withIdempotencyKey(i as object),
      ),
    onSuccess: () => {
      for (const queryKey of invalidate) void qc.invalidateQueries({ queryKey });
    },
  });
}

// --- the academy's own words ---------------------------------------------------------------------------

/** The fixed list of phrases with the platform default, the academy's words and their limits. */
export function useSiteWords(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: siteWordKeys.words,
    queryFn: () => api.siteWordsView(),
    enabled,
    retry: false,
  });
}

/** One phrase in one language; `text: null` is "Back to default". */
export const useSaveSiteWord = () => useWrite("saveSiteWord", [siteWordKeys.words]);

// --- policies and the words on money ----------------------------------------------------------------

export function useSitePolicies(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: siteWordKeys.policies,
    queryFn: () => api.sitePolicies(),
    enabled,
    retry: false,
  });
}

export function useSitePolicy(kind: SitePolicyRecordKind | null) {
  const api = useApi();
  return useQuery({
    queryKey: siteWordKeys.policy(kind ?? ""),
    queryFn: () => api.sitePolicyDetail(kind!),
    enabled: !!kind,
    retry: false,
  });
}

const policyRoots = [siteWordKeys.policies] as const;
export const useStartSitePolicy = () => useWrite("startSitePolicy", policyRoots);
export const useSaveSitePolicy = () => useWrite("saveSitePolicy", policyRoots);
export const usePublishSitePolicy = () => useWrite("publishSitePolicy", policyRoots);
export const useDiscardSitePolicyDraft = () => useWrite("discardSitePolicyDraft", policyRoots);
export const useRestoreSitePolicy = () => useWrite("restoreSitePolicy", policyRoots);
export const useReviewSitePolicy = () => useWrite("reviewSitePolicy", policyRoots);
/** "A trial is free / costs ...", the VAT note: also changes the words served, so words refresh too. */
export const useSaveSiteTerms = () =>
  useWrite("saveSiteTerms", [siteWordKeys.policies, siteWordKeys.words]);

// --- starter templates (Website editor) ---------------------------------------------------------------

export function useSiteTemplates(
  shape: { branches?: number; sports?: number } = {},
  enabled = true,
) {
  const api = useApi();
  return useQuery({
    queryKey: siteWordKeys.templatesFor(shape.branches ?? 0, shape.sports ?? 0),
    queryFn: () => api.siteTemplates(shape),
    enabled,
    retry: false,
  });
}

/**
 * The server's starting document for the same answers, without recording a use (a live preview).
 * The Start step builds its own from the choice's words; this is the check against the server.
 */
export function useSiteTemplatePreview(
  key: string | null,
  input: Parameters<ReturnType<typeof useApi>["previewSiteTemplate"]>[0]["input"] | null,
) {
  const api = useApi();
  return useQuery({
    queryKey: siteWordKeys.preview(key, input),
    queryFn: () => api.previewSiteTemplate({ key: key!, input: input! }),
    enabled: !!key && !!input,
    retry: false,
  });
}

/** The starting document of a template: the editor saves it as the draft (it is not saved here). */
export const useUseSiteTemplate = () => useWrite("useSiteTemplate", []);

// --- Ops: the platform's policy templates (the word catalogue and templates: ops-website.tsx) ----

export function useOpsPolicyTemplates(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: siteWordKeys.opsPolicyTemplates,
    queryFn: () => api.opsPolicyTemplates(),
    enabled,
    retry: false,
  });
}

export const useOpsPublishPolicyTemplate = () =>
  useWrite("opsPublishPolicyTemplate", [siteWordKeys.opsPolicyTemplates, siteWordKeys.policies]);
