import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { endpointKeys } from "../generated/query-keys";
import {
  useHelpFor,
  useInfiniteApiKeyRequestList,
  useOperatorHealthFor,
  useSupportTicketList,
} from "../generated/hooks/support";
import { withIdempotencyKey } from "../endpoint-registry";
import { newIdempotencyKey } from "../idempotency";
import type {
  OperatorActionOrigin,
  OperatorChangeQuery,
  OpsSessionMinutes,
  SupportApi,
  SupportTicketStatus,
} from "../platform/support";
import { useApi } from "./api-context";

/*
 * Support access + help hooks (spec 046). Keys sit under "support". The session marker is
 * refetched every minute and on focus (the banner's countdown and an ended session); grants and
 * activity are never cached across mounts. Writes carry a fresh idempotency key per intent.
 *
 * Generated (ACA-183): 21 reads and 7 writes come from `generated/hooks/support.ts`
 * (`pnpm gen:hooks`; resource "support" in services/endpoints.json, the "support" domain of
 * hooks.config.json). Each read is keyed ["support", <name>, params], so `["support"]` still
 * refreshes the whole domain and `supportKeys` below is built from the generated keys. This file
 * keeps the names and arguments screens import: a one-line wrapper where the old argument differs
 * (a bare locale or status), and the hooks that cannot be generated, each with its reason.
 *
 * Stays here, with its reason:
 *   - `useCreateSupportGrant`, `useOperatorChangeHistory`: a `scope` / `tenantId` parameter, which
 *     the tenant-and-scope rule keeps out of a generated hook (a grant's target, an ops filter).
 *   - `useExitSupportSession`: `mutate` takes a bare id and the server takes no idempotency key
 *     for it, so it cannot be a generated write.
 *   - `useSetAcademySuspended`, `useOperatorTenantAction`, `useLockOperatorSession`: one hook over
 *     several endpoints, or a `void` input, and a precise refresh list (`opsWriteRefreshes`).
 *   - `useOperatorTenantPayments`: a read that is audited and billed per fetch, never refetched
 *     by itself and never kept (`gcTime: 0`), which also refreshes the academy page's trail.
 *   - `useOperatorTenantAddOns`, `useOperatorAddOnAction` (ACA-2501) and
 *     `useOperatorDslRotaHealth`, `useClearOperatorDslRotaDeadLetters` (ACA-2960) and
 *     `useOperatorSafeguardingLeadConfirmations`, `useConfirmOperatorSafeguardingLead` (ACA-2885
 *     s2): no registry rows yet (they came after ACA-183's support move); the action is one hook
 *     over two endpoints with a precise refresh list (`opsWriteRefreshes("addOn")`).
 *   - `useOperatorSessions`, `useOperatorSession`, `useStartOperatorSession`,
 *     `useResumeSupportSession`, `useExportOperatorSessions` (ACA-2638, ported by ACA-3951): no
 *     registry rows (they came after ACA-183's support move); the preview is never kept
 *     (`gcTime: 0`: paths can carry record ids), and a start refreshes sessions, grants and the trail.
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
  chat: () => endpointKeys.support.supportChatIdentity(),
  operatorTenants: endpointKeys.support.operatorTenants(),
  operatorSubscriptions: endpointKeys.support.operatorSubscriptions(),
  operatorGrowth: endpointKeys.support.operatorGrowth(),
  operatorPayments: endpointKeys.support.operatorPayments(),
  operatorGrants: endpointKeys.support.operatorGrants(),
  /** ACA-2638: the support sessions of the last 30 days. */
  operatorSessions: ["support", "operator", "sessions"] as const,
  /** ACA-2638: one session and the pages opened in it. */
  operatorSession: (id: string) => ["support", "operator", "sessions", id] as const,
  operatorTenant: (id: string) => endpointKeys.support.operatorTenant(id),
  operatorTenantPayments: (id: string) => ["support", "operatorTenantPayments", { id }] as const,
  operatorTenantAddOns: (id: string) => ["support", "operator", "tenant-add-ons", id] as const,
  operatorSafeguardingLead: (id: string) =>
    ["support", "operator", "safeguarding-lead", id] as const,
  operatorDslRotaHealth: ["support", "operator", "dsl-rota-health"] as const,
  operatorLeads: endpointKeys.support.operatorLeads(),
  operatorFlags: endpointKeys.support.operatorFlags(),
  operatorAnnouncement: endpointKeys.support.operatorAnnouncement(),
  operatorHealth: endpointKeys.support.operatorHealth(),
  operatorChangeHistory: ["support", "operatorChangeHistory"] as const,
  operatorUserFlags: (userId: string) => endpointKeys.support.operatorUserFlags(userId),
  operatorHealthHistory: (days: number) => endpointKeys.support.operatorHealthFor(days),
};

export {
  useCloseSupportTicketMutation as useCloseSupportTicket,
  useEnterSupportGrantMutation as useEnterSupportGrant,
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
  useRevokeSupportGrantMutation as useRevokeSupportGrant,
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
  // ACA-757: the Studio's sign-in slides (public) and "What's new" notes; empty = the built-ins.
  useSignInSlides,
  useWhatsNewNotes,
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

/** Suspend (or reinstate) an academy from the ops console, with a reason (row 2.41). */
export const useSetAcademySuspended = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      suspend,
      ...i
    }: {
      id: string;
      suspend: boolean;
      reason: string;
      /** ACA-2446: confirmed on an Ops assistant card. */
      origin?: OperatorActionOrigin;
    }) => {
      const input = { ...i, idempotencyKey: newIdempotencyKey() };
      return suspend ? api.suspendAcademy(input) : api.reinstateAcademy(input);
    },
    onSuccess: (_r, i) => refresh(qc, opsWriteRefreshes("suspend", i.id)),
  });
};

// --- Operator Console -------------------------------------------------------------------------

/** The operator trail's list (`useOperatorTrail`, ops-console.tsx): its key starts with this. */
const OPS_TRAIL = ["opsTrail"] as const;

export type OpsWrite = "tenantAction" | "suspend" | "globalFlag" | "announcement" | "addOn";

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
    // ACA-2501: an add-on granted or ended from Ops: the academy's add-ons and its page (trail).
    case "addOn":
      return [
        supportKeys.operatorTenantAddOns(tenantId),
        supportKeys.operatorTenant(tenantId),
        ...history,
      ];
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

/** One academy's add-ons on its Ops page (ACA-2501): running state and what Ops may do. */
export const useOperatorTenantAddOns = (id: string | null) => {
  const api = useApi();
  return useQuery({
    queryKey: supportKeys.operatorTenantAddOns(id ?? ""),
    queryFn: () => api.operatorTenantAddOns(id ?? ""),
    enabled: !!id,
    staleTime: 0,
  });
};

/**
 * Grant or end an academy's add-on from Ops (ACA-2501): a fresh idempotency key per intent, then
 * the academy's add-ons, its page and the trail refetch. The server checks the roster's `billing`
 * capability and the second factor on every call.
 */
export type OperatorAddOnAction =
  | { kind: "grant"; id: string; addOn: string; reason: string; source: "operator" | "contract" }
  | { kind: "end"; id: string; addOn: string; reason: string; at: string | null };

export const useOperatorAddOnAction = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    // The answer carries the intent's kind, so a screen reads `changed` or `ended` without a guess.
    mutationFn: async (a: OperatorAddOnAction) => {
      if (a.kind === "grant") {
        const r = await api.grantAcademyAddOn(
          withIdempotencyKey({ id: a.id, addOn: a.addOn, reason: a.reason, source: a.source }),
        );
        return { kind: "grant" as const, ...r };
      }
      const r = await api.endAcademyAddOn(
        withIdempotencyKey({ id: a.id, addOn: a.addOn, reason: a.reason, at: a.at }),
      );
      return { kind: "end" as const, ...r };
    },
    onSuccess: (_r, a) => refresh(qc, opsWriteRefreshes("addOn", a.id)),
  });
};

/**
 * Every operator action on one academy (trial, plan, credit, owner email, access request,
 * flag, note): a fresh idempotency key per intent, then the academy page and lists refetch.
 */
export type OperatorTenantAction =
  /** ACA-2446: `origin: "assistant"` when confirmed on an Ops assistant card (trial, plan, note). */
  | { kind: "trial"; id: string; reason: string; days: number; origin?: OperatorActionOrigin }
  | { kind: "plan"; id: string; reason: string; plan: string; origin?: OperatorActionOrigin }
  /** L13: set (a catalogue key) or clear (null) the founding offer before the first checkout. */
  | { kind: "foundingOffer"; id: string; reason: string; offer: string | null }
  /** ACA-2492: excuse the academy from the add-on stacking comparison for 1–365 days, or clear (null). */
  | { kind: "stackingException"; id: string; reason: string; days: number | null }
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
  | { kind: "note"; id: string; body: string; origin?: OperatorActionOrigin };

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
            ...(a.origin ? { origin: a.origin } : {}),
          });
        case "foundingOffer":
          return api.setAcademyFoundingOffer({
            idempotencyKey,
            id: a.id,
            reason: a.reason,
            offer: a.offer,
          });
        case "stackingException":
          return api.setAcademyStackingException({
            idempotencyKey,
            id: a.id,
            reason: a.reason,
            days: a.days,
          });
        case "plan":
          return api.changeAcademyPlan({
            idempotencyKey,
            id: a.id,
            reason: a.reason,
            plan: a.plan,
            ...(a.origin ? { origin: a.origin } : {}),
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
          return api.addOperatorNote({
            idempotencyKey,
            id: a.id,
            body: a.body,
            ...(a.origin ? { origin: a.origin } : {}),
          });
      }
    },
    onSuccess: (_r, a) => refresh(qc, opsWriteRefreshes("tenantAction", a.id)),
  });
};

/**
 * An academy's open safeguarding-lead confirmation requests, for Ops (ACA-2885 s2). Never kept
 * across mounts: who may confirm changes with the academy's owners.
 */
export const useOperatorSafeguardingLeadConfirmations = (id: string | null) => {
  const api = useApi();
  return useQuery({
    queryKey: supportKeys.operatorSafeguardingLead(id ?? ""),
    queryFn: () => api.operatorSafeguardingLeadConfirmations(id ?? ""),
    enabled: !!id,
    staleTime: 0,
    gcTime: 0,
  });
};

/**
 * Academorix Ops confirms a waiting safeguarding-lead change in a one-owner academy (ACA-2885 s2):
 * a reason, one idempotency key per intent (the step-up dialog re-sends the same request). The
 * academy's list and page refetch.
 */
export const useConfirmOperatorSafeguardingLead = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (i: { tenantId: string; confirmationId: string; reason: string }) =>
      api.confirmOperatorSafeguardingLead({
        idempotencyKey: newIdempotencyKey(),
        confirmationId: i.confirmationId,
        reason: i.reason,
      }),
    onSuccess: (_r, i) =>
      Promise.all([
        qc.invalidateQueries({ queryKey: supportKeys.operatorSafeguardingLead(i.tenantId) }),
        qc.invalidateQueries({ queryKey: supportKeys.operatorTenant(i.tenantId) }),
      ]),
  });
};

/**
 * The safeguarding rota's delivery health for Ops Health (ACA-2960): a yes / no, the reasons and
 * counts only. Never kept across mounts: it answers how things are now.
 */
export const useOperatorDslRotaHealth = () => {
  const api = useApi();
  return useQuery({
    queryKey: supportKeys.operatorDslRotaHealth,
    queryFn: () => api.operatorDslRotaHealth(),
    staleTime: 0,
    gcTime: 0,
  });
};

/**
 * Clears the safeguarding-routing dead-letter count after the replay (ACA-2960): a reason, one
 * idempotency key per intent (the step-up dialog re-sends the same request). The health refetches.
 */
export const useClearOperatorDslRotaDeadLetters = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (i: { reason: string }) =>
      api.clearOperatorDslRotaDeadLetters({
        idempotencyKey: newIdempotencyKey(),
        reason: i.reason,
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: supportKeys.operatorDslRotaHealth }),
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

/** The operator trail's query key root (react/ops-console.tsx): session starts and exports land there. */
const OPS_TRAIL_KEY = ["opsTrail"] as const;

/**
 * ACA-2638: the support sessions of the last 30 days (Active / Ended / Expired), refreshed every
 * 30 seconds like the open grants so a session ending shows without a reload.
 */
export const useOperatorSessions = (opts: { enabled?: boolean } = {}) => {
  const api = useApi();
  return useQuery({
    queryKey: supportKeys.operatorSessions,
    queryFn: () => api.operatorSessions(),
    staleTime: 0,
    refetchInterval: 30_000,
    enabled: opts.enabled ?? true,
  });
};

/**
 * ACA-2638: one session and the pages opened in it ("What the academy sees"). Paths can carry
 * record ids, so the answer is not kept after the preview closes.
 */
export const useOperatorSession = (id: string | null) => {
  const api = useApi();
  return useQuery({
    queryKey: supportKeys.operatorSession(id ?? ""),
    queryFn: () => api.operatorSession(id as string),
    enabled: !!id,
    staleTime: 0,
    gcTime: 0,
    refetchInterval: 30_000,
  });
};

/** ACA-2638: start a session from Ops under an open grant (length + reason). */
export const useStartOperatorSession = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (i: { grantId: string; minutes: OpsSessionMinutes; reason: string }) =>
      api.startOperatorSession({ ...i, idempotencyKey: newIdempotencyKey() }),
    onSuccess: () =>
      refresh(qc, [supportKeys.operatorSessions, supportKeys.operatorGrants, OPS_TRAIL_KEY]),
  });
};

/** ACA-2638: continue your own open session in the console (the token stays in that tab). */
export const useResumeSupportSession = () => {
  const api = useApi();
  return useMutation({ mutationFn: (id: string) => api.resumeSupportSession(id) });
};

/** ACA-2638: the session log as CSV (the operator trail records the count). */
export const useExportOperatorSessions = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.exportOperatorSessions(),
    onSuccess: () => refresh(qc, [OPS_TRAIL_KEY]),
  });
};
