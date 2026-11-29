import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  useAcademyAddOnStackingFor,
  useChooseAcademyPlanMutation,
  useGoLiveMutation,
  useSubscribeAcademyPlanMutation,
  useWorkspaceSlugAvailabilityFor,
} from "../generated/hooks/signup";
import { endpointKeys } from "../generated/query-keys";
import { signupClaimExpired, signupStatusPollInterval, type RegisterAccountInput } from "../signup";
import { useApi } from "./api-context";

/*
 * Self-serve sign-up hooks (the console's `/sign-up`) and the academy's Academorix plan.
 * Registering and creating the academy are mutations; the slug check is a query keyed by the
 * slug, so typing re-checks and a repeated slug answers from the cache.
 *
 * Generated (ACA-183): the availability, slug, region, outbox, plan, readiness and billing reads,
 * and the writes that carry a key (create the academy, go live, choose or subscribe to a plan, buy
 * a top-up) come from `generated/hooks/signup.ts` (`pnpm gen:hooks`; resources "signup",
 * "academyPlan", "readiness" and "academyBilling" in services/endpoints.json, the "signup" domain of
 * hooks.config.json). Going live and choosing a plan refresh every read, as before; a plan or a
 * subscription answer is put into the plan read first (generated `onSuccess`).
 *
 * Stays here, with its reason: the account calls the server takes no idempotency key for, before
 * there is a session (register, resend, forgot / reset password, verify) or because the answer is a
 * one-time link (the billing portal): they cannot go through a generated write. And the verify step's
 * status read, a POST that reads, with its own poll (`signupStatusPollInterval`), no cache and a claim
 * kept out of the key.
 */

export const signupKeys = {
  // The claim stays out of the key (React Query devtools / persisters); one sign-up per tab.
  status: ["signup", "status"] as const,
  plan: endpointKeys.signup.academyPlan(),
  readiness: endpointKeys.signup.readiness(),
};

export {
  useAcademyBilling,
  useAcademyPlan,
  useBuyAiTopUpMutation as useBuyAiTopUp,
  useBuyVideoTopUpMutation as useBuyVideoTopUp,
  useCreateAcademyMutation as useCreateAcademy,
  useReadiness,
  useSignupAvailability,
  useSignupDataRegions,
  useSignupOutbox,
} from "../generated/hooks/signup";

export const useRegisterAccount = () => {
  const api = useApi();
  return useMutation({ mutationFn: (input: RegisterAccountInput) => api.registerAccount(input) });
};

export const useResendVerification = () => {
  const api = useApi();
  return useMutation({
    mutationFn: (input: { email: string; callbackURL: string }) => api.resendVerification(input),
  });
};

/** "Forgot password?": email a reset link. Resolves the same for every address. */
export const useRequestPasswordReset = () => {
  const api = useApi();
  return useMutation({
    mutationFn: (input: { email: string; locale: "en" | "ar" | "ru" }) =>
      api.requestPasswordReset(input),
  });
};

/** The reset page: set a new password with the emailed link's token. */
export const useResetPassword = () => {
  const api = useApi();
  return useMutation({
    mutationFn: (input: { token: string; newPassword: string }) => api.resetPassword(input),
  });
};

/**
 * The verify step: has the address been verified on any device? Polls every 4 s while the tab is
 * visible (React Query pauses `refetchInterval` in a hidden tab), re-checks at once on window
 * focus, and stops on `verified: true` or once the claim is older than 30 minutes (`issuedAt`,
 * epoch ms). Never retried on error — the next tick asks again.
 */
export const useSignupStatus = (claim: string | null, issuedAt: number | null, enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: signupKeys.status,
    // Past 30 minutes the claim answers false anyway: don't ask.
    queryFn: () =>
      signupClaimExpired(issuedAt, Date.now())
        ? Promise.resolve({ verified: false })
        : api.signupStatus({ claim: claim! }),
    enabled: enabled && !!claim && issuedAt !== null,
    refetchInterval: (q) => signupStatusPollInterval(q.state.data, issuedAt, Date.now()),
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: "always",
    retry: false,
    staleTime: 0,
    gcTime: 0,
  });
};

/** Live availability of a workspace slug (debounce the input before passing it). */
export const useWorkspaceSlugAvailability = (slug: string, enabled = true) =>
  useWorkspaceSlugAvailabilityFor(slug, enabled && slug.length > 0);

export const useVerifyAccount = () => {
  const api = useApi();
  return useMutation({ mutationFn: (input: { token: string }) => api.verifyAccount(input) });
};

/** Leave setup mode. Every query is refetched: families start receiving things. */
export const useGoLive = () => {
  const qc = useQueryClient();
  return useGoLiveMutation({
    onSuccess: (view) => qc.setQueryData(signupKeys.readiness, view),
  });
};

/**
 * Choose Starter / Pro / Business. Works while the academy is read-only; on success every query
 * is refetched, since writes (and anything that showed the read-only state) open up again.
 */
export const useChooseAcademyPlan = () => {
  const qc = useQueryClient();
  return useChooseAcademyPlanMutation({
    onSuccess: (view) => qc.setQueryData(signupKeys.plan, view),
  });
};

/**
 * What the academy's add-ons (plus `adding`, a checkout's cart) cost against the self-serve plan
 * that includes them (stacking governance, ACA-769). Only for `settings.billing.manage`: pass
 * `enabled` from the plan view's `canManageBilling`. Under the billing key, so a plan change or a
 * purchase refreshes it.
 */
export const useAcademyAddOnStacking = (enabled = true, adding: readonly string[] = []) =>
  useAcademyAddOnStackingFor(adding.length ? { adding } : undefined, enabled);

/**
 * Subscribe to / change the Academorix plan. The first time the answer carries a Stripe
 * Checkout link to open; a change on a live subscription applies at once (every query refetched,
 * like choosing a plan).
 */
export const useSubscribeAcademyPlan = () => {
  const qc = useQueryClient();
  return useSubscribeAcademyPlanMutation({
    onSuccess: (r) => {
      qc.setQueryData(signupKeys.plan, r.plan);
      if (!r.checkoutUrl) void qc.invalidateQueries();
    },
  });
};

/** A one-time link to Stripe's hosted billing portal (card, invoices, cancellation). */
export const useAcademyBillingPortal = () => {
  const api = useApi();
  return useMutation({
    mutationFn: (input: { returnUrl: string }) => api.academyBillingPortal(input),
  });
};
