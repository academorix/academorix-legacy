import { parseDisplayId, type RecordType } from "@academorix/domain";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { ActivityApi, ActivityComment, ActivityCommentAction, RecordRef } from "../activity";
import { newIdempotencyKey } from "../idempotency";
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
};

/** The display id of a record (`ATH-000123`); `null` to wait for an id. */
export const useRecordRef = (publicId: string | null | undefined) => {
  const api = useApi();
  return useQuery({
    queryKey: recordKeys.ref(publicId ?? ""),
    queryFn: async () => (await api.recordRefs([publicId!]))[0] ?? null,
    enabled: Boolean(publicId),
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

export const useActivityMentionable = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: activityKeys.mentionable,
    queryFn: () => api.activityMentionable(),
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
