import type { BackgroundJob } from "@academorix/domain";

/*
 * The jobs centre's rules (V2), plain and tested (scripts/__tests__/jobs-centre.test.mjs): how the member's
 * jobs are grouped and ordered, and which actions a job offers. The server decides what is
 * possible (`retryable`, the file, the link); this only reads it.
 */

export interface JobGroups {
  /** Still running, newest first. */
  running: BackgroundJob[];
  /** Finished in the last day (done or failed), the most recently finished first. */
  finished: BackgroundJob[];
}

const time = (iso: string | null | undefined) => (iso ? Date.parse(iso) || 0 : 0);

export function groupJobs(items: readonly BackgroundJob[]): JobGroups {
  const running = items
    .filter((j) => j.status === "running")
    .sort((a, b) => time(b.startedAt) - time(a.startedAt));
  const finished = items
    .filter((j) => j.status !== "running")
    .sort((a, b) => time(b.finishedAt ?? b.startedAt) - time(a.finishedAt ?? a.startedAt));
  return { running, finished };
}

/** A console path the job may open: an in-app path only (never another site, never `//host`). */
export function consoleLink(link: string | null | undefined): string | null {
  if (!link || !link.startsWith("/") || link.startsWith("//") || link.includes("\\")) return null;
  return link;
}

export type JobAction = "download" | "open" | "retry" | "discard";

/**
 * What a job offers, in button order: an export's file once done, the page its records are on
 * (an import's list) once it stopped, and "Try again" when the server says it can carry on —
 * with "Discard" beside it, last (ACA-2467: what the job kept for the retry is deleted now).
 */
export function jobActions(job: BackgroundJob): JobAction[] {
  const out: JobAction[] = [];
  if (job.status === "done" && job.fileId) out.push("download");
  if (job.status !== "running" && consoleLink(job.link)) out.push("open");
  if (job.status === "failed" && job.retryable) out.push("retry", "discard");
  return out;
}

/** A running job that is carrying on after its worker stopped, or after "Try again". */
export const isResumed = (job: BackgroundJob): boolean =>
  job.status === "running" && job.attempts > 1;

/** How many of the member's jobs are still running (the bell's dot, the command's hint). */
export const runningCount = (items: readonly BackgroundJob[] | undefined): number =>
  items?.filter((j) => j.status === "running").length ?? 0;
