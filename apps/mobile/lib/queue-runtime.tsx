/**
 * MutationQueueProvider — React integration of the offline mutation queue.
 *
 * Mounts once in the app root (brief 04). Provides:
 * - useQueue(): the queue operations and state for the signed-in person
 * - useQueuedMarks(eventId): pending attendance.mark payloads for one event
 * - useQueueStatus(lane): pending + conflict counts of one lane (spec 054 D8)
 *
 * The queue is inert (empty lists, enqueue throws) when signed out.
 */

import { useTenant } from "@academorix/tenancy";
import { onlineManager } from "@tanstack/react-query";
import { useQueryClient } from "@tanstack/react-query";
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

import { api } from "./api";
import { isOnline } from "./connectivity";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  createMutationQueue,
  type MutationQueue,
  type QueueLane,
  type QueuePayload,
  type QueueSender,
  nextDelayMs,
} from "./mutation-queue";
import { createQueueStorage, openQueueDatabase } from "./queue-storage";
import { useSession } from "./session";

// ——— Storage Adapter ————————————————————————————————————————————————

// SQLite on device (lib/queue-storage.ts), migrating the AsyncStorage queue of older builds.
const storage = createQueueStorage(openQueueDatabase, {
  getItem: (key: string) => AsyncStorage.getItem(key),
  setItem: (key: string, value: string) => AsyncStorage.setItem(key, value),
  removeItem: (key: string) => AsyncStorage.removeItem(key),
});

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
      });
    } else if (payload.kind === "rsvp.respond") {
      await api.respondRsvp({
        idempotencyKey: entry.key,
        eventId: payload.eventId,
        athleteId: payload.athleteId,
        status: payload.status,
        note: payload.note ?? undefined,
      });
    } else if (payload.kind === "desk.checkIn") {
      await api.deskCheckIn({
        idempotencyKey: entry.key,
        eventId: payload.eventId,
        athleteIds: payload.athleteIds,
        stage: payload.stage,
        observedAt: payload.observedAt,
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
  const [, forceUpdate] = useState(0);

  // Create the queue when signed in
  useEffect(() => {
    if (!userId || !tenantId) {
      setQueue_(null);
      return;
    }

    const q = createMutationQueue({
      storage,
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

    // Timer while pending
    let timer: ReturnType<typeof setTimeout> | null = null;
    const schedule = () => {
      const pending = queue_.pending();
      if (pending.length > 0) {
        const delay = nextDelayMs(pending[0]!.attempts);
        timer = setTimeout(() => {
          void queue_.flush().finally(schedule);
        }, delay);
      }
    };
    schedule();

    return () => {
      unsubOnline();
      sub.remove();
      if (timer) clearTimeout(timer);
    };
  }, [queue_]);

  const contextValue = useMemo((): QueueContextValue => {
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
  }, [queue_]);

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
