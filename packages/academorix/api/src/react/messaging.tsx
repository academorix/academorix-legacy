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
  search: (q: string) => ["messages", "search", q] as const,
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
    refetchInterval: 120_000,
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
    refetchInterval: 60_000,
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

/** Full-text search across messages in threads the caller belongs to. */
export const useMessageSearch = (q: string, opts: { enabled?: boolean } = {}) => {
  const api = useApi();
  const { enabled = true } = opts;
  return useQuery({
    queryKey: messagingKeys.search(q.trim()),
    queryFn: () => api.searchMessages({ q: q.trim() }),
    placeholderData: keepPreviousData,
    enabled: enabled && q.trim().length >= 2,
  });
};

import type { RoomId } from "@academorix/collaboration";
import { useEffect, useRef } from "react";

import { usePresenceRoom, useRealtime } from "./collaboration";

/*
 * Message stream. The server's `/messaging/stream` feed says "message" or "read" in a thread
 * (ids only), and this hook refreshes messaging queries when a frame arrives, debounced.
 * Polling is now only a fallback (slower intervals).
 */

/**
 * Invalidate the "messages" and "notifications" queries when a message or read frame arrives,
 * while `tenantId` is set and a realtime connection exists. Debounced 300 ms.
 */
export function useMessageStream(tenantId: string | null | undefined): void {
  const realtime = useRealtime();
  const qc = useQueryClient();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!realtime || !tenantId) return;

    const invalidate = () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        void qc.invalidateQueries({ queryKey: ["messages"] });
        void qc.invalidateQueries({ queryKey: ["notifications"] });
      }, 300);
    };

    let off: (() => void) | undefined;
    try {
      off = realtime.messages().subscribe({
        frame: () => invalidate(),
        reconnected: () => {
          void qc.invalidateQueries({ queryKey: ["messages"] });
          void qc.invalidateQueries({ queryKey: ["notifications"] });
        },
      });
    } catch {
      // no message feed on this build: tables refresh on their own fetches
    }

    return () => {
      off?.();
      if (timer.current) clearTimeout(timer.current);
    };
  }, [realtime, tenantId, qc]);
}

/**
 * Thread typing indicator. Uses presence room `thread:${threadId}` to show who else is editing.
 * `typingNames` are the OTHER participants whose state is `editing`.
 * `setTyping(on)` flips the caller's own state with a 4 s auto-off timer.
 */
export function useThreadTyping(threadId: Id<"thread"> | null | undefined): {
  typingNames: string[];
  setTyping(on: boolean): void;
} {
  const room: RoomId | null = threadId ? `thread:${threadId}` : null;
  const view = usePresenceRoom(room, { editing: false });
  const realtime = useRealtime();
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // typingNames: OTHER participants whose state is "editing"
  const typingNames = view.others.filter((p) => p.state === "editing").map((p) => p.name);

  const setTyping = (on: boolean) => {
    if (!realtime || !room) return;
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    realtime.presence().setState(room, on ? "editing" : "viewing");
    if (on) {
      timerRef.current = setTimeout(() => {
        realtime?.presence().setState(room, "viewing");
      }, 4_000);
    }
  };

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  return { typingNames, setTyping };
}
