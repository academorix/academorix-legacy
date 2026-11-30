/**
 * MutationQueueProvider — React integration of the offline mutation queue.
 *
 * Mounts once in the app root (brief 04). Provides:
 * - useQueue(): the queue operations and state for the signed-in person
 * - useQueuedMarks(eventId): pending attendance.mark payloads for one event
 * - useQueueStatus(lane): pending + conflict counts of one lane (spec 054 D8)
 * - useQueuedMessages(threadId): a thread's messages waiting to send or refused (row 2.70)
 *
 * The queue is inert (empty lists, enqueue throws) when signed out.
 */

import { useTenant } from "@academorix/tenancy";
import { onlineManager, useQueryClient } from "@tanstack/react-query";
import { AppState, type AppStateStatus } from "react-native";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { api } from "../../functions/api.function";
import { isOnline } from "../../functions/connectivity.function";
import {
  createMutationQueue,
  type MutationQueue,
  type QueueLane,
  type QueuePayload,
  type QueueSender,
  nextDelayMs,
  observedAtOf,
} from "../../functions/mutation-queue.function";
import { openDeviceQueueStorage } from "../../functions/queue-device.function";
import { useSession } from "../session/session";

// ——— Context —————————————————————————————————————————————————————————##

interface QueueContextValue {
  queue: MutationQueue | null;
  enqueue: (payload: QueuePayload) => Promise<void>;
  discard: (key: string) => Promise<void>;
  retry: (key: string) => Promise<void>;
  flush: () => Promise<{ sent: number; conflicts: number; remaining: number }>;
  /** All entries for the current scope (pending + conflict). */
  entries: ReturnType<MutationQueue["entries"]>;
  /** Pending entries only. */
  pending: ReturnType<MutationQueue["pending"]>;
  /** Conflict entries only. */
  conflicts: ReturnType<MutationQueue["conflicts"]>;
}

const QueueContext = createContext<QueueContextValue | null>(null);

// ——— Provider ————————————————————————————————————————————————————————

export function MutationQueueProvider({ children }: { children: ReactNode }) {
  const session = useSession();
  const tenant = useTenant();
  const qc = useQueryClient();

  // Build sender from global API client
  const sender: QueueSender = useCallback(async (entry) => {
    const { payload } = entry;

    if (payload.kind === "attendance.mark") {
      await api.markAttendance({
        idempotencyKey: entry.key,
        eventId: payload.eventId,
        mark: {
          athleteId: payload.athleteId,
          status: payload.status,
          method: payload.method,
          note: payload.note,
        },
        // When the coach took the mark, not when the phone got signal back, plus the phone's clock
        // now so the server can correct a fast or slow clock. A mark that lost to a newer one goes
        // to the exceptions queue (spec 058 E.31); the sync succeeds.
        observedAt: observedAtOf(entry),
        sentAt: new Date().toISOString(),
      });
    } else if (payload.kind === "rsvp.respond") {
      await api.respondRsvp({
        idempotencyKey: entry.key,
        eventId: payload.eventId,
        athleteId: payload.athleteId,
        status: payload.status,
        note: payload.note ?? undefined,
        ...(payload.expectedVersion !== undefined
          ? { expectedVersion: payload.expectedVersion }
          : {}),
      });
    } else if (payload.kind === "desk.checkIn") {
      await api.deskCheckIn({
        idempotencyKey: entry.key,
        eventId: payload.eventId,
        athleteIds: payload.athleteIds,
        stage: payload.stage,
        observedAt: payload.observedAt,
      });
    } else if (payload.kind === "test.record") {
      await api.recordTestResults({
        idempotencyKey: entry.key,
        ...(payload.sessionId ? { sessionId: payload.sessionId } : {}),
        teamId: payload.teamId,
        testedOn: payload.testedOn,
        results: payload.results,
      });
    } else if (payload.kind === "message.send") {
      // The entry's key is the Idempotency-Key on every retry, so a reply lost on the way back
      // never sends the message twice.
      await api.sendMessage({
        idempotencyKey: entry.key,
        threadId: payload.threadId,
        body: payload.body,
        mentions: payload.mentions,
      });
    } else {
      // Exhaustive check
      const _exhaustive: never = payload;
      return _exhaustive;
    }
  }, []);

  // Inert state when signed out
  const userId = session.me?.user.id ?? null;
  const tenantId = tenant.tenant?.id ?? null;

  const [queue_, setQueue_] = useState<MutationQueue | null>(null);
  // Bumped on every queue change: the context snapshot below is rebuilt from it.
  const [revision, forceUpdate] = useState(0);

  // Create the queue when signed in
  useEffect(() => {
    if (!userId || !tenantId) {
      setQueue_(null);
      return;
    }

    const q = createMutationQueue({
      storage: openDeviceQueueStorage(),
      scope: { tenantId, userId },
      send: sender,
      isOnline,
    });

    void q.load().then(() => {
      setQueue_(q);
      forceUpdate((n) => n + 1);
    });

    // Re-create on scope change
    return () => {
      setQueue_(null);
    };
  }, [userId, tenantId, sender]);

  // Subscribe to queue changes
  useEffect(() => {
    if (!queue_) return;
    return queue_.subscribe(() => {
      forceUpdate((n) => n + 1);
    });
  }, [queue_]);

  // Invalidate queries after successful sends (same roots as useMarkAttendance / useRespondRsvp)
  const lastFlushCount = useRef(0);
  useEffect(() => {
    if (!queue_) return;

    const checkFlush = async () => {
      const entryCount = queue_.entries().length;
      if (entryCount < lastFlushCount.current) {
        // Something was sent: invalidate the same roots as the mutation hooks
        await Promise.all(
          [
            "attendance",
            "event",
            "coachToday",
            "team",
            "athlete",
            "events",
            "family",
            "frontDesk",
            "safety",
            "development",
            "messages",
            "notifications",
          ].map((root) => qc.invalidateQueries({ queryKey: [root] })),
        );
      }
      lastFlushCount.current = entryCount;
    };

    const unsub = queue_.subscribe(checkFlush);
    return unsub;
  }, [queue_, qc]);

  // Flush on mount, when online, when active, and on timer while pending
  useEffect(() => {
    if (!queue_) return;

    // Flush on mount
    void queue_.flush();

    // Flush when online
    const unsubOnline = onlineManager.subscribe(() => {
      if (onlineManager.isOnline()) {
        void queue_.flush();
      }
    });

    // Flush when app becomes active
    const handleAppState = (state: AppStateStatus) => {
      if (state === "active") {
        void queue_.flush();
      }
    };
    const sub = AppState.addEventListener("change", handleAppState);

    // Timer while pending. Re-armed on every queue change, so an entry added after mount (a
    // message typed with no connection) is retried without waiting for the app to come back.
    let timer: ReturnType<typeof setTimeout> | null = null;
    const schedule = () => {
      if (timer) return;
      const pending = queue_.pending();
      if (pending.length > 0) {
        const delay = nextDelayMs(pending[0]!.attempts);
        timer = setTimeout(() => {
          timer = null;
          void queue_.flush().finally(schedule);
        }, delay);
      }
    };
    schedule();
    const unsubQueue = queue_.subscribe(schedule);

    return () => {
      unsubOnline();
      unsubQueue();
      sub.remove();
      if (timer) clearTimeout(timer);
    };
  }, [queue_]);

  const contextValue = useMemo((): QueueContextValue => {
    // The queue mutates in place; `revision` is what tells this memo it changed.
    void revision;
    if (!queue_) {
      // Inert (signed out): empty lists, enqueue throws
      return {
        queue: null,
        entries: [],
        pending: [],
        conflicts: [],
        enqueue: () => Promise.reject(new Error("Cannot enqueue while signed out")),
        discard: () => Promise.resolve(),
        retry: () => Promise.resolve(),
        flush: () => Promise.resolve({ sent: 0, conflicts: 0, remaining: 0 }),
      };
    }

    return {
      queue: queue_,
      entries: queue_.entries(),
      pending: queue_.pending(),
      conflicts: queue_.conflicts(),
      enqueue: (p) => queue_.enqueue(p),
      discard: (k) => queue_.discard(k),
      retry: (k) => queue_.retry(k),
      flush: () => queue_.flush(),
    };
    // `revision` is the queue's change counter: without it the lists would stay as they were
    // when the queue was created, and a message waiting to send would never show.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queue_, revision]);

  return <QueueContext.Provider value={contextValue}>{children}</QueueContext.Provider>;
}

// ——— Hooks ————————————————————————————————————————————————————————————

export function useQueue() {
  const v = useContext(QueueContext);
  if (!v) throw new Error("useQueue must be used inside <MutationQueueProvider>");
  return v;
}

export function useQueuedMarks(eventId: string) {
  const { pending } = useQueue();

  return useMemo(
    () =>
      pending.filter((e) => {
        if (e.payload.kind !== "attendance.mark") return false;
        return e.payload.eventId === eventId;
      }),
    [pending, eventId],
  );
}

/** One thread's queued messages, oldest first: `pending` (waiting to send) or `conflict` (refused). */
export function useQueuedMessages(threadId: string) {
  const { entries } = useQueue();
  return useMemo(
    () =>
      entries
        .filter((e) => e.payload.kind === "message.send" && e.payload.threadId === threadId)
        .sort((a, b) => a.createdAt - b.createdAt),
    [entries, threadId],
  );
}

/** Pending and conflict counts of one lane — the Desk tab badge and the "waiting to send" strip. */
export function useQueueStatus(lane: QueueLane) {
  const { pending, conflicts } = useQueue();
  return useMemo(
    () => ({
      pending: pending.filter((e) => e.payload.kind === lane).length,
      conflicts: conflicts.filter((e) => e.payload.kind === lane).length,
    }),
    [pending, conflicts, lane],
  );
}
