import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { withIdempotencyKey } from "../endpoint-registry";
import type {
  AskSiteQuoteInput,
  MyQuoteAskView,
  QuoteNameAs,
  WebsiteProfileInput,
  WebsiteProfileView,
} from "../comms/website-asks";
import { useApi } from "./api-context";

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
 *                                 useRemoveOrgHubDomain
 *
 * Every write carries an idempotency key (`withIdempotencyKey`). The editor's keys sit under
 * "marketing" (a site publish refreshes them), the member's own under "marketing", "me".
 */

export const siteAskKeys = {
  coachAsks: ["marketing", "site-coach-asks"] as const,
  coachAnswers: ["marketing", "site-coach-answers"] as const,
  staffDeclaration: ["marketing", "site-staff-declaration"] as const,
  quoteAsks: ["marketing", "site-quote-asks"] as const,
  myProfile: ["marketing", "me", "website-profile"] as const,
  myQuotes: ["marketing", "me", "quote-asks"] as const,
  myQuote: (id: string) => ["marketing", "me", "quote-asks", id] as const,
  addOns: ["tenancy", "add-ons"] as const,
  hubDomains: (organizationId: string) => ["tenancy", "org-hub-domains", organizationId] as const,
};

// --- Ask more staff ---------------------------------------------------------------------------------

/** When each staff member was last asked ("Asked, waiting" on the Coaches chips). */
export function useSiteCoachAsks(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: siteAskKeys.coachAsks,
    queryFn: () => api.siteCoachAsks(),
    enabled,
    retry: false,
  });
}

/** Ask staff who haven't answered (the chosen refs, else everyone with an account). */
export function useAskSiteCoaches() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (i: { refs?: readonly string[] } = {}) => api.askSiteCoaches(withIdempotencyKey(i)),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: siteAskKeys.coachAsks });
      void qc.invalidateQueries({ queryKey: siteAskKeys.coachAnswers });
    },
  });
}

// --- the 18+ staff declaration -----------------------------------------------------------------------

/** Whether the academy confirmed that only adult staff appear, when, and by whom (the name now). */
export function useStaffDeclaration(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: siteAskKeys.staffDeclaration,
    queryFn: () => api.staffDeclarationStatus(),
    enabled,
    retry: false,
  });
}

/** The person in charge confirms it. The server records who and when; nothing else is sent. */
export function useConfirmStaffDeclaration() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.confirmStaffDeclaration(withIdempotencyKey({})),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: siteAskKeys.staffDeclaration });
    },
  });
}

// --- the staff member's own Website profile ----------------------------------------------------------

/** The caller's own Website profile (staff only; `not_found` otherwise). */
export function useMyWebsiteProfile(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: siteAskKeys.myProfile,
    queryFn: () => api.myWebsiteProfile(),
    enabled,
    retry: false,
  });
}

/** Say yes or no, show the surname, write the short bio: the member's own answer. */
export function useSaveMyWebsiteProfile() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (i: WebsiteProfileInput) => api.saveMyWebsiteProfile(withIdempotencyKey(i)),
    onSuccess: (view: WebsiteProfileView) => qc.setQueryData(siteAskKeys.myProfile, view),
  });
}

// --- Ask a guardian ---------------------------------------------------------------------------------

/** The academy's asks and their answers, newest first. */
export function useSiteQuoteAsks(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: siteAskKeys.quoteAsks,
    queryFn: () => api.siteQuoteAsks(),
    enabled,
    retry: false,
  });
}

/** Ask one guardian whether their words may be quoted. */
export function useAskSiteQuote() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (i: AskSiteQuoteInput) => api.askSiteQuote(withIdempotencyKey(i)),
    onSuccess: () => void qc.invalidateQueries({ queryKey: siteAskKeys.quoteAsks }),
  });
}

// --- the guardian's own answers ---------------------------------------------------------------------

/** The caller's own asks in this academy (Settings, Your words on the website). */
export function useMyQuoteAsks(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: siteAskKeys.myQuotes,
    queryFn: () => api.myQuoteAsks(),
    enabled,
    retry: false,
  });
}

/** One of the caller's own asks (the notification opens it). */
export function useMyQuoteAsk(id: string | null) {
  const api = useApi();
  return useQuery({
    queryKey: siteAskKeys.myQuote(id ?? ""),
    queryFn: () => api.myQuoteAsk(id!),
    enabled: !!id,
    retry: false,
  });
}

const settle = (qc: ReturnType<typeof useQueryClient>, view: MyQuoteAskView) => {
  qc.setQueryData(siteAskKeys.myQuote(view.id), view);
  void qc.invalidateQueries({ queryKey: siteAskKeys.myQuotes });
};

/** Yes (choosing how to be named) or no. */
export function useAnswerQuoteAsk() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (i: { id: string; answer: "yes" | "no"; nameAs?: QuoteNameAs }) =>
      api.answerQuoteAsk(withIdempotencyKey(i)),
    onSuccess: (view: MyQuoteAskView) => settle(qc, view),
  });
}

/** Take a yes back: the quote leaves the website. */
export function useWithdrawQuoteAsk() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (i: { id: string }) => api.withdrawQuoteAsk(withIdempotencyKey(i)),
    onSuccess: (view: MyQuoteAskView) => settle(qc, view),
  });
}

// --- add-ons ----------------------------------------------------------------------------------------

/** Every catalogue add-on with whether it runs for the academy and since when. */
export function useAcademyAddOns(enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: siteAskKeys.addOns,
    queryFn: () => api.academyAddOns(),
    enabled,
    retry: false,
  });
}

// --- an organisation hub on its own domain ----------------------------------------------------------

export function useOrgHubDomains(organizationId: string | null) {
  const api = useApi();
  return useQuery({
    queryKey: siteAskKeys.hubDomains(organizationId ?? ""),
    queryFn: () => api.orgHubDomains(organizationId!),
    enabled: !!organizationId,
    retry: false,
  });
}

function useHubDomainWrite<I extends { organizationId: string }, O>(
  call: (input: I & { idempotencyKey: string }) => Promise<O>,
) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (i: I) => call(withIdempotencyKey(i)),
    onSuccess: (_: O, i: I) =>
      void qc.invalidateQueries({ queryKey: siteAskKeys.hubDomains(i.organizationId) }),
  });
}

/** The hub domain hooks type their input without the idempotency key: the hook adds it. */
export function useAddOrgHubDomain() {
  const api = useApi();
  return useHubDomainWrite<
    { organizationId: string; hostname: string; main?: boolean },
    Awaited<ReturnType<typeof api.addOrgHubDomain>>
  >((i) => api.addOrgHubDomain(i));
}

export function useVerifyOrgHubDomain() {
  const api = useApi();
  return useHubDomainWrite<
    { organizationId: string; domainId: string },
    Awaited<ReturnType<typeof api.verifyOrgHubDomain>>
  >((i) => api.verifyOrgHubDomain(i));
}

export function useRemoveOrgHubDomain() {
  const api = useApi();
  return useHubDomainWrite<
    { organizationId: string; domainId: string },
    Awaited<ReturnType<typeof api.removeOrgHubDomain>>
  >((i) => api.removeOrgHubDomain(i));
}

export function useSetOrgHubDomainMain() {
  const api = useApi();
  return useHubDomainWrite<
    { organizationId: string; domainId: string; main: boolean },
    Awaited<ReturnType<typeof api.setOrgHubDomainMain>>
  >((i) => api.setOrgHubDomainMain(i));
}

export function useEmailOrgHubDomainSteps() {
  const api = useApi();
  return useHubDomainWrite<
    { organizationId: string; domainId: string; to?: string },
    Awaited<ReturnType<typeof api.emailOrgHubDomainSteps>>
  >((i) => api.emailOrgHubDomainSteps(i));
}
