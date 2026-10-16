import type { AnnouncementAudience, Notification } from "@academorix/domain";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { AcademorixClient } from "../client";
import { newIdempotencyKey } from "../idempotency";
import type { DeliveryLogQuery, NotificationCounts, NotificationQuery } from "../notifications";
import { useApi } from "./api-context";
import { countsAfterRead, markReadInInbox } from "./notifications-optimistic";

/*
 * Notification center hooks. Every key sits under "notifications" (the user's inbox and
 * preferences) or "admin" (console reads), so a write refreshes exactly what it touches.
 */

export const notificationKeys = {
  inbox: (q?: NotificationQuery) => ["notifications", "inbox", q ?? {}] as const,
  counts: ["notifications", "counts"] as const,
  preferences: ["notifications", "preferences"] as const,
  adminSettings: ["admin", "notifications", "settings"] as const,
  adminTemplates: ["admin", "notifications", "templates"] as const,
  templateOverrides: (key: string) =>
    ["admin", "notifications", "templates", key, "overrides"] as const,
  audienceOptions: ["admin", "notifications", "audienceOptions"] as const,
  audiencePreview: (a: AnnouncementAudience) =>
    ["admin", "notifications", "audiencePreview", a] as const,
  deliveryLog: (q?: DeliveryLogQuery) =>
    ["admin", "notifications", "deliveryLog", q ?? {}] as const,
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

/**
 * Load all templates (exhaustively pages up to 20 pages / 2000 items)
 * for local search/filter/sort in the console table. The first page
 * is fetched normally; remaining pages load in the background.
 */
export const useAdminTemplates = () => {
  const api = useApi();
  return useQuery({
    queryKey: notificationKeys.adminTemplates,
    queryFn: async () => {
      const allItems: ReturnType<typeof api.adminNotificationTemplates> extends Promise<{
        items: readonly (infer T)[];
      }>
        ? T[]
        : never = [];
      let cursor: string | undefined;
      let pageCount = 0;
      const maxPages = 20;
      const limit = 100;
      // Fetch pages until exhausted or cap reached
      while (pageCount < maxPages) {
        const page = await api.adminNotificationTemplates({ cursor, limit });
        allItems.push(...page.items);
        pageCount++;
        if (!page.nextCursor) break;
        cursor = page.nextCursor;
      }
      return { items: allItems };
    },
    staleTime: 30_000,
  });
};

export const useTemplateOverrides = (key: string) => {
  const api = useApi();
  return useQuery({
    queryKey: notificationKeys.templateOverrides(key),
    queryFn: () => api.templateOverrides(key),
    enabled: !!key,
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

function useNotificationWrite<K extends keyof AcademorixClient, C = undefined>(
  method: K,
  roots: string[],
  optimistic?: {
    onMutate: (input: WithoutKey<Arg<K>>) => Promise<C | undefined>;
    onError: (error: Error, input: WithoutKey<Arg<K>>, ctx: C | undefined) => void;
  },
) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation<Result<K>, Error, WithoutKey<Arg<K>>, C | undefined>({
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
  const write = useNotificationWrite("markNotifications", ["notifications"], {
    onMutate: async (input) => {
      if (input.action !== "read" || input.ids === "all") return undefined;
      await qc.cancelQueries({ queryKey: ["notifications"] });
      const before = qc.getQueriesData({ queryKey: ["notifications"] });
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
      return { before };
    },
    onError: (_e, _i, ctx) => {
      for (const [key, data] of ctx?.before ?? []) qc.setQueryData(key, data);
    },
  });
  return write;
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
/** Messages only the caller; nothing to refresh. */
export const useSendChannelTest = () => useNotificationWrite("sendChannelTest", []);
export const useRetryDelivery = () => useNotificationWrite("retryDelivery", ["admin"]);

// --- template overrides (writes) ---------------------------------------------
export const useSaveTemplateOverride = () =>
  useNotificationWrite("saveTemplateOverride", ["admin", "notifications", "templates"]);
export const usePublishTemplateOverride = () =>
  useNotificationWrite("publishTemplateOverride", ["admin", "notifications", "templates"]);
export const useRevertTemplateOverride = () =>
  useNotificationWrite("revertTemplateOverride", ["admin", "notifications", "templates"]);

/** Preview is a mutation (input → output), but does not invalidate queries. */
export const usePreviewTemplate = () => {
  const api = useApi();
  return useMutation({
    mutationFn: (input: {
      key: string;
      locale: "en" | "ar" | "ru";
      title?: string | null;
      body?: string;
    }) => api.previewTemplate(input),
  });
};
