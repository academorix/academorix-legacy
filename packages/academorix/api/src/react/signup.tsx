import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { newIdempotencyKey } from "../idempotency";
import type { AcademyPlanId, BillingInterval } from "@academorix/domain";

import type { EndpointSpec } from "../endpoint-registry";
import { useEndpointMutation } from "./endpoint-hooks";

import {
  signupClaimExpired,
  signupStatusPollInterval,
  type CreateAcademyInput,
  type RegisterAccountInput,
} from "../signup";
import { useApi } from "./api-context";

/*
 * Self-serve sign-up hooks (the console's `/sign-up`) and the academy's Academorix plan.
 * Registering and creating the academy are mutations; the slug check is a query keyed by the
 * slug, so typing re-checks and a repeated slug answers from the cache.
 */

export const signupKeys = {
  availability: ["signup", "availability"] as const,
  slug: (slug: string) => ["signup", "slug", slug] as const,
  outbox: (email: string) => ["signup", "outbox", email] as const,
  // The claim stays out of the key (React Query devtools / persisters); one sign-up per tab.
  status: ["signup", "status"] as const,
  dataRegions: ["signup", "dataRegions"] as const,
  plan: ["academyPlan"] as const,
  readiness: ["readiness"] as const,
  billing: ["academyBilling"] as const,
  // Under the billing key, so a plan change or a purchase refreshes the usage ledger too.
  billingUsage: ["academyBilling", "usage"] as const,
  // Under the billing key, so a plan change or a purchase refreshes it (ACA-750).
  billingAddOns: ["academyBilling", "addOns"] as const,
};

/** Is sign-up open? `open: false` means invite-only: show the invite-only message instead. */
export const useSignupAvailability = () => {
  const api = useApi();
  return useQuery({
    queryKey: signupKeys.availability,
    queryFn: () => api.signupAvailability(),
    staleTime: 60_000,
    retry: false,
  });
};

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

/** Fixture / local backend only: the last link "emailed" to this address. */
export const useSignupOutbox = (email: string | null, enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: signupKeys.outbox(email ?? ""),
    queryFn: () => api.signupOutbox(email!),
    enabled: enabled && !!email,
    retry: false,
    staleTime: 0,
  });
};

export const useVerifyAccount = () => {
  const api = useApi();
  return useMutation({ mutationFn: (input: { token: string }) => api.verifyAccount(input) });
};

/** Live availability of a workspace slug (debounce the input before passing it). */
export const useWorkspaceSlugAvailability = (slug: string, enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: signupKeys.slug(slug),
    queryFn: () => api.workspaceSlugAvailability(slug),
    enabled: enabled && slug.length > 0,
    staleTime: 30_000,
    retry: false,
  });
};

/**
 * The cell's data region and whether sign-up shows the region choice (ADR 0046). Signed-in
 * only (the academy step); `enabled` false skips the call.
 */
export const useSignupDataRegions = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: signupKeys.dataRegions,
    queryFn: () => api.signupDataRegions(),
    enabled,
    staleTime: 60_000,
    retry: false,
  });
};

export const useCreateAcademy = () => {
  const api = useApi();
  return useMutation({
    mutationFn: (input: Omit<CreateAcademyInput, "idempotencyKey"> & { idempotencyKey?: string }) =>
      api.createAcademy({ ...input, idempotencyKey: input.idempotencyKey ?? newIdempotencyKey() }),
  });
};

/** The active academy's plan, limits and usage (settings, the onboarding checklist). */
export const useAcademyPlan = (enabled = true) => {
  const api = useApi();
  return useQuery({ queryKey: signupKeys.plan, queryFn: () => api.academyPlan(), enabled });
};

/** Go-live readiness: setup steps with state, reason and deep link, computed by the server. */
export const useReadiness = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: signupKeys.readiness,
    queryFn: () => api.readiness(),
    enabled,
    staleTime: 15_000,
  });
};

/** Leave setup mode. Every query is refetched: families start receiving things. */
export const useGoLive = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input?: { idempotencyKey?: string }) =>
      api.goLive({ idempotencyKey: input?.idempotencyKey ?? newIdempotencyKey() }),
    onSuccess: (view) => {
      qc.setQueryData(signupKeys.readiness, view);
      void qc.invalidateQueries();
    },
  });
};

/**
 * Choose Starter / Pro / Business. Works while the academy is read-only; on success every query
 * is refetched, since writes (and anything that showed the read-only state) open up again.
 */
export const useChooseAcademyPlan = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { plan: AcademyPlanId; idempotencyKey?: string }) =>
      api.chooseAcademyPlan({
        plan: input.plan,
        idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
      }),
    onSuccess: (view) => {
      qc.setQueryData(signupKeys.plan, view);
      void qc.invalidateQueries();
    },
  });
};

/** The Academorix subscription and its invoices (Settings › Billing). */
export const useAcademyBilling = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: signupKeys.billing,
    queryFn: () => api.academyBilling(),
    enabled,
    retry: false,
  });
};

/**
 * The month's metered usage against the plan's allowances (R1-73, ACA-840). Only for
 * `settings.billing.manage`: pass `enabled` from the plan view's `canManageBilling`. Under the
 * billing key, so a plan change refreshes it.
 */
export const useAcademyUsageLedger = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: signupKeys.billingUsage,
    queryFn: () => api.academyUsageLedger(),
    enabled,
    retry: false,
  });
};

/**
 * What the academy's add-ons (plus `adding`, a checkout's cart) cost against the self-serve plan
 * that includes them (stacking governance, ACA-769). Only for `settings.billing.manage`: pass
 * `enabled` from the plan view's `canManageBilling`. Under the billing key, so a plan change or a
 * purchase refreshes it.
 */
export const useAcademyAddOnStacking = (enabled = true, adding: readonly string[] = []) => {
  const api = useApi();
  return useQuery({
    queryKey: [...signupKeys.billing, "stacking", ...adding] as const,
    queryFn: () => api.academyAddOnStacking(adding.length ? { adding } : undefined),
    enabled,
    retry: false,
  });
};

/**
 * Subscribe to / change the Academorix plan. The first time the answer carries a Stripe
 * Checkout link to open; a change on a live subscription applies at once (every query refetched,
 * like choosing a plan).
 */
export const useSubscribeAcademyPlan = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      plan: AcademyPlanId;
      interval: BillingInterval;
      successUrl: string;
      cancelUrl: string;
      idempotencyKey?: string;
    }) =>
      api.subscribeAcademyPlan({
        ...input,
        idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
      }),
    onSuccess: (r) => {
      qc.setQueryData(signupKeys.plan, r.plan);
      if (!r.checkoutUrl) void qc.invalidateQueries();
    },
  });
};

/**
 * The add-ons the academy can buy on top of its plan, with their prices (ACA-750). Only for
 * `settings.billing.manage`: pass `enabled` from the plan view's `canManageBilling`. Under the
 * billing key, so a plan change or a purchase refreshes it.
 */
export const useBillingAddOns = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: signupKeys.billingAddOns,
    queryFn: () => api.billingAddOns(),
    enabled,
    retry: false,
  });
};

const addOnWrite: EndpointSpec = {
  resource: signupKeys.billing[0],
  op: "update",
  method: "POST",
  invalidates: [signupKeys.billing[0], signupKeys.plan[0]],
};

/** Buy an add-on (charged now on its own subscription); the billing and plan views refresh. */
export const useBuyAddOn = () =>
  useEndpointMutation(addOnWrite, (api, input: Parameters<typeof api.buyAddOn>[0]) =>
    api.buyAddOn(input),
  );

/** Stop a bought add-on at the end of its paid period; the billing and plan views refresh. */
export const useCancelAddOn = () =>
  useEndpointMutation(addOnWrite, (api, input: Parameters<typeof api.cancelAddOn>[0]) =>
    api.cancelAddOn(input),
  );

const buyAiTopUp: EndpointSpec = {
  resource: signupKeys.billing[0],
  op: "create",
  method: "POST",
  invalidates: [signupKeys.billing[0]],
};

/**
 * Buy an AI top-up pack: the answer carries the Stripe Checkout link to open. The billing view
 * is refetched (credits granted at once by the local fake show up).
 */
export const useBuyAiTopUp = () =>
  useEndpointMutation(buyAiTopUp, (api, input: Parameters<typeof api.buyAiTopUp>[0]) =>
    api.buyAiTopUp(input),
  );

const buyVideoTopUp: EndpointSpec = {
  resource: signupKeys.billing[0],
  op: "create",
  method: "POST",
  invalidates: [signupKeys.billing[0]],
};

/**
 * Buy a Video Analytics pack: the answer carries the Stripe Checkout link to open. The billing
 * view is refetched (videos granted at once by the local fake show up).
 */
export const useBuyVideoTopUp = () =>
  useEndpointMutation(buyVideoTopUp, (api, input: Parameters<typeof api.buyVideoTopUp>[0]) =>
    api.buyVideoTopUp(input),
  );

/** A one-time link to Stripe's hosted billing portal (card, invoices, cancellation). */
export const useAcademyBillingPortal = () => {
  const api = useApi();
  return useMutation({
    mutationFn: (input: { returnUrl: string }) => api.academyBillingPortal(input),
  });
};
