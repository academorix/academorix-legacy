import { parseDisplayId, type RecordType } from "@academorix/domain";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import type {
  ActivityApi,
  ActivityComment,
  ActivityCommentAction,
  AppSurface,
  RecordRef,
} from "../platform/activity";
import { newIdempotencyKey } from "../core/idempotency";
import { useApi } from "./api-context";

/*
 * Record identity + Activity hooks (spec 056 §14, §16). Keys sit under "records" (display ids
 * never change once assigned: cached for the session) and "activity" (a record's thread; every
 * write refreshes it and the record's audit history).
 */

export const recordKeys = {
  ref: (publicId: string) => ["records", "ref", publicId] as const,
  qr: (publicId: string) => ["records", "qr", publicId] as const,
};
export const activityKeys = {
  thread: (type: RecordType, id: string) => ["activity", type, id] as const,
  mentionable: ["activity", "mentionable"] as const,
  mentionableOn: (type: RecordType, id: string) => ["activity", "mentionable", type, id] as const,
};

type RefLoader = (publicId: string) => Promise<RecordRef | null>;
const loaders = new WeakMap<Pick<ActivityApi, "recordRefs">, RefLoader>();

/**
 * One `PUT /records/refs` per tick for every display id asked for in it (chunks of 100): a list
 * page that renders a <DisplayId> per row makes one request, not one per row.
 */
export function recordRefLoader(api: Pick<ActivityApi, "recordRefs">): RefLoader {
  const known = loaders.get(api);
  if (known) return known;
  type Waiter = { resolve: (r: RecordRef | null) => void; reject: (e: unknown) => void };
  let pending = new Map<string, Waiter[]>();
  const flush = async () => {
    const batch = pending;
    pending = new Map();
    const ids = [...batch.keys()];
    for (let i = 0; i < ids.length; i += 100) {
      const chunk = ids.slice(i, i + 100);
      try {
        const refs = new Map((await api.recordRefs(chunk)).map((r) => [r.publicId, r]));
        for (const id of chunk) for (const w of batch.get(id)!) w.resolve(refs.get(id) ?? null);
      } catch (e) {
        for (const id of chunk) for (const w of batch.get(id)!) w.reject(e);
      }
    }
  };
  const load: RefLoader = (publicId) =>
    new Promise((resolve, reject) => {
      if (!pending.size) setTimeout(() => void flush(), 0);
      pending.set(publicId, [...(pending.get(publicId) ?? []), { resolve, reject }]);
    });
  loaders.set(api, load);
  return load;
}

/** The display id of a record (`ATH-000123`); `null` to wait for an id. Batched per tick. */
export const useRecordRef = (publicId: string | null | undefined) => {
  const api = useApi();
  return useQuery({
    queryKey: recordKeys.ref(publicId ?? ""),
    queryFn: () => recordRefLoader(api)(publicId!),
    enabled: Boolean(publicId),
    staleTime: Infinity,
    retry: false,
  });
};

/**
 * Display ids for many records at once (a CSV export): batched, and each one cached for the
 * <DisplayId>s on screen. Resolves to publicId → display id.
 */
export const useLoadRecordRefs = () => {
  const api = useApi();
  const qc = useQueryClient();
  return async (publicIds: readonly string[]): Promise<Map<string, string>> => {
    const load = recordRefLoader(api);
    const refs = await Promise.all(
      [...new Set(publicIds)].map((id) =>
        qc.fetchQuery({
          queryKey: recordKeys.ref(id),
          queryFn: () => load(id),
          staleTime: Infinity,
        }),
      ),
    );
    return new Map(refs.flatMap((r) => (r ? [[r.publicId, r.displayId] as const] : [])));
  };
};

/** A display id typed into a list's search, resolved to its record; null input waits. */
export const useRecordByDisplayId = (displayId: string | null) => {
  const api = useApi();
  return useQuery({
    queryKey: ["records", "byDisplayId", displayId ?? ""] as const,
    queryFn: () => api.resolveRecordRef(displayId!),
    enabled: Boolean(displayId),
    staleTime: Infinity,
    retry: false,
  });
};

/** Resolve what someone typed, pasted or scanned — a display id or a QR token — to a record. */
export const useResolveRecord = () => {
  const api = useApi();
  return useMutation({
    mutationFn: (input: string): Promise<RecordRef> =>
      parseDisplayId(input) ? api.resolveRecordRef(input.trim()) : api.resolveRecordQr(input),
  });
};

export const useRecordQrTokens = (publicId: string | null) => {
  const api = useApi();
  return useQuery({
    queryKey: recordKeys.qr(publicId ?? ""),
    queryFn: () => api.recordQrTokens(publicId!),
    enabled: Boolean(publicId),
    retry: false,
  });
};

export const useIssueRecordQr = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { publicId: string; idempotencyKey?: string }) =>
      api.issueRecordQr({
        publicId: input.publicId,
        idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
      }),
    onSuccess: (t) => qc.invalidateQueries({ queryKey: recordKeys.qr(t.publicId) }),
  });
};

export const useRevokeRecordQr = () => {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; idempotencyKey?: string }) =>
      api.revokeRecordQr({
        id: input.id,
        idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
      }),
    onSuccess: (t) => qc.invalidateQueries({ queryKey: recordKeys.qr(t.publicId) }),
  });
};

/** A record's Activity, newest threads first, "Load older" via `fetchNextPage`. */
export const useRecordActivity = (entityType: RecordType, entityId: string | null) => {
  const api = useApi();
  return useInfiniteQuery({
    queryKey: activityKeys.thread(entityType, entityId ?? ""),
    queryFn: ({ pageParam }) =>
      api.recordActivity({ entityType, entityId: entityId!, cursor: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    enabled: Boolean(entityId),
    retry: false,
  });
};

/**
 * Who a comment can mention. Pass the record for a thread whose readers differ from the
 * workspace (a Coach Studio board: its coaches too).
 */
export const useActivityMentionable = (
  enabled = true,
  record?: { entityType: RecordType; entityId: string },
) => {
  const api = useApi();
  return useQuery({
    queryKey: record
      ? activityKeys.mentionableOn(record.entityType, record.entityId)
      : activityKeys.mentionable,
    queryFn: () => api.activityMentionable(record),
    enabled,
    staleTime: 5 * 60_000,
  });
};

function useRefreshThread() {
  const qc = useQueryClient();
  return (c: Pick<ActivityComment, "entityType" | "entityId">) =>
    Promise.all([
      qc.invalidateQueries({ queryKey: activityKeys.thread(c.entityType, c.entityId) }),
      qc.invalidateQueries({ queryKey: ["audit", "history"] }),
    ]);
}

type WithKey<T> = Omit<T, "idempotencyKey"> & { idempotencyKey?: string };
const withKey = <T extends { idempotencyKey?: string }>(i: T) => ({
  ...i,
  idempotencyKey: i.idempotencyKey ?? newIdempotencyKey(),
});

export const useAddActivityComment = () => {
  const api = useApi();
  const refresh = useRefreshThread();
  return useMutation({
    mutationFn: (input: WithKey<Parameters<ActivityApi["addActivityComment"]>[0]>) =>
      api.addActivityComment(withKey(input)),
    onSuccess: refresh,
  });
};

export const useEditActivityComment = () => {
  const api = useApi();
  const refresh = useRefreshThread();
  return useMutation({
    mutationFn: (input: { id: string; body: string; idempotencyKey?: string }) =>
      api.editActivityComment(withKey(input)),
    onSuccess: refresh,
  });
};

export const useSetActivityCommentState = () => {
  const api = useApi();
  const refresh = useRefreshThread();
  return useMutation({
    mutationFn: (input: { id: string; action: ActivityCommentAction; idempotencyKey?: string }) =>
      api.setActivityCommentState(withKey(input)),
    onSuccess: refresh,
  });
};

export const useSetActivityReaction = () => {
  const api = useApi();
  const refresh = useRefreshThread();
  return useMutation({
    mutationFn: (input: WithKey<Parameters<ActivityApi["setActivityReaction"]>[0]>) =>
      api.setActivityReaction(withKey(input)),
    onSuccess: refresh,
  });
};

/** How often a long-open app pings again (the server keeps one row per member, surface and day). */
const PING_EVERY_MS = 30 * 60 * 1000;

/**
 * Tells the academy's activity record that the signed-in app is open: once on mount, then every
 * 30 minutes while it stays mounted. Best effort — a refusal (read-only academy, offline) is
 * ignored. Mount it once, under the signed-in session, with `enabled` false until there is one.
 * No personal data is sent: the session names the member and the academy.
 */
export function useAppActivityPing(surface: AppSurface, enabled = true) {
  const api = useApi();
  useEffect(() => {
    if (!enabled) return undefined;
    const ping = () => void api.appPing(surface).catch(() => undefined);
    ping();
    const timer = setInterval(ping, PING_EVERY_MS);
    return () => clearInterval(timer);
  }, [api, surface, enabled]);
}
