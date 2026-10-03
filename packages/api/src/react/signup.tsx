import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { newIdempotencyKey } from "../idempotency";
import type { AcademyPlanId } from "@academorix/domain";

import type { CreateAcademyInput, RegisterAccountInput } from "../signup";
import { useApi } from "./api-context";

/*
 * Self-serve sign-up hooks (the console's `/sign-up`) and the academy's Academorix plan.
 * Registering and creating the academy are mutations; the slug check is a query keyed by the
 * slug, so typing re-checks and a repeated slug answers from the cache.
 */

export const signupKeys = {
  slug: (slug: string) => ["signup", "slug", slug] as const,
  outbox: (email: string) => ["signup", "outbox", email] as const,
  plan: ["academyPlan"] as const,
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
    mutationFn: (input: { email: string; locale: "en" | "ar" }) => api.requestPasswordReset(input),
  });
};

/** The reset page: set a new password with the emailed link's token. */
export const useResetPassword = () => {
  const api = useApi();
  return useMutation({
    mutationFn: (input: { token: string; newPassword: string }) => api.resetPassword(input),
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
