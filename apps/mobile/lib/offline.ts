import { randomUUID } from "expo-crypto";
import { AppState, AppStateStatus } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import React from "react";

/**
 * Offline mutation queue for attendance and safety-critical operations.
 *
 * When offline, mutations are persisted with an idempotency key and replayed
 * when connectivity returns. Each queued operation has:
 * - Unique idempotency key (server deduplicates)
 * - Timestamp (conflict resolution)
 * - Mutation type + payload
 * - Retry count (exponential backoff)
 *
 * Special category data (medical, safeguarding) is NEVER queued locally.
 * Those flows require connectivity and fail-fast.
 */

export interface QueuedMutation {
  id: string;
  idempotencyKey: string;
  createdAt: number;
  type: AttendanceMutationType;
  payload: unknown;
  retryCount: number;
  lastError?: string;
}

type AttendanceMutationType =
  | "attendance.checkIn"
  | "attendance.checkOut"
  | "attendance.markAbsent"
  | "pickup.verifyCode"
  | "pickup.confirmRelease";

const QUEUE_KEY = "academorix.offline.queue";
const MAX_RETRIES = 5;
const RETRY_DELAYS = [1000, 5000, 15000, 60000, 300000]; // Exponential backoff

/**
 * Persistent offline queue using AsyncStorage (MMKV alternative).
 * SecureStore would be overkill for non-sensitive queue data.
 */
class OfflineQueue {
  private queue: QueuedMutation[] = [];
  private initialized = false;
  private processing = false;
  private appState: AppStateStatus = AppState.currentState;

  async init(): Promise<void> {
    if (this.initialized) return;

    try {
      const stored = await AsyncStorage.getItem(QUEUE_KEY);
      if (stored) {
        this.queue = JSON.parse(stored);
      }
      this.initialized = true;

      // Process on app foreground
      AppState.addEventListener("change", this.handleAppStateChange.bind(this));

      // Process immediately if we have queued items
      if (this.queue.length > 0) {
        await this.process();
      }
    } catch (e) {
      console.warn("[offline] Failed to load queue", e);
      this.queue = [];
      this.initialized = true;
    }
  }

  private async persist(): Promise<void> {
    try {
      await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(this.queue));
    } catch (e) {
      console.error("[offline] Failed to persist queue", e);
    }
  }

  private handleAppStateChange(nextState: AppStateStatus): void {
    const becameActive = this.appState === "background" && nextState === "active";
    this.appState = nextState;

    if (becameActive && this.queue.length > 0) {
      void this.process();
    }
  }

  /**
   * Queue a mutation for later replay when online.
   * Returns the idempotency key for conflict resolution.
   */
  async enqueue<T>(type: AttendanceMutationType, payload: T): Promise<string> {
    const idempotencyKey = `${type}:${randomUUID()}`;

    const mutation: QueuedMutation = {
      id: randomUUID(),
      idempotencyKey,
      createdAt: Date.now(),
      type,
      payload,
      retryCount: 0,
    };

    this.queue.push(mutation);
    await this.persist();

    console.log(`[offline] Queued ${type} (${idempotencyKey})`);
    return idempotencyKey;
  }

  /**
   * Process all queued mutations.
   * Called on foreground and after network recovery.
   */
  async process(): Promise<void> {
    if (this.processing || this.queue.length === 0) return;
    this.processing = true;

    try {
      const processor = this.getProcessor();

      for (const mutation of [...this.queue]) {
        try {
          await processor(mutation);
          // Success: remove from queue
          this.queue = this.queue.filter((m) => m.id !== mutation.id);
          console.log(`[offline] Processed ${mutation.type} (${mutation.idempotencyKey})`);
        } catch (e) {
          // Failure: increment retry count
          mutation.retryCount++;
          mutation.lastError = e instanceof Error ? e.message : "Unknown error";

          if (mutation.retryCount >= MAX_RETRIES) {
            console.warn(`[offline] Max retries reached for ${mutation.idempotencyKey}`);
            // Keep in queue for manual resolution
          }
        }
      }

      await this.persist();
    } finally {
      this.processing = false;
    }
  }

  private getProcessor(): (m: QueuedMutation) => Promise<void> {
    // This would integrate with the API layer
    // For now, placeholder that would call api.attendance.* methods
    return async (mutation: QueuedMutation) => {
      // TODO: Wire up to @academorix/api
      // Example: await api.attendance.checkIn(mutation.payload, mutation.idempotencyKey)
      console.log(`[offline] Would process ${mutation.type}`, mutation.payload);

      // Simulate network call
      await new Promise((resolve) => setTimeout(resolve, 100));
    };
  }

  /**
   * Get all pending mutations for UI display.
   */
  getPending(): readonly QueuedMutation[] {
    return this.queue;
  }

  /**
   * Remove a specific mutation (manual resolution).
   */
  async remove(id: string): Promise<void> {
    this.queue = this.queue.filter((m) => m.id !== id);
    await this.persist();
  }

  /**
   * Clear all pending mutations (after sign-out).
   */
  async clear(): Promise<void> {
    this.queue = [];
    await this.persist();
  }

  /**
   * Whether offline mode is active (has queued items).
   */
  hasPending(): boolean {
    return this.queue.length > 0;
  }
}

export const offlineQueue = new OfflineQueue();

/**
 * React hook for offline status.
 */
export function useOfflineStatus() {
  const [hasPending, setHasPending] = React.useState(offlineQueue.hasPending());

  React.useEffect(() => {
    // Poll for changes (would use better state management in production)
    const interval = setInterval(() => {
      setHasPending(offlineQueue.hasPending());
    }, 1000);

    return () => clearInterval(interval);
  }, []);

  return {
    hasPending,
    pendingCount: offlineQueue.getPending().length,
    pending: offlineQueue.getPending(),
  };
}
