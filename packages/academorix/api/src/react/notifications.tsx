import type { AnnouncementAudience, Notification } from "@academorix/domain";
import { useEffect, useRef } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { AcademorixClient } from "../client";
import { newIdempotencyKey } from "../idempotency";
import type {
  DeliveryLogQuery,
  EmailBrandingTemplate,
  NotificationCounts,
  NotificationQuery,
} from "../notifications";
import { useApi } from "./api-context";
import { countsAfterRead, markReadInInbox } from "./notifications-optimistic";
import { optimisticUpdate, type OptimisticContext } from "./optimistic";

/*
 * Notification center hooks. Every key sits under "notifications" (the user's inbox and
 * preferences) or "admin" (console reads), so a write refreshes exactly what it touches.
 */

export const notificationKeys = {
  inbox: (q?: NotificationQuery) => ["notifications", "inbox", q ?? {}] as const,
  counts: ["notifications", "counts"] as const,
  jobs: ["notifications", "jobs"] as const,
  preferences: ["notifications", "preferences"] as const,
  adminSettings: ["admin", "notifications", "settings"] as const,
  audienceOptions: ["admin", "notifications", "audienceOptions"] as const,
  audiencePreview: (a: AnnouncementAudience) =>
    ["admin", "notifications", "audiencePreview", a] as const,
  deliveryLog: (q?: DeliveryLogQuery) =>
    ["admin", "notifications", "deliveryLog", q ?? {}] as const,
  templateCopy: (key: string, locale: string) =>
    ["admin", "notifications", "templateCopy", key, locale] as const,
  emailBrandingPreview: (template: string, locale: string) =>
    ["admin", "notifications", "emailBrandingPreview", template, locale] as const,
};

// --- reads -------------------------------------------------------------------
export const useNotifications = (q?: NotificationQuery) => {
  const api = useApi();
  return useQuery({
    queryKey: notificationKeys.inbox(q),
    queryFn: () => api.notifications(q),
    placeholderData: keepPreviousData,
  });
};
/** Header bell badge. Polls every minute while mounted (push will replace this). */
export const useNotificationCounts = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: notificationKeys.counts,
    queryFn: () => api.notificationCounts(),
    enabled,
    refetchInterval: 60_000,
  });
};
/**
 * The caller's background jobs (rows 20.3 / 20.14) for the bell's "Running" group: polls every
 * 2 s while one runs, every minute otherwise. When a job finishes, the inbox, the sample state
 * and the console's lists refresh (what the job made shows up everywhere).
 */
export const useBackgroundJobs = (enabled = true) => {
  const api = useApi();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: notificationKeys.jobs,
    queryFn: () => api.backgroundJobs(),
    enabled,
    refetchInterval: (query) =>
      query.state.data?.items.some((j) => j.status === "running") ? 2_000 : 60_000,
  });
  const running = useRef<ReadonlySet<string>>(new Set());
  const items = q.data?.items;
  useEffect(() => {
    if (!items) return;
    const now = new Set(items.filter((j) => j.status === "running").map((j) => j.id));
    const finished = [...running.current].some((id) => !now.has(id));
    running.current = now;
    if (!finished) return;
    void qc.invalidateQueries({ queryKey: ["notifications", "inbox"] });
    void qc.invalidateQueries({ queryKey: notificationKeys.counts });
    void qc.invalidateQueries({ queryKey: ["onboarding"] });
    void qc.invalidateQueries({ queryKey: ["admin"] });
  }, [items, qc]);
  return q;
};
/** One job by id (#26): its row from the shared jobs poll; undefined until the list has it. */
export const useJob = (jobId: string | null) => {
  const q = useBackgroundJobs(jobId !== null);
  return { ...q, job: jobId ? q.data?.items.find((j) => j.id === jobId) : undefined };
};
export const useNotificationPreferences = () => {
  const api = useApi();
  return useQuery({
    queryKey: notificationKeys.preferences,
    queryFn: () => api.notificationPreferences(),
  });
};
export const useAdminNotificationSettings = () => {
  const api = useApi();
  return useQuery({
    queryKey: notificationKeys.adminSettings,
    queryFn: () => api.adminNotificationSettings(),
  });
};
/** Backlog 2.47: the academy's wording for one notification in one language; null key = idle. */
export const useNotificationTemplateCopy = (key: string | null, locale: string) => {
  const api = useApi();
  return useQuery({
    queryKey: notificationKeys.templateCopy(key ?? "", locale),
    queryFn: () => api.notificationTemplateCopy({ key: key!, locale }),
    enabled: key !== null,
  });
};
/** #65: one sample email in the academy's own frame ("" locale = the academy's language). */
export const useEmailBrandingPreview = (template: EmailBrandingTemplate, locale = "") => {
  const api = useApi();
  return useQuery({
    queryKey: notificationKeys.emailBrandingPreview(template, locale),
    queryFn: () => api.emailBrandingPreview({ template, ...(locale ? { locale } : {}) }),
    placeholderData: keepPreviousData,
  });
};
export const useAdminAudienceOptions = () => {
  const api = useApi();
  return useQuery({
    queryKey: notificationKeys.audienceOptions,
    queryFn: () => api.adminAudienceOptions(),
    staleTime: 5 * 60_000,
  });
};
/** Live recipient count for the audience picker; pass `null` until the step is reached. */
export const useAudiencePreview = (a: AnnouncementAudience | null) => {
  const api = useApi();
  return useQuery({
    queryKey: notificationKeys.audiencePreview(a ?? { scopeIds: [], teamIds: [], personas: [] }),
    queryFn: () => api.previewAudience(a!),
    enabled: a !== null,
    placeholderData: keepPreviousData,
  });
};
export const useAdminDeliveryLog = (q?: DeliveryLogQuery) => {
  const api = useApi();
  return useQuery({
    queryKey: notificationKeys.deliveryLog(q),
    queryFn: () => api.adminDeliveryLog(q),
    placeholderData: keepPreviousData,
  });
};

// --- writes ------------------------------------------------------------------
type Arg<K extends keyof AcademorixClient> = AcademorixClient[K] extends (a: infer A) => unknown
  ? A
  : never;
type WithoutKey<T> = Omit<T, "idempotencyKey"> & { idempotencyKey?: string };
type Result<K extends keyof AcademorixClient> = Awaited<
  ReturnType<Extract<AcademorixClient[K], (...a: never[]) => unknown>>
>;

function useNotificationWrite<K extends keyof AcademorixClient>(
  method: K,
  roots: string[],
  optimistic?: ReturnType<typeof optimisticUpdate<WithoutKey<Arg<K>>>>,
) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation<Result<K>, Error, WithoutKey<Arg<K>>, OptimisticContext>({
    ...optimistic,
    mutationFn: (input) => {
      const full = {
        ...input,
        idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
      } as Arg<K>;
      return (api[method] as (a: Arg<K>) => Promise<Result<K>>)(full);
    },
    onSettled: () => Promise.all(roots.map((r) => qc.invalidateQueries({ queryKey: [r] }))),
  });
}

/**
 * Marking read answers at once (inbox rows + bell badge); anything else waits for the server.
 * The settle refetch stays the authority, and a failure restores what was on screen.
 */
export const useMarkNotifications = () => {
  const qc = useQueryClient();
  return useNotificationWrite(
    "markNotifications",
    ["notifications"],
    optimisticUpdate(qc, [["notifications"]], (input: WithoutKey<Arg<"markNotifications">>) => {
      if (input.action !== "read" || input.ids === "all") return false;
      const ids = new Set(input.ids);
      const readAt = new Date().toISOString();
      const seen = new Map<string, Notification>();
      qc.setQueriesData({ queryKey: ["notifications", "inbox"] }, (d) => {
        if (!d) return d;
        const r = markReadInInbox(d, ids, readAt);
        for (const n of r.newlyRead) seen.set(n.id, n);
        return r.data;
      });
      qc.setQueryData<NotificationCounts>(notificationKeys.counts, (c) =>
        c ? countsAfterRead(c, [...seen.values()]) : c,
      );
    }),
  );
};
/** RSVP answers also refresh schedule reads. */
export const useActOnNotification = () =>
  useNotificationWrite("actOnNotification", ["notifications", "events", "event", "family"]);
export const useUpdateNotificationPreferences = () =>
  useNotificationWrite("updateNotificationPreferences", ["notifications"]);
export const useRegisterPushDevice = () =>
  useNotificationWrite("registerPushDevice", ["notifications"]);
export const useUpdateNotificationDefaults = () =>
  useNotificationWrite("updateNotificationDefaults", ["admin"]);
/** Sends land in announcements lists, the delivery log and (for staff recipients) the inbox. */
export const useSendAnnouncement = () =>
  useNotificationWrite("sendAnnouncement", ["admin", "notifications", "announcements"]);
export const useRetryDelivery = () => useNotificationWrite("retryDelivery", ["admin"]);
/** An in-app test lands in the caller's own inbox. */
export const useTestNotificationChannel = () =>
  useNotificationWrite("testNotificationChannel", ["notifications"]);
/** #65: the sample email to the caller's own address; nothing on screen changes. */
export const useSendEmailBrandingTest = () => useNotificationWrite("sendEmailBrandingTest", []);
export const useSaveNotificationTemplateCopy = () =>
  useNotificationWrite("saveNotificationTemplateCopy", ["admin"]);
