import type { AnnouncementAudience, BackgroundJobKind, Id, Notification } from "@academorix/domain";
import { useEffect, useRef } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { AcademorixClient } from "../client";
import type {
  DeliveryLogQuery,
  EmailBrandingTemplate,
  NotificationCounts,
  NotificationQuery,
} from "../notifications";
import { endpointKeys } from "../generated/query-keys";
import {
  useEmailBrandingPreviewFor,
  useNotificationTemplateCopyFor,
} from "../generated/hooks/notifications";
import { useApi } from "./api-context";
import { useIdempotentWrite } from "./idempotent-write";
import { countsAfterRead, markReadInInbox } from "./notifications-optimistic";
import { optimisticUpdate } from "./optimistic";

/*
 * Notification center hooks. Every key sits under "notifications" (the user's inbox and
 * preferences, and the console's reads), so a write refreshes exactly what it touches.
 *
 * Generated (ACA-183): the inbox, counts, preferences and the console's reads (settings, audience
 * options, delivery log, template copy, email preview) and nine writes come from
 * `generated/hooks/notifications.ts` (`pnpm gen:hooks`; resource "notifications" in
 * services/endpoints.json, the "notifications" domain of hooks.config.json). Every read is keyed
 * ["notifications", <name>, params] (the console's reads used to sit under "admin", whose writes
 * refresh the dashboards, not these), and a write refreshes "notifications". This file keeps the
 * names and arguments screens import.
 *
 * Stays here, with its reason:
 *   - `useMarkNotifications`: answers at once (inbox rows and the badge) and restores them on a failure.
 *   - `useBackgroundJobs`, `useJob`, `useFollowJobs`: the poll is decided from the answer (2 s while
 *     a job runs) and a finished job refreshes what it made.
 *   - `useJobFileDownload`: a signed link asked on press, a read taken as a mutation.
 *   - `useAudiencePreview`: a POST read (the audience is the body), which the registry counts as a write.
 *   - `useSendEmailBrandingTest`: a write that changes nothing on screen, so it declares no
 *     invalidation.
 */

export {
  useActOnNotificationMutation as useActOnNotification,
  useAdminAudienceOptions,
  useAdminDeliveryLog,
  useAdminNotificationSettings,
  useDiscardBackgroundJobMutation as useDiscardBackgroundJob,
  useNotificationCounts,
  useNotificationPreferences,
  useNotifications,
  useRegisterPushDeviceMutation as useRegisterPushDevice,
  useRetryBackgroundJobMutation as useRetryBackgroundJob,
  useRetryDeliveryMutation as useRetryDelivery,
  useSaveNotificationTemplateCopyMutation as useSaveNotificationTemplateCopy,
  useSendAnnouncementMutation as useSendAnnouncement,
  useTestNotificationChannelMutation as useTestNotificationChannel,
  useUpdateNotificationDefaultsMutation as useUpdateNotificationDefaults,
  useUpdateNotificationPreferencesMutation as useUpdateNotificationPreferences,
} from "../generated/hooks/notifications";

/** Backlog 2.47: the academy's wording for one notification in one language; null key = idle. */
export const useNotificationTemplateCopy = (key: string | null, locale: string) =>
  useNotificationTemplateCopyFor(key === null ? null : { key, locale });

/** #65: one sample email in the academy's own frame ("" locale = the academy's language). */
export const useEmailBrandingPreview = (template: EmailBrandingTemplate, locale = "") =>
  useEmailBrandingPreviewFor({ template, ...(locale ? { locale } : {}) });

export const notificationKeys = {
  /** Everything of the member's own: inbox, counts, jobs, preferences. */
  all: ["notifications"] as const,
  inbox: (q?: NotificationQuery) => endpointKeys.notifications.notifications(q ?? {}),
  counts: endpointKeys.notifications.notificationCounts(),
  jobs: ["notifications", "jobs"] as const,
  preferences: endpointKeys.notifications.notificationPreferences(),
  adminSettings: endpointKeys.notifications.adminNotificationSettings(),
  audienceOptions: endpointKeys.notifications.adminAudienceOptions(),
  audiencePreview: (a: AnnouncementAudience) =>
    ["admin", "notifications", "audiencePreview", a] as const,
  deliveryLog: (q?: DeliveryLogQuery) => endpointKeys.notifications.adminDeliveryLog(q ?? {}),
  templateCopy: (key: string, locale: string) =>
    endpointKeys.notifications.notificationTemplateCopyFor({ key, locale }),
  emailBrandingPreview: (template: string, locale: string) =>
    endpointKeys.notifications.emailBrandingPreviewFor({
      template,
      ...(locale ? { locale } : {}),
    }),
};
/**
 * The caller's background jobs (rows 20.3 / 20.14) for the bell's "Running" group: polls every
 * 2 s while one runs, every minute otherwise. When a job finishes, the inbox, the sample state
 * and the console's lists refresh (what the job made shows up everywhere); a finished import or
 * export refreshes every open read (its rows can land on any list: athletes, teams, invoices …).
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
  const running = useRef<ReadonlyMap<string, BackgroundJobKind>>(new Map());
  const items = q.data?.items;
  useEffect(() => {
    if (!items) return;
    const now = new Map(
      items.filter((j) => j.status === "running").map((j) => [j.id, j.kind] as const),
    );
    const finished = [...running.current].filter(([id]) => !now.has(id)).map(([, kind]) => kind);
    running.current = now;
    if (!finished.length) return;
    // An import's rows (or an export's side effect, e.g. a pay run moving to exported) can show on
    // any open page: refresh every active read.
    if (finished.some((k) => k === "import" || k === "export")) {
      void qc.invalidateQueries({ refetchType: "active" });
      return;
    }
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
/**
 * Row 20.14: what an import / export hook calls once the server took the work — the jobs poll
 * and the inbox refetch now, so the bell's "Running" group shows the job at once (and a small
 * import that already finished shows its notification).
 */
export const useFollowJobs = () => {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: notificationKeys.all });
};
/**
 * The file a finished export made (row 20.14): a freshly signed GET URL (5 minutes), asked on
 * press — only the member who started the export can read it, and it is kept one day. A read,
 * so no idempotency key; `failed_precondition` while the virus check still runs.
 */
export const useJobFileDownload = () => {
  const api = useApi();
  return useMutation({ mutationFn: (fileId: string) => api.downloadUrl(fileId as Id<"file">) });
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

// --- writes ------------------------------------------------------------------
type Arg<K extends keyof AcademorixClient> = AcademorixClient[K] extends (a: infer A) => unknown
  ? A
  : never;
type WithoutKey<T> = Omit<T, "idempotencyKey"> & { idempotencyKey?: string };

/** A notification write: the optimistic patch (if any) rides along; the refresh is the authority. */
function useNotificationWrite<K extends keyof AcademorixClient>(
  method: K,
  roots: string[],
  optimistic?: ReturnType<typeof optimisticUpdate<WithoutKey<Arg<K>>>>,
) {
  return useIdempotentWrite(method, { roots, ...(optimistic ? { options: optimistic } : {}) });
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
/** #65: the sample email to the caller's own address; nothing on screen changes. */
export const useSendEmailBrandingTest = () => useNotificationWrite("sendEmailBrandingTest", []);
