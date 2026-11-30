import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { withIdempotencyKey } from "../endpoint-registry";
import { newIdempotencyKey } from "../idempotency";
import type {
  CountryReviewAction,
  OperatorActionOrigin,
  OperatorChangeQuery,
  SupportApi,
  SupportTicketInput,
  SupportTicketStatus,
} from "../support";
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
  apiKeyRequests: (keyId: string) => ["support", "api-key-requests", keyId] as const,
  routing: ["support", "routing"] as const,
  intercom: (locale?: string) => ["support", "intercom", locale ?? ""] as const,
  chat: () => ["support", "chat"] as const,
  operatorTenants: ["support", "operator", "tenants"] as const,
  operatorSubscriptions: ["support", "operator", "subscriptions"] as const,
  operatorGrowth: ["support", "operator", "growth"] as const,
  operatorPayments: ["support", "operator", "payments"] as const,
  operatorGrants: ["support", "operator", "grants"] as const,
  operatorTenant: (id: string) => ["support", "operator", "tenant", id] as const,
  operatorTenantPayments: (id: string) => ["support", "operator", "tenant-payments", id] as const,
  operatorTenantAddOns: (id: string) => ["support", "operator", "tenant-add-ons", id] as const,
  operatorSafeguardingLead: (id: string) =>
    ["support", "operator", "safeguarding-lead", id] as const,
  operatorLeads: ["support", "operator", "leads"] as const,
  operatorFlags: ["support", "operator", "flags"] as const,
  operatorAnnouncement: ["support", "operator", "announcement"] as const,
  operatorHealth: ["support", "operator", "health"] as const,
  operatorChangeHistory: ["support", "operator", "change-history"] as const,
  operatorUserFlags: (userId: string) => ["support", "operator", "user-flags", userId] as const,
  operatorHealthHistory: (days: number) =>
    ["support", "operator", "health", "history", days] as const,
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

/** The academy's Support Grants; `enabled` false for people who may not read them (no request). */
export const useSupportGrants = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: supportKeys.grants,
    queryFn: () => api.supportGrants(),
    staleTime: 0,
    enabled,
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

/**
 * Send the file support asked for (ACA-949): `fileId` is the caller's own `support_file` upload
 * (FileDropzone, a private slot through a single-use signed URL). Refreshes the ticket.
 */
export const useSendRequestedFile = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; requestId: string; fileId: string }) =>
      api.sendRequestedFile({ ...input, idempotencyKey: newIdempotencyKey() }),
    onSuccess: (_r, input) => ticketChanged(qc, input.id),
  });
};

/**
 * One API key's request log, page by page, and its meter (ACA-949; owners / admins). Read fresh:
 * the meter moves with every request the key makes.
 */
export const useApiKeyRequests = (keyId: string | null) => {
  const api = useApi();
  return useInfiniteQuery({
    queryKey: supportKeys.apiKeyRequests(keyId ?? ""),
    queryFn: ({ pageParam }) =>
      api.apiKeyRequests({ keyId: keyId!, ...(pageParam ? { cursor: pageParam } : {}) }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    enabled: !!keyId,
    staleTime: 0,
  });
};

/** Premium support routing for the caller's academy (ACA-949): the support centre shows it. */
export const useSupportRouting = (opts: { enabled?: boolean } = {}) => {
  const api = useApi();
  return useQuery({
    queryKey: supportKeys.routing,
    queryFn: () => api.supportRouting(),
    staleTime: 5 * 60_000,
    enabled: opts.enabled ?? true,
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

/**
 * Which support chat runs (`support.chat.provider`: none / intercom). Intercom's identity stays
 * `useIntercomIdentity` (asked only while the provider is "intercom").
 */
export const useSupportChatIdentity = (opts: { enabled?: boolean } = {}) => {
  const api = useApi();
  return useQuery({
    queryKey: supportKeys.chat(),
    queryFn: () => api.supportChatIdentity(),
    staleTime: 10 * 60_000,
    retry: false,
    enabled: opts.enabled ?? true,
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
export function opsWriteRefreshes(write: OpsWrite, tenantId = ""): readonly (readonly string[])[] {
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

const refresh = (qc: ReturnType<typeof useQueryClient>, keys: readonly (readonly string[])[]) =>
  Promise.all(keys.map((queryKey) => qc.invalidateQueries({ queryKey })));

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

export const useOperatorGrowth = (opts: { enabled?: boolean } = {}) => {
  const api = useApi();
  return useQuery({
    queryKey: supportKeys.operatorGrowth,
    queryFn: () => api.operatorGrowth(),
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

/** One academy's ops page (feedback #62). */
export const useOperatorTenant = (id: string | null) => {
  const api = useApi();
  return useQuery({
    queryKey: supportKeys.operatorTenant(id ?? ""),
    queryFn: () => api.operatorTenant(id!),
    enabled: !!id,
    staleTime: 0,
  });
};

/**
 * One academy's live Stripe balance and recent payouts (row 20.19). Every fetch is recorded in
 * the operator trail, so it runs only once the operator asks (`enabled`), never on focus or
 * reconnect, and is not kept after the page closes; `refetch()` is the explicit "refresh".
 */
export const useOperatorTenantPayments = (id: string | null, opts: { enabled?: boolean } = {}) => {
  const api = useApi();
  const qc = useQueryClient();
  return useQuery({
    queryKey: supportKeys.operatorTenantPayments(id ?? ""),
    queryFn: async () => {
      const r = await api.operatorTenantPayments(id!);
      // The read added a trail row: the academy page's trail is now out of date.
      void qc.invalidateQueries({ queryKey: supportKeys.operatorTenant(id!) });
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

export const useOperatorLeads = () => {
  const api = useApi();
  return useQuery({
    queryKey: supportKeys.operatorLeads,
    queryFn: () => api.operatorLeads(),
    staleTime: 60_000,
  });
};

export const useOperatorFlags = () => {
  const api = useApi();
  return useQuery({
    queryKey: supportKeys.operatorFlags,
    queryFn: () => api.operatorFlags(),
    staleTime: 0,
  });
};

export const useOperatorAnnouncement = () => {
  const api = useApi();
  return useQuery({
    queryKey: supportKeys.operatorAnnouncement,
    queryFn: () => api.operatorAnnouncement(),
    staleTime: 0,
  });
};

/** The ops dashboard's health history (I3): hourly samples, refreshed every 10 minutes. */
export const useOperatorHealthHistory = (days = 7) => {
  const api = useApi();
  return useQuery({
    queryKey: supportKeys.operatorHealthHistory(days),
    queryFn: () => api.operatorHealthHistory(days),
    staleTime: 5 * 60_000,
    refetchInterval: 10 * 60_000,
  });
};

export const useOperatorHealth = () => {
  const api = useApi();
  return useQuery({
    queryKey: supportKeys.operatorHealth,
    queryFn: () => api.operatorHealth(),
    staleTime: 0,
    refetchInterval: 60_000,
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
 * Resolve a billing-country review (row 20.17): clear the flag, re-quote on the billing
 * country's own price book, or correct the pinned billing country. One idempotency key per
 * intent; the subscriptions list, the academies list and the academy page refetch.
 */
export const useResolveCountryReview = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (i: {
      id: string;
      action: CountryReviewAction;
      country?: string;
      reason: string;
    }) => api.resolveCountryReview({ ...i, idempotencyKey: newIdempotencyKey() }),
    onSuccess: (_r, i) =>
      Promise.all([
        qc.invalidateQueries({ queryKey: supportKeys.operatorSubscriptions }),
        qc.invalidateQueries({ queryKey: supportKeys.operatorTenants }),
        qc.invalidateQueries({ queryKey: supportKeys.operatorTenant(i.id) }),
      ]),
  });
};

export const useSetGlobalFlag = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (i: {
      key: string;
      value: boolean | number | string | null;
      reason: string;
      /** An attestation flag switched on (ACA-2587): the statement version confirmed. */
      attestedVersion?: string;
    }) => api.setGlobalFlag(withIdempotencyKey(i)),
    onSuccess: () => refresh(qc, opsWriteRefreshes("globalFlag")),
  });
};

export const useSetAnnouncement = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (i: {
      state: "operational" | "maintenance";
      message: string | null;
      until: string | null;
      /** Why (10–500 characters): kept with the status history and the operator trail. */
      reason: string;
    }) => api.setAnnouncement({ ...i, idempotencyKey: newIdempotencyKey() }),
    onSuccess: () => refresh(qc, opsWriteRefreshes("announcement")),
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

/** One account's user-layer flag overrides (roster `platform_config`); runs once an id is given. */
export const useOperatorUserFlags = (userId: string | null) => {
  const api = useApi();
  return useQuery({
    queryKey: supportKeys.operatorUserFlags(userId ?? ""),
    queryFn: () => api.operatorUserFlags(userId!),
    enabled: !!userId,
    staleTime: 0,
    retry: false,
  });
};

export const useSetUserFlag = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (i: {
      userId: string;
      key: string;
      value: boolean | number | string | null;
      reason: string;
    }) => api.setUserFlag({ ...i, idempotencyKey: newIdempotencyKey() }),
    onSuccess: (_r, i) =>
      refresh(qc, [
        supportKeys.operatorUserFlags(i.userId),
        OPS_TRAIL,
        supportKeys.operatorChangeHistory,
      ]),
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
