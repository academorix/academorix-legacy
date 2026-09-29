import type { AnnouncementAudience } from "@academorix/domain";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { AcademorixClient } from "../client";
import { newIdempotencyKey } from "../idempotency";
import type { DeliveryLogQuery, NotificationQuery } from "../notifications";
import { useApi } from "./api-context";

/*
 * Notification center hooks. Every key sits under "notifications" (the user's inbox and
 * preferences) or "admin" (console reads), so a write refreshes exactly what it touches.
 */

export const notificationKeys = {
  inbox: (q?: NotificationQuery) => ["notifications", "inbox", q ?? {}] as const,
  counts: ["notifications", "counts"] as const,
  preferences: ["notifications", "preferences"] as const,
  adminSettings: ["admin", "notifications", "settings"] as const,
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

// --- writes ------------------------------------------------------------------
type Arg<K extends keyof AcademorixClient> = AcademorixClient[K] extends (a: infer A) => unknown
  ? A
  : never;
type WithoutKey<T> = Omit<T, "idempotencyKey"> & { idempotencyKey?: string };
type Result<K extends keyof AcademorixClient> = Awaited<
  ReturnType<Extract<AcademorixClient[K], (...a: never[]) => unknown>>
>;

function useNotificationWrite<K extends keyof AcademorixClient>(method: K, roots: string[]) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation<Result<K>, Error, WithoutKey<Arg<K>>>({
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

export const useMarkNotifications = () =>
  useNotificationWrite("markNotifications", ["notifications"]);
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
