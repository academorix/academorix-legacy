import { useJobFileDownload } from "@academorix/api/react";
import { jobPercent, type BackgroundJob } from "@academorix/domain";
import { ArrowDownToLine } from "@gravity-ui/icons";
import { Button, Label, ProgressBar, Skeleton } from "@heroui/react";

import { errorSentence, notify } from "@/components/platform/notify";
import { useT } from "@/components/i18n/i18n";

import { useNotificationLabels } from "./labels";

/**
 * What an export button says once the server took the work (row 20.14): the job is under
 * "Running" in the bell, and the finished job offers the file there.
 */
export const exportQueuedMessage = (t: ReturnType<typeof useT>): string =>
  t("console.ops.notifications.exportQueued");

/**
 * One background job's progress (rows 20.3 / 20.14): its label and a bar — determinate when
 * the job knows its total, indeterminate otherwise. Used by the bell's "Running" group, the
 * sample-data banner and a queued import's last step.
 */
export function JobProgress({ job }: { job: BackgroundJob }) {
  const t = useT();
  const percent = jobPercent(job);
  return (
    <ProgressBar
      aria-label={job.label}
      isIndeterminate={percent === null}
      maxValue={100}
      minValue={0}
      size="sm"
      value={percent ?? 0}
      valueLabel={
        job.total === null
          ? t("console.ops.notifications.jobWorking")
          : t("console.ops.notifications.jobProgress", { done: job.done, total: job.total })
      }
    >
      <div className="flex items-center justify-between gap-3 type-small">
        <Label className="min-w-0 truncate font-medium">{job.label}</Label>
        <ProgressBar.Output className="shrink-0 type-data text-muted tabular-nums" />
      </div>
      <ProgressBar.Track>
        <ProgressBar.Fill />
      </ProgressBar.Track>
    </ProgressBar>
  );
}

/** A stand-in job for `JobProgressHold`: indeterminate, so its row has the bar and the "working" line. */
const holdJob = (label: string): BackgroundJob => ({
  id: "",
  kind: "sample_data",
  label,
  status: "running",
  done: 0,
  total: null,
  step: null,
  link: null,
  fileId: null,
  error: null,
  startedAt: "",
  finishedAt: null,
  attempts: 1,
  retryable: false,
});

/**
 * A job row's box without the job, at `JobProgress`'s height at every width (it is one, invisible):
 * `pending` while the job read is out (a skeleton over it, busy), `kept` once it answered with no job
 * of the person's (empty and hidden), so the row a banner reserved never moves what is around it.
 */
export function JobProgressHold({ label, shape }: { label: string; shape: "pending" | "kept" }) {
  const pending = shape === "pending";
  return (
    <div
      inert
      aria-busy={pending ? true : undefined}
      aria-hidden={pending ? undefined : true}
      className="relative"
      data-job-shape={shape}
    >
      <div className="invisible">
        <JobProgress job={holdJob(label)} />
      </div>
      {pending ? <Skeleton className="absolute inset-0 rounded-control" /> : null}
    </div>
  );
}

/**
 * The bell's top groups: "Running" — the member's jobs still in progress — and "Ready to
 * download" — exports that finished with a file (row 20.14; the member's alone, kept one day).
 * Nothing when neither has a job.
 */
export function RunningJobs({ jobs }: { jobs: readonly BackgroundJob[] }) {
  const t = useT();
  const running = jobs.filter((j) => j.status === "running");
  const ready = jobs.filter((j) => j.status === "done" && j.fileId);
  if (running.length === 0 && ready.length === 0) return null;
  return (
    <>
      {running.length ? (
        <section
          aria-label={t("console.ops.notifications.running")}
          className="border-b border-separator/60 px-5 py-3"
        >
          <h3 className="mb-2 type-caption font-semibold tracking-wide text-muted uppercase">
            {t("console.ops.notifications.running")}
          </h3>
          <ul className="space-y-3">
            {running.map((j) => (
              <li key={j.id}>
                <JobProgress job={j} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {ready.length ? (
        <section
          aria-label={t("console.ops.notifications.readyFiles")}
          className="border-b border-separator/60 px-5 py-3"
        >
          <h3 className="mb-2 type-caption font-semibold tracking-wide text-muted uppercase">
            {t("console.ops.notifications.readyFiles")}
          </h3>
          <ul className="space-y-2">
            {ready.map((j) => (
              <li key={j.id}>
                <ReadyFile job={j} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

/**
 * One finished export: its label, when it finished and a Download button that asks files for a
 * freshly signed link (5 minutes) on press — a stale link is never kept in the page.
 */
function ReadyFile({ job }: { job: BackgroundJob }) {
  const labels = useNotificationLabels();
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="type-small truncate font-medium">{job.label}</p>
        {job.finishedAt ? (
          <p className="type-caption text-muted">{labels.relative(job.finishedAt)}</p>
        ) : null}
      </div>
      <JobFileButton job={job} />
    </div>
  );
}

/**
 * Download a finished export's file (the bell's "Ready to download" and the jobs centre): asks
 * files for a freshly signed link on press, then the browser saves it.
 */
export function JobFileButton({ job }: { job: BackgroundJob }) {
  const t = useT();
  const download = useJobFileDownload();
  const fileId = job.fileId;
  if (!fileId) return null;
  return (
    <Button
      aria-label={t("console.ops.notifications.downloadFile", { label: job.label })}
      className="shrink-0"
      isPending={download.isPending}
      size="sm"
      variant="secondary"
      onPress={() =>
        download.mutate(fileId, {
          onSuccess: (r) => {
            // The signed URL answers with the file; the browser saves it.
            const a = document.createElement("a");
            a.href = r.url;
            a.rel = "noopener";
            a.download = r.file.name;
            document.body.append(a);
            a.click();
            a.remove();
          },
          onError: (e) => notify.danger(errorSentence(e)),
        })
      }
    >
      <ArrowDownToLine aria-hidden className="size-4" />
      {t("console.ops.notifications.download")}
    </Button>
  );
}
