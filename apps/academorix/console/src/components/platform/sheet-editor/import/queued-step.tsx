import { useJob } from "@academorix/api/react";
import { CircleExclamation, ListCheck } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import type { ReactNode } from "react";

import { JobProgress } from "@/components/dashboard/notifications/running-jobs";
import { useT } from "@/components/i18n/i18n";

import { openJobs } from "#components/platform/events";
import { Notice } from "#components/platform/notice";
import { SuccessState } from "#components/platform/success-state";

/**
 * The Complete step of a queued import (row 20.14): the job's live progress (the same bar as the
 * bell's "Running" group), then its outcome as the one success state (apps/academorix/help/src/internal/standards/ui.md). Closing
 * the drawer doesn't stop it; a finished job never closes the step by itself, since the person may
 * have looked away while it ran.
 */
export function QueuedImport({
  jobId,
  skipped,
  imported,
  countLabel,
  next,
  followUp,
}: {
  jobId: string | null;
  skipped: number;
  /** The sentence over the finished count: "12 athletes imported". */
  imported(count: number): string;
  countLabel?: string;
  next?: string;
  /** Shown once the job finished (held invites: the "send now" card). */
  followUp?: ReactNode;
}) {
  const t = useT();
  const { job } = useJob(jobId);
  if (job?.status === "done")
    return (
      <SuccessState
        autoDismissSeconds={0}
        countLabels={countLabel ? { created: countLabel } : undefined}
        counts={{ created: job.done, skipped, failed: 0 }}
        next={next}
        title={imported(job.done)}
      >
        {followUp}
      </SuccessState>
    );
  if (job?.status === "failed")
    return (
      <div className="space-y-2" role="alert">
        <p className="flex items-center gap-2 type-body font-semibold text-danger">
          <CircleExclamation aria-hidden className="size-5" />
          {t("console.import.queuedFailed")}
        </p>
        <p className="type-small text-muted">{job.error ?? t("console.import.queuedFailedHint")}</p>
        {job.retryable ? (
          <Button size="sm" variant="secondary" onPress={() => openJobs(job.id)}>
            <ListCheck aria-hidden className="size-4" />
            {t("console.jobs.follow")}
          </Button>
        ) : null}
        {followUp}
      </div>
    );
  return (
    <div aria-live="polite" className="space-y-4" role="status">
      <p className="type-body font-medium">{t("console.import.queued")}</p>
      {job ? <JobProgress job={job} /> : null}
      <Notice kind="info">{t("console.import.queuedNote")}</Notice>
      {jobId ? (
        <Button size="sm" variant="secondary" onPress={() => openJobs(jobId)}>
          <ListCheck aria-hidden className="size-4" />
          {t("console.jobs.follow")}
        </Button>
      ) : null}
    </div>
  );
}
