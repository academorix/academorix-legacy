import type { ThreadSummary } from "@academorix/api";

/** Inbox search: `q` is already trimmed and lower-cased. */
export function threadMatches(t: Pick<ThreadSummary, "subject" | "members">, q: string) {
  return [t.subject, ...t.members.map((m) => m.name)].some((v) => v.toLowerCase().includes(q));
}
