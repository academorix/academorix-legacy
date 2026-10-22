import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { newIdempotencyKey } from "../idempotency";
import type { SupportApi, SupportTicketInput, SupportTicketStatus } from "../support";
import { useApi } from "./api-context";

/*
 * Support access + help hooks (spec 046). Keys sit under "support". The session marker is
 * refetched every minute and on focus (the banner's countdown and an ended session); grants and
 * activity are never cached across mounts. Writes carry a fresh idempotency key per intent.
 */

export const supportKeys = {
  session: ["support", "session"] as const,
  grants: ["support", "grants"] as const,
  activity: (id: string) => ["support", "activity", id] as const,
  help: (route: string, locale?: string) => ["support", "help", route, locale ?? ""] as const,
  allTickets: ["support", "tickets"] as const,
  tickets: (status?: SupportTicketStatus) => ["support", "tickets", status ?? ""] as const,
  ticket: (id: string) => ["support", "ticket", id] as const,
  intercom: (locale?: string) => ["support", "intercom", locale ?? ""] as const,
  operatorTenants: ["support", "operator", "tenants"] as const,
  operatorSubscriptions: ["support", "operator", "subscriptions"] as const,
  operatorPayments: ["support", "operator", "payments"] as const,
  operatorGrants: ["support", "operator", "grants"] as const,
};

/** The Operator Flag and the Acting-For Marker (the Impersonation Banner reads this). */
export const useSupportSession = (opts: { enabled?: boolean } = {}) => {
  const api = useApi();
  return useQuery({
    queryKey: supportKeys.session,
    queryFn: () => api.supportSession(),
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    retry: false,
    enabled: opts.enabled ?? true,
  });
};

export const useSupportGrants = () => {
  const api = useApi();
  return useQuery({
    queryKey: supportKeys.grants,
    queryFn: () => api.supportGrants(),
    staleTime: 0,
  });
};

export const useSupportGrantActivity = (id: string | null) => {
  const api = useApi();
  return useQuery({
    queryKey: supportKeys.activity(id ?? ""),
    queryFn: () => api.supportGrantActivity(id!),
    enabled: !!id,
    staleTime: 0,
  });
};

type CreateGrantInput = Omit<Parameters<SupportApi["createSupportGrant"]>[0], "idempotencyKey">;

export const useCreateSupportGrant = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateGrantInput) =>
      api.createSupportGrant({ ...input, idempotencyKey: newIdempotencyKey() }),
    onSuccess: () => qc.invalidateQueries({ queryKey: supportKeys.grants }),
  });
};

export const useRevokeSupportGrant = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.revokeSupportGrant({ id, idempotencyKey: newIdempotencyKey() }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["support"] }),
  });
};

/** Help for the current route; articles empty → show the Help Centre search (6.6). */
export const useHelpForRoute = (
  route: string,
  locale?: string,
  opts: { enabled?: boolean } = {},
) => {
  const api = useApi();
  return useQuery({
    queryKey: supportKeys.help(route, locale),
    queryFn: () => api.helpForRoute({ route, ...(locale ? { locale } : {}) }),
    staleTime: 5 * 60_000,
    enabled: opts.enabled ?? true,
  });
};

export const useCreateSupportTicket = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Omit<SupportTicketInput, "idempotencyKey">) =>
      api.createSupportTicket({ ...input, idempotencyKey: newIdempotencyKey() }),
    onSuccess: () => qc.invalidateQueries({ queryKey: supportKeys.allTickets }),
  });
};

/** "My requests" (row 2.50): own tickets; owners / admins also see the academy's. */
export const useSupportTickets = (
  status?: SupportTicketStatus,
  opts: { enabled?: boolean } = {},
) => {
  const api = useApi();
  return useQuery({
    queryKey: supportKeys.tickets(status),
    queryFn: () => api.supportTickets(status ? { status } : {}),
    staleTime: 0,
    enabled: opts.enabled ?? true,
  });
};

/** One ticket and its thread; refetched on focus so an operator reply shows up. */
export const useSupportTicket = (id: string | null) => {
  const api = useApi();
  return useQuery({
    queryKey: supportKeys.ticket(id ?? ""),
    queryFn: () => api.supportTicket(id!),
    enabled: !!id,
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
};

const ticketChanged = (qc: ReturnType<typeof useQueryClient>, id: string) =>
  Promise.all([
    qc.invalidateQueries({ queryKey: supportKeys.ticket(id) }),
    qc.invalidateQueries({ queryKey: supportKeys.allTickets }),
  ]);

export const usePostSupportTicketMessage = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; body: string }) =>
      api.postSupportTicketMessage({ ...input, idempotencyKey: newIdempotencyKey() }),
    onSuccess: (_m, input) => ticketChanged(qc, input.id),
  });
};

export const useCloseSupportTicket = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.closeSupportTicket({ id, idempotencyKey: newIdempotencyKey() }),
    onSuccess: (_t, id) => ticketChanged(qc, id),
  });
};

/** Whether (and how) the console may load the Intercom Messenger for this staff member. */
export const useIntercomIdentity = (locale?: string, opts: { enabled?: boolean } = {}) => {
  const api = useApi();
  return useQuery({
    queryKey: supportKeys.intercom(locale),
    queryFn: () => api.intercomIdentity(locale ? { locale } : {}),
    staleTime: 10 * 60_000,
    retry: false,
    enabled: opts.enabled ?? true,
  });
};

// --- Operator Console -------------------------------------------------------------------------

export const useOperatorTenants = (opts: { enabled?: boolean } = {}) => {
  const api = useApi();
  return useQuery({
    queryKey: supportKeys.operatorTenants,
    queryFn: () => api.operatorTenants(),
    staleTime: 30_000,
    enabled: opts.enabled ?? true,
  });
};

export const useOperatorSubscriptions = (opts: { enabled?: boolean } = {}) => {
  const api = useApi();
  return useQuery({
    queryKey: supportKeys.operatorSubscriptions,
    queryFn: () => api.operatorSubscriptions(),
    staleTime: 60_000,
    enabled: opts.enabled ?? true,
  });
};

export const useOperatorPayments = (opts: { enabled?: boolean } = {}) => {
  const api = useApi();
  return useQuery({
    queryKey: supportKeys.operatorPayments,
    queryFn: () => api.operatorPayments(),
    staleTime: 60_000,
    enabled: opts.enabled ?? true,
  });
};

export const useOperatorGrants = (opts: { enabled?: boolean } = {}) => {
  const api = useApi();
  return useQuery({
    queryKey: supportKeys.operatorGrants,
    queryFn: () => api.operatorGrants(),
    staleTime: 0,
    refetchInterval: 30_000,
    enabled: opts.enabled ?? true,
  });
};

export const useEnterSupportGrant = () => {
  const api = useApi();
  return useMutation({
    mutationFn: (id: string) => api.enterSupportGrant({ id, idempotencyKey: newIdempotencyKey() }),
  });
};

/** Suspend (or reinstate) an academy from the ops console, with a reason (row 2.41). */
export const useSetAcademySuspended = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ suspend, ...i }: { id: string; suspend: boolean; reason: string }) => {
      const input = { ...i, idempotencyKey: newIdempotencyKey() };
      return suspend ? api.suspendAcademy(input) : api.reinstateAcademy(input);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: supportKeys.operatorTenants }),
  });
};

export const useExitSupportSession = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.exitSupportSession(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["support"] }),
  });
};
