import type { RoomId } from "@academorix/collaboration";
import type { Id } from "@academorix/domain";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

import type { AcademorixClient } from "../client";
import { newIdempotencyKey } from "../idempotency";
import { useApi } from "./api-context";
import { usePresenceRoom, useRealtime } from "./collaboration";

/*
 * Messaging (M10) hooks. Reads sit under "messages"; a write refreshes messages, the
 * notification inbox (new message badges) and the audit log. The server pushes a frame (thread id
 * only) over `/messaging/stream` when something in the caller's inbox changed — `useMessageStream`
 * turns it into a refetch. The polling below stays as the fallback for a dropped socket and for
 * builds with no realtime connection.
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

/** What a nudge refreshes: the inbox lists, the threads named, and the notification badges. */
export function messageNudgeKeys(threadIds: Iterable<string>): (readonly string[])[] {
  return [
    ["messages", "inbox"],
    ...[...new Set(threadIds)].map((id) => ["messages", "thread", id] as const),
    ["notifications"],
  ];
}

export interface MessageNudgeBatcher {
  /** One thread changed. */
  add(threadId: string): void;
  /** Everything on screen may have changed (after a reconnect). */
  addAll(): void;
  dispose(): void;
}

/**
 * Collects nudges and refreshes once the burst is quiet for `delayMs` (default 300 ms). A burst
 * never holds a refresh back longer than `maxWaitMs` (2 s) after its first nudge.
 */
export function createMessageNudgeBatcher(o: {
  flush(keys: (readonly string[])[]): void;
  delayMs?: number;
  maxWaitMs?: number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (t: unknown) => void;
  now?: () => number;
}): MessageNudgeBatcher {
  const delay = o.delayMs ?? 300;
  const maxWait = o.maxWaitMs ?? 2_000;
  const set = o.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clear = o.clearTimer ?? ((t) => clearTimeout(t as ReturnType<typeof setTimeout>));
  const now = o.now ?? Date.now;
  const threads = new Set<string>();
  let everything = false;
  let timer: unknown = null;
  let burstStart = 0;
  let disposed = false;

  const flush = () => {
    timer = null;
    const keys = everything ? [["messages"], ["notifications"]] : messageNudgeKeys(threads);
    threads.clear();
    everything = false;
    o.flush(keys);
  };
  const arm = () => {
    const t = now();
    if (timer === null) burstStart = t;
    else clear(timer);
    timer = set(flush, Math.max(0, Math.min(delay, burstStart + maxWait - t)));
  };

  return {
    add(threadId) {
      if (disposed) return;
      threads.add(threadId);
      arm();
    },
    addAll() {
      if (disposed) return;
      everything = true;
      arm();
    },
    dispose() {
      disposed = true;
      if (timer !== null) clear(timer);
      timer = null;
      threads.clear();
    },
  };
}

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

/*
 * Message stream. The server's `/messaging/stream` feed says "message" or "read" in a thread
 * (ids only: no body, subject or name ever travels on it), and this hook refetches what that
 * touches. Polling in `useMessageInbox` / `useMessageThread` stays as the fallback for a dropped
 * socket and for builds with no realtime connection.
 */

/**
 * Keep the inbox and open threads live while `tenantId` is set and a realtime connection exists:
 * a frame refetches the inbox lists, the named thread and the notification badges (bursts are
 * batched); a reconnect refetches every messages query. Without a connection (fixture builds,
 * tests) it does nothing.
 */
export function useMessageStream(tenantId: string | null | undefined): void {
  const realtime = useRealtime();
  const qc = useQueryClient();
  useEffect(() => {
    if (!realtime || !tenantId) return;
    const batcher = createMessageNudgeBatcher({
      flush: (keys) => {
        for (const queryKey of keys) void qc.invalidateQueries({ queryKey });
      },
    });
    let off: () => void = () => undefined;
    try {
      off = realtime.messages().subscribe({
        frame: (f) => batcher.add(f.threadId),
        reconnected: () => batcher.addAll(),
      });
    } catch {
      // no message feed on this build: the polling keeps the inbox fresh
    }
    return () => {
      off();
      batcher.dispose();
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
