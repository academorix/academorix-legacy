/*
 * Pure helpers of the saved reports list (R1-76): where a saved report opens, how its sharing
 * reads, and which words the "remove" confirmation uses so it names what goes with it. Structural
 * types, no imports, so a node:test file can run it directly.
 */

export interface SavedLike {
  id: string;
  key: string;
  shared: boolean;
  schedules: number;
  createdAt: string;
}

/** Attendance opens in its own analytics page; every other report opens with its saved filters. */
export function savedHref(s: Pick<SavedLike, "id" | "key">): string {
  return s.key === "attendance" ? "/attendance/analytics" : `/reports/${s.key}?saved=${s.id}`;
}

/** The calendar day of a saved report's timestamp (`YYYY-MM-DD`, as the server wrote it). */
export function savedDay(s: Pick<SavedLike, "createdAt">): string {
  return s.createdAt.slice(0, 10);
}

/**
 * Which sentence the remove confirmation says: what the removal takes with it. Its schedules stop
 * emailing; a shared report disappears for the people it is shared with.
 */
export function removalBody(
  s: Pick<SavedLike, "shared" | "schedules">,
): "plain" | "shared" | "schedules" | "both" {
  if (s.shared && s.schedules > 0) return "both";
  if (s.schedules > 0) return "schedules";
  return s.shared ? "shared" : "plain";
}
