import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { endpointKeys } from "../generated/query-keys";
import {
  useHelpFor,
  useInfiniteApiKeyRequestList,
  useIntercomIdentityFor,
  useOperatorHealthFor,
  useSupportTicketList,
} from "../generated/hooks/support";
import { newIdempotencyKey } from "../idempotency";
import type { OperatorChangeQuery, SupportApi, SupportTicketStatus } from "../support";
import { useApi } from "./api-context";

/*
 * Support access + help hooks (spec 046). Keys sit under "support". The session marker is
 * refetched every minute and on focus (the banner's countdown and an ended session); grants and
 * activity are never cached across mounts. Writes carry a fresh idempotency key per intent.
 *
 * Generated (ACA-183): 22 reads and 7 writes come from `generated/hooks/support.ts`
 * (`pnpm gen:hooks`; resource "support" in services/endpoints.json, the "support" domain of
 * hooks.config.json). Each read is keyed ["support", <name>, params], so `["support"]` still
 * refreshes the whole domain and `supportKeys` below is built from the generated keys. This file
 * keeps the names and arguments screens import: a one-line wrapper where the old argument differs
 * (a bare locale or status), and the hooks that cannot be generated, each with its reason.
 *
 * Stays here, with its reason:
 *   - `useCreateSupportGrant`, `useOperatorChangeHistory`: a `scope` / `tenantId` parameter, which
 *     the tenant-and-scope rule keeps out of a generated hook (a grant's target, an ops filter).
 *   - `useRevokeSupportGrant`, `useEnterSupportGrant`, `useCloseSupportTicket`,
 *     `useExitSupportSession`: `mutate` takes a bare id, which a generated write (an input object)
 *     cannot.
 *   - `useSetAcademySuspended`, `useOperatorTenantAction`, `useLockOperatorSession`: one hook over
 *     several endpoints, or a `void` input, and a precise refresh list (`opsWriteRefreshes`).
 *   - `useOperatorTenantPayments`: a read that is audited and billed per fetch, never refetched
 *     by itself and never kept (`gcTime: 0`), which also refreshes the academy page's trail.
 */

/** Query keys: the generated key of each read (a prefix of any of its cached params). */
export const supportKeys = {
  session: endpointKeys.support.supportSession(),
  grants: endpointKeys.support.supportGrants(),
  activity: (id: string) => endpointKeys.support.supportGrantActivity(id),
  help: (route: string, locale?: string) =>
    endpointKeys.support.helpFor({ route, ...(locale ? { locale } : {}) }),
  allTickets: ["support", "tickets"] as const,
  tickets: (status?: SupportTicketStatus) =>
    endpointKeys.support.supportTicketList(status ? { status } : {}),
  ticket: (id: string) => endpointKeys.support.supportTicket(id),
  apiKeyRequests: (keyId: string) => endpointKeys.support.apiKeyRequestList({ keyId }),
  routing: endpointKeys.support.supportRouting(),
  intercom: (locale?: string) => endpointKeys.support.intercomIdentityFor(locale ? { locale } : {}),
  chat: () => endpointKeys.support.supportChatIdentity(),
  operatorTenants: endpointKeys.support.operatorTenants(),
  operatorSubscriptions: endpointKeys.support.operatorSubscriptions(),
  operatorGrowth: endpointKeys.support.operatorGrowth(),
  operatorPayments: endpointKeys.support.operatorPayments(),
  operatorGrants: endpointKeys.support.operatorGrants(),
  operatorTenant: (id: string) => endpointKeys.support.operatorTenant(id),
  operatorTenantPayments: (id: string) => ["support", "operatorTenantPayments", { id }] as const,
  operatorLeads: endpointKeys.support.operatorLeads(),
  operatorFlags: endpointKeys.support.operatorFlags(),
  operatorAnnouncement: endpointKeys.support.operatorAnnouncement(),
  operatorHealth: endpointKeys.support.operatorHealth(),
  operatorChangeHistory: ["support", "operatorChangeHistory"] as const,
  operatorUserFlags: (userId: string) => endpointKeys.support.operatorUserFlags(userId),
  operatorHealthHistory: (days: number) => endpointKeys.support.operatorHealthFor(days),
};

export {
  useOperatorAnnouncement,
  useOperatorFlags,
  useOperatorGrants,
  useOperatorGrowth,
  useOperatorHealth,
  useOperatorLeads,
  useOperatorPayments,
  useOperatorSubscriptions,
  useOperatorTenant,
  useOperatorTenants,
  useOperatorUserFlags,
  usePostSupportTicketMessageMutation as usePostSupportTicketMessage,
  useResolveCountryReviewMutation as useResolveCountryReview,
  useSendRequestedFileMutation as useSendRequestedFile,
  useSetAnnouncementMutation as useSetAnnouncement,
  useSetGlobalFlagMutation as useSetGlobalFlag,
  useSetUserFlagMutation as useSetUserFlag,
  useCreateSupportTicketMutation as useCreateSupportTicket,
  useSupportGrantActivity,
  useSupportChatIdentity,
  useSupportGrants,
  useSupportRouting,
  useSupportSession,
  useSupportTicket,
} from "../generated/hooks/support";

type Opts = { enabled?: boolean };

/** Help for the current route; articles empty → show the Help Centre search (6.6). */
export const useHelpForRoute = (route: string, locale?: string, opts: Opts = {}) =>
  useHelpFor({ route, ...(locale ? { locale } : {}) }, opts);

/** "My requests" (row 2.50): own tickets; owners / admins also see the academy's. */
export const useSupportTickets = (status?: SupportTicketStatus, opts: Opts = {}) =>
  useSupportTicketList(status ? { status } : {}, opts);

/**
 * One API key's request log, page by page, and its meter (ACA-949; owners / admins). Read fresh:
 * the meter moves with every request the key makes.
 */
export const useApiKeyRequests = (keyId: string | null) =>
  useInfiniteApiKeyRequestList({ keyId: keyId ?? "" }, !!keyId);

/** Whether (and how) the console may load the Intercom Messenger for this staff member. */
export const useIntercomIdentity = (locale?: string, opts: Opts = {}) =>
  useIntercomIdentityFor(locale ? { locale } : {}, opts);

/** The ops dashboard's health history (I3): hourly samples, refreshed every 10 minutes. */
export const useOperatorHealthHistory = (days = 7) => useOperatorHealthFor(days);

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

const ticketChanged = (qc: ReturnType<typeof useQueryClient>, id: string) =>
  Promise.all([
    qc.invalidateQueries({ queryKey: supportKeys.ticket(id) }),
    qc.invalidateQueries({ queryKey: supportKeys.allTickets }),
  ]);

export const useCloseSupportTicket = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.closeSupportTicket({ id, idempotencyKey: newIdempotencyKey() }),
    onSuccess: (_t, id) => ticketChanged(qc, id),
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
    onSuccess: (_r, i) => refresh(qc, opsWriteRefreshes("suspend", i.id)),
  });
};

// --- Operator Console -------------------------------------------------------------------------

/** The operator trail's list (`useOperatorTrail`, ops-console.tsx): its key starts with this. */
const OPS_TRAIL = ["opsTrail"] as const;

export type OpsWrite = "tenantAction" | "suspend" | "globalFlag" | "announcement";

/**
 * What an ops write makes stale (the hooks below refetch exactly these). Every one of them lands
 * in the operator trail (`operator_tenant_log`), so the trail screen and the dashboard's activity
 * refresh too; an account action can also move an academy's lead stage (trial, plan) and its
 * subscription. Before, the trail and the leads kept the old answer until a reload.
 */
export function opsWriteRefreshes(write: OpsWrite, tenantId = ""): readonly (readonly unknown[])[] {
  // Every one of these writes is a line of the trail and of the Change history.
  const history = [OPS_TRAIL, supportKeys.operatorChangeHistory] as const;
  switch (write) {
    case "tenantAction":
      return [
        supportKeys.operatorTenant(tenantId),
        supportKeys.operatorTenants,
        supportKeys.operatorSubscriptions,
        supportKeys.operatorLeads,
        ...history,
      ];
    case "suspend":
      return [supportKeys.operatorTenants, supportKeys.operatorTenant(tenantId), ...history];
    case "globalFlag":
      return [supportKeys.operatorFlags, ...history];
    case "announcement":
      return [supportKeys.operatorAnnouncement, supportKeys.operatorHealth, ...history];
  }
}

const refresh = (qc: ReturnType<typeof useQueryClient>, keys: readonly (readonly unknown[])[]) =>
  Promise.all(keys.map((queryKey) => qc.invalidateQueries({ queryKey })));

/**
 * One academy's live Stripe balance and recent payouts (row 20.19). Every fetch is recorded in
 * the operator trail, so it runs only once the operator asks (`enabled`), never on focus or
 * reconnect, and is not kept after the page closes; `refetch()` is the explicit "refresh".
 */
export const useOperatorTenantPayments = (id: string | null, opts: { enabled?: boolean } = {}) => {
  const api = useApi();
  const qc = useQueryClient();
  const tenantId = id ?? "";
  return useQuery({
    queryKey: supportKeys.operatorTenantPayments(tenantId),
    queryFn: async () => {
      const r = await api.operatorTenantPayments(tenantId);
      // The read added a trail row: the academy page's trail is now out of date.
      void qc.invalidateQueries({ queryKey: supportKeys.operatorTenant(tenantId) });
      return r;
    },
    enabled: !!id && (opts.enabled ?? true),
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    refetchOnMount: false,
  });
};

/**
 * Every operator action on one academy (trial, plan, credit, owner email, access request,
 * flag, note): a fresh idempotency key per intent, then the academy page and lists refetch.
 */
export type OperatorTenantAction =
  | { kind: "trial"; id: string; reason: string; days: number }
  | { kind: "plan"; id: string; reason: string; plan: string }
  /** L13: set (a catalogue key) or clear (null) the founding offer before the first checkout. */
  | { kind: "foundingOffer"; id: string; reason: string; offer: string | null }
  | { kind: "credit"; id: string; reason: string; amountMinor: number }
  /** ACA-2135: a percentage off the subscription for some months (a Stripe coupon). */
  | { kind: "coupon"; id: string; reason: string; percentOff: number; months: number }
  | { kind: "ownerEmail"; id: string; reason: string; userId: string }
  | { kind: "accessRequest"; id: string; reason: string }
  | {
      kind: "flag";
      id: string;
      reason: string;
      key: string;
      value: boolean | number | string | null;
    }
  /** ACA-2583: the modules added to the academy's business type (the whole list). */
  | { kind: "typeModules"; id: string; reason: string; modules: readonly string[] }
  | { kind: "note"; id: string; body: string };

export const useOperatorTenantAction = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (a: OperatorTenantAction): Promise<unknown> => {
      const idempotencyKey = newIdempotencyKey();
      switch (a.kind) {
        case "trial":
          return api.extendAcademyTrial({
            idempotencyKey,
            id: a.id,
            reason: a.reason,
            days: a.days,
          });
        case "foundingOffer":
          return api.setAcademyFoundingOffer({
            idempotencyKey,
            id: a.id,
            reason: a.reason,
            offer: a.offer,
          });
        case "plan":
          return api.changeAcademyPlan({
            idempotencyKey,
            id: a.id,
            reason: a.reason,
            plan: a.plan,
          });
        case "credit":
          return api.applyAcademyCredit({
            idempotencyKey,
            id: a.id,
            reason: a.reason,
            amountMinor: a.amountMinor,
          });
        case "coupon":
          return api.applyAcademyCoupon({
            idempotencyKey,
            id: a.id,
            reason: a.reason,
            percentOff: a.percentOff,
            months: a.months,
          });
        case "ownerEmail":
          return api.resendOwnerEmail({
            idempotencyKey,
            id: a.id,
            reason: a.reason,
            userId: a.userId,
          });
        case "accessRequest":
          return api.requestSupportAccess({ idempotencyKey, id: a.id, reason: a.reason });
        case "flag":
          return api.setAcademyFlag({
            idempotencyKey,
            id: a.id,
            reason: a.reason,
            key: a.key,
            value: a.value,
          });
        case "typeModules":
          return api.setAcademyTypeModules({
            idempotencyKey,
            id: a.id,
            reason: a.reason,
            modules: a.modules,
          });
        case "note":
          return api.addOperatorNote({ idempotencyKey, id: a.id, body: a.body });
      }
    },
    onSuccess: (_r, a) => refresh(qc, opsWriteRefreshes("tenantAction", a.id)),
  });
};

/**
 * "Change history" (ops auth hardening): one source at a time, filtered by key, academy and
 * actor. Never kept across mounts: it is read to answer "what changed just now".
 */
export const useOperatorChangeHistory = (
  q: OperatorChangeQuery,
  opts: { enabled?: boolean } = {},
) => {
  const api = useApi();
  return useQuery({
    queryKey: [
      ...supportKeys.operatorChangeHistory,
      q.source,
      q.key ?? "",
      q.tenantId ?? "",
      q.actorId ?? "",
      q.limit ?? 0,
    ],
    queryFn: () => api.operatorChangeHistory(q),
    staleTime: 0,
    // Operator names and free-text reasons: gone from the cache once no screen shows them.
    gcTime: 0,
    enabled: opts.enabled ?? true,
  });
};

/**
 * Lock this session's operator authority (the Ops app's idle timer, or "Lock"); the server locks
 * the member session beside it. The session marker is refetched so the shell shows its lock
 * screen at once. `reason`: `manual` (default) or `idle`.
 */
export const useLockOperatorSession = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (reason: "manual" | "idle" | void) =>
      api.lockOperatorSession({
        idempotencyKey: newIdempotencyKey(),
        ...(reason ? { reason } : {}),
      }),
    onSettled: () => qc.invalidateQueries({ queryKey: supportKeys.session }),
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
