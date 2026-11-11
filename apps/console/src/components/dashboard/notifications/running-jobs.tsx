import { jobPercent, type BackgroundJob } from "@academorix/domain";
import { Label, ProgressBar } from "@heroui/react";

import { useT } from "@/lib/i18n";

/**
 * One background job's progress (rows 20.3 / 20.14): its label and a bar — determinate when
 * the job knows its total, indeterminate otherwise. Used by the bell's "Running" group and the
 * sample-data banner.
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

/** The bell's "Running" group: the member's jobs still in progress; nothing when none run. */
export function RunningJobs({ jobs }: { jobs: readonly BackgroundJob[] }) {
  const t = useT();
  const running = jobs.filter((j) => j.status === "running");
  if (running.length === 0) return null;
  return (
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
  );
}
