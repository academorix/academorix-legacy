import type { AnnouncementAudience, BackgroundJobKind, Id, Notification } from "@academorix/domain";
import { useEffect, useRef } from "react";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
} from "@tanstack/react-query";

import type { AcademorixClient } from "../../client";
import {
  useActOnNotificationMutation,
  useRegisterPushDeviceMutation,
  useRetryBackgroundJobMutation,
  useRetryDeliveryMutation,
  useSaveNotificationTemplateCopyMutation,
  useSendAnnouncementMutation,
  useTestNotificationChannelMutation,
  useUpdateNotificationDefaultsMutation,
  useUpdateNotificationPreferencesMutation,
} from "../../generated/hooks/notifications";
import { newIdempotencyKey } from "../../idempotency";
import type {
  DeliveryLogQuery,
  EmailBrandingTemplate,
  NotificationCounts,
  NotificationQuery,
} from "../../notifications";
import { useApi } from "../api-context";
import { countsAfterRead, markReadInInbox } from "../notifications-optimistic";
import { optimisticUpdate, type OptimisticContext } from "../optimistic";

/*
 * Notification center hooks. Every key sits under "notifications" (the user's inbox and
 * preferences) or "admin" (console reads), so a write refreshes exactly what it touches.
 *
 * Generated (F15): the inbox, preferences and three admin reads and nine of the writes come from
 * `generated/hooks/notifications.ts` (`pnpm gen:hooks`); the file next to this one
 * (`../notifications.tsx`) re-exports the reads under the names screens import. What stays here is
 * hand-written and moved unchanged:
 *   - `useNotificationCounts` and `useMarkNotifications`: the optimistic "mark as read" writes the badge
 *     with `setQueryData` on the exact key `["notifications", "counts"]`; a generated read keys the
 *     counts `["notifications", "counts", {}]`, so the badge would no longer move at once. They stay
 *     together until the optimistic code writes by prefix;
 *   - the jobs poll (`useBackgroundJobs`, `useJob`, `useFollowJobs`), which refreshes other roots when a
 *     job finishes, and `useJobFileDownload` (a signed URL on press);
 *   - the reads with positional arguments or a null idle state (`useNotificationTemplateCopy`,
 *     `useEmailBrandingPreview`, `useAudiencePreview`, a POST that only reads);
 *   - `useSendEmailBrandingTest`, which refreshes nothing (a registry write declares at least one root);
 *   - `notificationKeys`, a public helper the live-refresh map and other hooks use. Three of its admin
 *     keys (`adminSettings`, `audienceOptions`, `deliveryLog`) describe the old hand-written reads: the
 *     generated reads now sit at `["admin", "notificationSettings" | "audienceOptions" | "deliveryLog", ...]`.
 *     Nothing builds a query from those three; refresh by the `["admin"]` root.
 * The nine generated writes are wrapped here so their result type stays what it was (the old shared
 * helper typed the mutation context as `OptimisticContext`; these writes never set one).
 */

export const notificationKeys = {
  /** Everything of the member's own: inbox, counts, jobs, preferences. */
  all: ["notifications"] as const,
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
 * Row 20.14: what an import / export hook calls once the server took the work - the jobs poll
 * and the inbox refetch now, so the bell's "Running" group shows the job at once (and a small
 * import that already finished shows its notification).
 */
export const useFollowJobs = () => {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: notificationKeys.all });
};
/**
 * The file a finished export made (row 20.14): a freshly signed GET URL (5 minutes), asked on
 * press - only the member who started the export can read it, and it is kept one day. A read,
 * so no idempotency key; `failed_precondition` while the virus check still runs.
 */
export const useJobFileDownload = () => {
  const api = useApi();
  return useMutation({ mutationFn: (fileId: string) => api.downloadUrl(fileId as Id<"file">) });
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
 * A generated write keeps the result type the shared helper gave it: the mutation context is typed
 * `OptimisticContext`, which only `useMarkNotifications` ever sets.
 */
function keepContextType<O, E, V>(
  mutation: UseMutationResult<O, E, V, unknown>,
): UseMutationResult<O, E, V, OptimisticContext> {
  return mutation as UseMutationResult<O, E, V, OptimisticContext>;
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
/**
 * "Try again" on a failed queued job (V2): the server runs it from its last checkpoint and the
 * jobs poll (and the live feed) follow the new attempt.
 */
export const useRetryBackgroundJob = () => keepContextType(useRetryBackgroundJobMutation());
/** RSVP answers also refresh schedule reads. */
export const useActOnNotification = () => keepContextType(useActOnNotificationMutation());
export const useUpdateNotificationPreferences = () =>
  keepContextType(useUpdateNotificationPreferencesMutation());
export const useRegisterPushDevice = () => keepContextType(useRegisterPushDeviceMutation());
export const useUpdateNotificationDefaults = () =>
  keepContextType(useUpdateNotificationDefaultsMutation());
/** Sends land in announcements lists, the delivery log and (for staff recipients) the inbox. */
export const useSendAnnouncement = () => keepContextType(useSendAnnouncementMutation());
export const useRetryDelivery = () => keepContextType(useRetryDeliveryMutation());
/** An in-app test lands in the caller's own inbox. */
export const useTestNotificationChannel = () =>
  keepContextType(useTestNotificationChannelMutation());
/** #65: the sample email to the caller's own address; nothing on screen changes. */
export const useSendEmailBrandingTest = () => useNotificationWrite("sendEmailBrandingTest", []);
export const useSaveNotificationTemplateCopy = () =>
  keepContextType(useSaveNotificationTemplateCopyMutation());
