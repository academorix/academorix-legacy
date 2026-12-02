/**
 * Messaging (M10) React hooks over the API contract: the inbox, threads, writes, presence, search
 * and the held-replies notice (ACA-2889 follow-up).
 */
import type { RoomId } from "@academorix/collaboration";
import type { Id } from "@academorix/domain";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import type { AcademorixClient } from "../client";
import { endpointKeys } from "../generated/query-keys";
import {
  useMessageContactsFor,
  useMessageSearchFor,
  useMessageThreadFor,
  useReportMessageMutation,
} from "../generated/hooks/messaging";
import type { MessagingEvent } from "../http/messaging-stream";
import { useApi } from "./api-context";
import { usePresenceRoom, useRealtime } from "./collaboration";
import { useIdempotentWrite } from "./idempotent-write";

/*
 * Messaging (M10) hooks. Reads sit under "messages"; a write refreshes messages, the
 * notification inbox (new message badges) and the audit log. The inbox and an open thread
 * follow `/messaging/stream` (a `message` / `read` / `delivered` / `update` frame refetches
 * them); while that socket is down — or there is no realtime connection (fixture builds) — they
 * poll every 60 s instead.
 *
 * Delivery (2.70): a `message` frame that reaches this device is acknowledged once with
 * `markDelivered` (the sender's bubble moves from sent to delivered); fetching the inbox or a
 * thread acknowledges on the server by itself.
 *
 * Generated (ACA-183): the contacts, message search and thread reads and twelve writes come from
 * `generated/hooks/messaging.ts` (`pnpm gen:hooks`; resource "messages" in services/endpoints.json,
 * the "messaging" domain of hooks.config.json). A write refreshes messages, the notification inbox
 * and the audit log. This file keeps the names and arguments screens import.
 *
 * Stays here, with its reason:
 *   - `useMessageInbox`: the list filters by `scope` ("mine" or "oversight"), a view of the caller's
 *     own, which the tenant-and-scope rule keeps out of a generated parameter. `useMessageThread` is
 *     the generated read, which takes the poll while the socket is down (never kept: `specialCategory`).
 *   - `useThreadPreview`: a POST read (who will be in the thread), which the registry counts as a write.
 *   - `useMarkDelivered`: advisory and takes no idempotency key, so it is not a registry write.
 *   - `useReportMessage`: the generated write plus a refresh of safety's reads.
 *   - `useHeldRepliesNotice` (ACA-2889 follow-up): no registry row yet (it came after ACA-183's
 *     messaging move).
 *   - the stream, presence and typing hooks: realtime state, no endpoint.
 */

export {
  useArchiveThreadMutation as useArchiveThread,
  useEditMessageMutation as useEditMessage,
  useHideMessageMutation as useHideMessage,
  useMuteThreadMutation as useMuteThread,
  usePinThreadMutation as usePinThread,
  useReactToMessageMutation as useReactToMessage,
  useReplyPrivatelyMutation as useReplyPrivately,
  useSendBroadcastMutation as useSendBroadcast,
  useSendMessageMutation as useSendMessage,
  useStartGroupMutation as useStartGroup,
  useStartThreadMutation as useStartThread,
} from "../generated/hooks/messaging";

export const useMessageContacts = (q: string, enabled = true) =>
  useMessageContactsFor(q.trim() ? { q: q.trim() } : undefined, enabled);

/** Full-text search across messages in threads the caller belongs to. */
export const useMessageSearch = (q: string, opts: { enabled?: boolean } = {}) =>
  useMessageSearchFor((opts.enabled ?? true) && q.trim().length >= 2 ? { q: q.trim() } : null);

const FALLBACK_POLL_MS = 60_000;

/** Frames already acknowledged by this device (several hooks share one stream). */
const acked = new Set<string>();

function acknowledge(api: AcademorixClient, e: MessagingEvent) {
  const key = `${e.threadId}:${e.messageId ?? ""}`;
  if (acked.has(key)) return;
  if (acked.size > 500) acked.clear();
  acked.add(key);
  // Advisory: a missed acknowledgement is made up by the next inbox or thread fetch.
  void api.markDelivered({ threadId: e.threadId as Id<"thread"> }).catch(() => undefined);
}

/**
 * Follow the messaging stream while mounted: `onEvent` per frame, and once more (with null)
 * on every (re)connect, since frames sent while the socket was down were missed. Returns
 * whether the socket is open; callers poll while it isn't.
 */
export function useMessagingStream(onEvent: (e: MessagingEvent | null) => void): boolean {
  const realtime = useRealtime();
  const api = useApi();
  const [live, setLive] = useState(false);
  const handler = useRef(onEvent);
  useEffect(() => {
    handler.current = onEvent;
  });
  useEffect(() => {
    if (!realtime) return;
    let off: () => void = () => undefined;
    try {
      off = realtime.messaging().subscribe({
        event: (e) => {
          if (e.kind === "message") acknowledge(api, e);
          handler.current(e);
        },
        live: (open) => {
          setLive(open);
          if (open) handler.current(null);
        },
      });
    } catch {
      // no stream on this build: the hooks poll
    }
    return () => {
      off();
      setLive(false);
    };
  }, [realtime, api]);
  return live;
}

type InboxFolder = "all" | "unread" | "pinned" | "archived";

export const messagingKeys = {
  inbox: (scope: "mine" | "oversight" = "mine", folder: InboxFolder = "all", q = "") =>
    ["messages", "inbox", scope, folder, q] as const,
  thread: (id: string) => endpointKeys.messaging.messageThreadFor(id),
  contacts: (q: string) => endpointKeys.messaging.messageContactsFor(q ? { q } : {}),
  preview: (ids: readonly string[], group = false) =>
    ["messages", "preview", group ? "group" : "direct", [...ids].sort().join(",")] as const,
  search: (q: string) => endpointKeys.messaging.messageSearchFor({ q }),
  heldReplies: () => ["messages", "held-replies"] as const,
  /** The academy's three quick reactions under a message (ACA-1839). */
  quickReactions: () => ["messages", "quick-reactions"] as const,
  /** The academy's crest as a reaction under a message (ACA-1840). */
  crestReaction: () => ["messages", "crest-reaction"] as const,
};

export const useMessageInbox = (
  opts: {
    scope?: "mine" | "oversight";
    folder?: InboxFolder;
    q?: string;
    enabled?: boolean;
  } = {},
) => {
  const api = useApi();
  const qc = useQueryClient();
  const { scope = "mine", folder = "all", q = "", enabled = true } = opts;
  const live = useMessagingStream((e) => {
    // A delivery receipt changes a bubble in an open thread, never the list.
    if (e?.kind !== "delivered") void qc.invalidateQueries({ queryKey: ["messages", "inbox"] });
  });
  return useQuery({
    queryKey: messagingKeys.inbox(scope, folder, q),
    queryFn: () => api.messageInbox({ scope, folder, ...(q.trim() ? { q } : {}) }),
    placeholderData: keepPreviousData,
    refetchInterval: live ? false : FALLBACK_POLL_MS,
    enabled,
  });
};

/**
 * Opening a thread marks it read; a reply in it arrives over the stream. The generated read is
 * never kept once unused (a thread, often with a minor, is not kept once no screen shows it); it
 * polls only while the stream is down.
 */
export const useMessageThread = (id: Id<"thread"> | null | undefined) => {
  const qc = useQueryClient();
  const live = useMessagingStream((e) => {
    if (id && (!e || e.threadId === id))
      void qc.invalidateQueries({ queryKey: messagingKeys.thread(id) });
  });
  return useMessageThreadFor(id, { refetchInterval: live ? false : FALLBACK_POLL_MS });
};

/** Who will be in the thread (the automatic guardian copy) before sending. */
export const useThreadPreview = (userIds: readonly Id<"user">[], group = false) => {
  const api = useApi();
  return useQuery({
    queryKey: messagingKeys.preview(userIds, group),
    queryFn: () => api.previewThread({ userIds, ...(group ? { group: true } : {}) }),
    // A group needs two or more people.
    enabled: userIds.length > (group ? 1 : 0),
    retry: false,
  });
};
/**
 * Tell the server this device received new messages without opening them (a push arrived):
 * one thread, or all of the caller's. Advisory, so a failure is silent.
 */
export const useMarkDelivered = () => {
  const api = useApi();
  return useMutation({
    mutationFn: (input: { threadId?: Id<"thread"> | null } = {}) => api.markDelivered(input),
    retry: false,
  });
};
/**
 * The academy's three quick reactions under a message, the list to pick from and `canManage`
 * (ACA-1839). Pass `enabled = false` unless the `comms.quickReactions` flag is on: the server
 * refuses while it is off, and the reaction bar keeps its standard set then.
 */
export const useMessagingQuickReactions = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: messagingKeys.quickReactions(),
    queryFn: () => api.messagingQuickReactions(),
    // Off, or a refusal: an answer, not something to retry.
    retry: false,
    staleTime: 60_000,
    enabled,
  });
};
/** Staff with `settings.tenant.edit` set the three (ACA-1839); idempotent, refreshes messages. */
export const useUpdateMessagingQuickReactions = () =>
  useIdempotentWrite("updateMessagingQuickReactions", {
    roots: ["messages", "notifications", "audit"],
  });
/**
 * The academy's crest as a reaction under a message (ACA-1840): the token, whether the academy has
 * a crest and its signed image. Pass `enabled = false` unless the `comms.crestReaction` flag is on:
 * the server refuses while it is off. The image address works for five minutes, so the answer is
 * fresh for four and read again after that.
 */
export const useMessagingCrestReaction = (enabled = true) => {
  const api = useApi();
  return useQuery({
    queryKey: messagingKeys.crestReaction(),
    queryFn: () => api.messagingCrestReaction(),
    // Off, or a refusal: an answer, not something to retry.
    retry: false,
    staleTime: 4 * 60_000,
    refetchInterval: 4 * 60_000,
    enabled,
  });
};
/** Raises a safeguarding concern; also refreshes safety's reads. */
export const useReportMessage = () => {
  const m = useReportMessageMutation();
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

/**
 * Staff: the replies that arrived while messaging was off, replayed into their conversations once it
 * was on again (ACA-2889 follow-up). `enabled: false` for a viewer who is not staff (the server
 * refuses a family member).
 */
export const useHeldRepliesNotice = (opts: { enabled?: boolean } = {}) => {
  const api = useApi();
  const { enabled = true } = opts;
  return useQuery({
    queryKey: messagingKeys.heldReplies(),
    queryFn: () => api.heldRepliesNotice(),
    enabled,
  });
};

/**
 * Who else has this conversation open right now (the thread's presence room): their user ids.
 * `enabled: false` joins nothing (rows beyond the first screen of a list). Joining shows the
 * caller to the thread's other members the same way; only members are admitted.
 */
export function useThreadPresence(
  threadId: Id<"thread"> | null | undefined,
  enabled = true,
): { online: readonly string[]; available: boolean } {
  const room: RoomId | null = threadId && enabled ? `thread:${threadId}` : null;
  const view = usePresenceRoom(room);
  return {
    online: view.others.map((p) => p.userId),
    available: view.status !== "unavailable",
  };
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
