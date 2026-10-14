import type { Id } from "@academorix/domain";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import type { AcademorixClient } from "../client";
import { newIdempotencyKey } from "../idempotency";
import { useApi } from "./api-context";

/*
 * Messaging (M10) hooks. Reads sit under "messages"; a write refreshes messages, the
 * notification inbox (new message badges) and the audit log. Threads poll while open so a
 * reply shows up without a refresh (the backend will push over a stream instead).
 */

export const messagingKeys = {
  inbox: (scope: "mine" | "oversight" = "mine", folder: "all" | "unread" = "all", q = "") =>
    ["messages", "inbox", scope, folder, q] as const,
  thread: (id: string) => ["messages", "thread", id] as const,
  contacts: (q: string) => ["messages", "contacts", q] as const,
  preview: (ids: readonly string[]) => ["messages", "preview", [...ids].sort().join(",")] as const,
};

type Arg<K extends keyof AcademorixClient> = AcademorixClient[K] extends (
  a: infer A,
  ...r: never[]
) => unknown
  ? A
  : never;
type WithoutKey<T> = Omit<T, "idempotencyKey"> & { idempotencyKey?: string };

function useMessagingWrite<K extends keyof AcademorixClient>(method: K) {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: WithoutKey<Arg<K>>) => {
      const full = {
        ...input,
        idempotencyKey: input.idempotencyKey ?? newIdempotencyKey(),
      } as Arg<K>;
      return (
        api[method] as (
          a: Arg<K>,
        ) => Promise<Awaited<ReturnType<Extract<AcademorixClient[K], (...a: never[]) => unknown>>>>
      )(full);
    },
    onSettled: () =>
      Promise.all(
        ["messages", "notifications", "audit"].map((r) => qc.invalidateQueries({ queryKey: [r] })),
      ),
  });
}

export const useMessageInbox = (
  opts: {
    scope?: "mine" | "oversight";
    folder?: "all" | "unread";
    q?: string;
    enabled?: boolean;
  } = {},
) => {
  const api = useApi();
  const { scope = "mine", folder = "all", q = "", enabled = true } = opts;
  return useQuery({
    queryKey: messagingKeys.inbox(scope, folder, q),
    queryFn: () => api.messageInbox({ scope, folder, ...(q.trim() ? { q } : {}) }),
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
    enabled,
  });
};

/** Opening a thread marks it read; polls while mounted. */
export const useMessageThread = (id: Id<"thread"> | null | undefined) => {
  const api = useApi();
  return useQuery({
    queryKey: messagingKeys.thread(id ?? ""),
    queryFn: () => api.messageThread(id!),
    enabled: !!id,
    refetchInterval: 15_000,
  });
};

export const useMessageContacts = (q: string, enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: messagingKeys.contacts(q.trim()),
    queryFn: () => api.messageContacts(q.trim() ? { q: q.trim() } : undefined),
    placeholderData: keepPreviousData,
    enabled,
  });
};

/** Who will be in the thread (the automatic guardian copy) before sending. */
export const useThreadPreview = (userIds: readonly Id<"user">[]) => {
  const api = useApi();
  return useQuery({
    queryKey: messagingKeys.preview(userIds),
    queryFn: () => api.previewThread({ userIds }),
    enabled: userIds.length > 0,
    retry: false,
  });
};

export const useStartThread = () => useMessagingWrite("startThread");
export const useSendBroadcast = () => useMessagingWrite("sendBroadcast");
export const useSendMessage = () => useMessagingWrite("sendMessage");
export const useReplyPrivately = () => useMessagingWrite("replyPrivately");
export const useHideMessage = () => useMessagingWrite("hideMessage");
/** Raises a safeguarding concern; also refreshes safety's reads. */
export const useReportMessage = () => {
  const m = useMessagingWrite("reportMessage");
  const qc = useQueryClient();
  return {
    ...m,
    mutateAsync: async (input: Parameters<typeof m.mutateAsync>[0]) => {
      const r = await m.mutateAsync(input);
      await qc.invalidateQueries({ queryKey: ["safety"] });
      return r;
    },
  };
};
