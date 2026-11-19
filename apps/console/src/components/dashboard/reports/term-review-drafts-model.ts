export interface DraftJob {
  id: string;
  kind: string;
  status: string;
  startedAt: string;
  link: string | null;
}

export type DraftLifecycle = "pending" | "published" | "inactive" | "failed";

/** The caller's own term-report runs, newest first, at most `limit`. */
export function termDraftRuns<T extends DraftJob>(jobs: readonly T[], limit = 5): T[] {
  return jobs
    .filter((j) => j.kind === "term_report")
    .sort((a, b) => (a.startedAt < b.startedAt ? 1 : a.startedAt > b.startedAt ? -1 : 0))
    .slice(0, limit);
}

/** Job status word to the status chip's lifecycle (the chip carries an icon and the word). */
export function termDraftStatus(status: string): DraftLifecycle {
  if (status === "sent") return "published";
  if (status === "failed") return "failed";
  if (status === "skipped") return "inactive";
  return "pending";
}
