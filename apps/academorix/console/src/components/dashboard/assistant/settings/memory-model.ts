import type { AssistantThreadSummary } from "@academorix/api";
import type { AiAcademyFeatures } from "@academorix/domain";

/*
 * Pure parts of the Memory card and the academy's autonomy panel (board R1-105), free of runtime
 * imports so a node test can load them. Nothing here is stored or decided in the browser: it only
 * words what the server returned.
 */

/** Saved conversations are purged this many days after the last message (AGENTS.md PII rows). */
export const THREAD_PURGE_DAYS = 90;

export interface MemorySummary {
  /** Conversations in the list the server returned. */
  count: number;
  /** The list was a full page, so the person may have more than `count`. */
  maybeMore: boolean;
  messages: number;
  /** ISO of the most recent saved message, or null when there is none. */
  lastAt: string | null;
}

export function summariseThreads(
  threads: readonly AssistantThreadSummary[],
  nextCursor: string | null,
): MemorySummary {
  let last: string | null = null;
  let messages = 0;
  for (const th of threads) {
    messages += th.messageCount;
    if (last === null || th.lastMessageAt > last) last = th.lastMessageAt;
  }
  return { count: threads.length, maybeMore: nextCursor !== null, messages, lastAt: last };
}

export type AutonomyLevel = "full" | "limited" | "paused";

/** How far the academy lets Academorix AI go, from how many areas the server says are on. */
export function autonomyLevel(features: AiAcademyFeatures): {
  level: AutonomyLevel;
  on: number;
  total: number;
} {
  const values = Object.values(features);
  const on = values.filter(Boolean).length;
  return {
    level: on === values.length ? "full" : on === 0 ? "paused" : "limited",
    on,
    total: values.length,
  };
}
