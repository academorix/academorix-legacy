import { useJob } from "@academorix/api/react";
import { ListCheck } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useEffect, type Dispatch } from "react";

import { JobProgress } from "@/components/dashboard/notifications/running-jobs";
import { useT } from "@/components/i18n/i18n";

import { openJobs } from "#components/platform/events";
import type { SheetId, WorkbookAction } from "./workbook-model";

/**
 * Follows the background job of one queued sheet: when it ends the sheet is imported (or failed),
 * which unlocks the sheets that name it. With `showProgress` it also draws the job's progress bar
 * and a way to the jobs centre.
 */
export function SheetJobWatch({
  id,
  name,
  jobId,
  dispatch,
  showProgress,
}: {
  id: SheetId;
  /** The sheet's name, for the button's accessible name. */
  name: string;
  jobId: string;
  dispatch: Dispatch<WorkbookAction>;
  showProgress?: boolean;
}) {
  const t = useT();
  const { job } = useJob(jobId);
  const status = job?.status;
  const done = job?.done ?? 0;
  useEffect(() => {
    if (status === "done") dispatch({ type: "jobEnded", sheet: id, ok: true, created: done });
    else if (status === "failed")
      dispatch({ type: "jobEnded", sheet: id, ok: false, created: done });
  }, [status, done, id, dispatch]);

  if (!showProgress || !job || status === "done" || status === "failed") return null;
  return (
    <div className="space-y-2" role="status">
      <JobProgress job={job} />
      <Button
        aria-label={t("console.import.workbook.followJob", { sheet: name })}
        size="sm"
        variant="secondary"
        onPress={() => openJobs(jobId)}
      >
        <ListCheck aria-hidden className="size-4" />
        {t("console.jobs.follow")}
      </Button>
    </div>
  );
}
