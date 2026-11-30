import type { ExportFilterValue, ReportFormat } from "@academorix/oversight-api";
import { useExportJob, type ExportSource } from "@academorix/oversight-api/react";
import { Button, ProgressBar } from "@heroui/react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { Notice } from "@/components/notice/notice";
import { OverlayCancel, OverlaySheet } from "@/components/overlay/overlay";
import { openStepUp } from "@/components/step-up/step-up";
import {
  cutOf,
  exportAction,
  exportLine,
  exportReasonKey,
  fileHasExpired,
  isMaking,
  type ExportLine,
  type ExportView,
} from "@/functions/export-job.function";
import { stepUpWhyOf } from "@/functions/auth-errors.function";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { notify } from "@/components/notify/notify";
import { saveBlob } from "@/functions/save-file.function";
import { linkFailureOf } from "@/functions/signed-link.function";
import { isStepUpFailure, writeFailureOf } from "@/functions/write-failure.function";

/*
 * One export of a screen, over `useExportJob` (apps/academorix/docs/src/internal/standards/ui.md "Exports"): the file is made by
 * the server from the rows the screen shows, cut to the official's reach and suppressed as the screen is
 * ("Fewer than 6"), so nothing is built on this device. `start` asks for the job under the screen's
 * intent (a retry after a lost answer never makes a second job), the sheet says where it stands in words
 * (asking, waiting, making, ready with the file, failed with its reason, refused for a small count,
 * stopped, gone after its day), and the file is saved through its signed link (a new link on every press,
 * never kept).
 *
 * A sensitive surface (staff, safeguarding) is refused until a second factor is proved: `useExportJob`
 * bypasses the mutation cache, so the step-up sheet is opened here, and the person presses Export again
 * after the code (the same intent is sent again; the refused call is never replayed behind their back).
 *
 * `after` says what happens when the file is ready: `download` saves it (the default), `print` raises
 * `printing` so the screen opens its own print page (the file stays in the exports log for its day; the
 * screen calls `donePrinting` once it has), `none` leaves it to the sheet's Download button.
 */

export interface ExportStart {
  filters?: Readonly<Record<string, ExportFilterValue>>;
  columns?: readonly string[];
  /** What to do when the file is ready (default: save it). */
  after?: "download" | "print" | "none";
}

export interface ExportRun {
  /** The surface or report asked for, and its name in words. */
  surface: string;
  report: string;
  line: ExportLine;
  view: ExportView;
  /** Asking, waiting or making: the control is busy. */
  isPending: boolean;
  /** The sheet is showing. */
  open: boolean;
  start: (format: ReportFormat, options?: ExportStart) => void;
  /** Stops waiting and asks the server to stop the job. */
  cancel: () => void;
  /** Saves the ready file (a new signed link). */
  download: () => Promise<void>;
  /** Asks again under the same intent. */
  retry: () => void;
  /** Asks for a new file of the last request (a new intent). */
  remake: () => void;
  close: () => void;
  /** The press on "Download" went wrong: the link or the file. */
  downloadError: string | null;
  isDownloading: boolean;
  /** A print is wanted when the file is ready (`after: "print"`): the screen prints once it is. */
  printing: boolean;
  donePrinting: () => void;
}

/**
 * `source` is who asks: an official (`requestExport`, the default) or the academy for its own log of openings
 * (`requestOpeningsExport`, the academy's session: `filters.linkId` names the link).
 */
export function useExportRun(
  surface: string,
  report: string,
  source: ExportSource = "official",
): ExportRun {
  const { t } = useI18n();
  const job = useExportJob(source);
  const [open, setOpen] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [isDownloading, setDownloading] = useState(false);
  const [printing, setPrinting] = useState(false);
  const last = useRef<{ format: ReportFormat; options: ExportStart } | null>(null);
  const openRef = useRef(open);
  useLayoutEffect(() => {
    openRef.current = open;
  });

  const view: ExportView = {
    phase: job.state.phase,
    job: job.state.job,
    reason: job.state.reason,
  };
  const line = exportLine(view);

  const save = useCallback(async () => {
    setDownloadError(null);
    setDownloading(true);
    try {
      const { blob, download } = await job.download();
      if (saveBlob(blob, download.fileName))
        notify.success(t("oversight.export.saved", { report, name: download.fileName }));
      else setDownloadError("unavailable");
    } catch (error) {
      const failure = linkFailureOf(error);
      if (failure) setDownloadError(failure);
    } finally {
      setDownloading(false);
    }
  }, [job, report, t]);

  const run = useCallback(
    async (format: ReportFormat, start: ExportStart) => {
      last.current = { format, options: start };
      setOpen(true);
      setDownloadError(null);
      try {
        const done = await job.start({
          surface,
          format,
          ...(start.filters ? { filters: start.filters } : {}),
          ...(start.columns ? { columns: start.columns } : {}),
        });
        if (done.state !== "ready") return;
        if (start.after === "print") {
          setPrinting(true);
          setOpen(false);
        } else if (start.after !== "none") await save();
      } catch (error) {
        const failure = writeFailureOf(error);
        // A cancelled wait is the person's own doing; a step-up has its own sheet.
        if (!failure) return;
        if (isStepUpFailure(failure)) {
          setOpen(false);
          openStepUp(stepUpWhyOf(error));
          return;
        }
        // The sheet shows the reason; with it closed the person is told.
        if (!openRef.current) notify.error(t("oversight.export.failed"));
      }
    },
    [job, save, surface, t],
  );

  const start = useCallback(
    (format: ReportFormat, options: ExportStart = {}) => void run(format, options),
    [run],
  );

  // The job is asked about while the sheet is open or not: when it is done and the sheet is closed, say so.
  const told = useRef<string | null>(null);
  const jobId = job.state.job?.exportId ?? null;
  useEffect(() => {
    if (!jobId || openRef.current) return;
    const key = `${jobId}:${line}`;
    if (told.current === key) return;
    if (line === "failed" || line === "suppressed") {
      told.current = key;
      notify.error(t("oversight.export.failed"));
    }
  }, [jobId, line, t]);

  return {
    surface,
    report,
    line,
    view,
    isPending: isMaking(line),
    open,
    start,
    cancel: () => void job.cancel(true),
    download: save,
    retry: () => {
      const again = last.current;
      if (again) void run(again.format, again.options);
    },
    remake: () => {
      const again = last.current;
      job.reset();
      if (again) void run(again.format, again.options);
    },
    close: () => setOpen(false),
    downloadError,
    isDownloading,
    printing,
    donePrinting: () => setPrinting(false),
  };
}

/** What the status says, worked out once for its body and its buttons. */
function useStatus(run: ExportRun) {
  const { line, view } = run;
  const now = Date.now();
  const gone = line === "ready" && fileHasExpired(view.job?.expiresAt, now);
  const shown: ExportLine = gone ? "expired" : line;
  return { shown, action: exportAction(shown, view.reason), now };
}

/** The buttons of the status: Cancel while it is made, Download when it is ready, Try again, Make it again. */
export function ExportStatusActions({ run }: { run: ExportRun }) {
  const { t } = useI18n();
  const { action } = useStatus(run);
  if (action === "cancel")
    return (
      <Button size="sm" variant="secondary" onPress={run.cancel}>
        {t("oversight.export.status.cancel")}
      </Button>
    );
  if (action === "retry")
    return (
      <Button size="sm" variant="primary" onPress={run.retry}>
        {t("oversight.export.status.retry")}
      </Button>
    );
  if (action === "remake")
    return (
      <Button size="sm" variant="primary" onPress={run.remake}>
        {t("oversight.export.status.remake")}
      </Button>
    );
  if (action === "download")
    return (
      <Button
        isPending={run.isDownloading}
        size="sm"
        variant="primary"
        onPress={() => void run.download()}
      >
        {t("oversight.export.status.download")}
      </Button>
    );
  return null;
}

/** Where an export stands, in words: asking, waiting, making, ready with the file, failed, refused, stopped, gone. */
export function ExportStatusBody({ run }: { run: ExportRun }) {
  const { t, td } = useI18n();
  const { n, date, time, size } = useFmt();
  const { shown } = useStatus(run);
  const job = run.view.job;
  const cut = cutOf(job);
  const reason = exportReasonKey(run.view.reason);
  return (
    <div className="space-y-3" data-testid="export-status">
      <p aria-live="polite" className="text-sm font-medium" role="status">
        {td(`oversight.export.state.${shown}`, "")}
      </p>
      {isMaking(shown) ? (
        <ProgressBar
          aria-label={t("oversight.export.status.progress", { report: run.report })}
          isIndeterminate
          size="sm"
        >
          <ProgressBar.Track>
            <ProgressBar.Fill />
          </ProgressBar.Track>
        </ProgressBar>
      ) : null}
      <p className="text-sm text-muted">{td(`oversight.export.state.${shown}.why`, "")}</p>

      {shown === "ready" && job?.file ? (
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="text-muted">{t("oversight.export.file.name")}</dt>
          <dd className="min-w-0 break-all" dir="ltr">
            {job.file.name}
          </dd>
          <dt className="text-muted">{t("oversight.export.file.size")}</dt>
          <dd>{size(job.file.size)}</dd>
          <dt className="text-muted">{t("oversight.export.file.rows")}</dt>
          <dd>{n(job.file.rows)}</dd>
          {job.expiresAt ? (
            <>
              <dt className="text-muted">{t("oversight.export.file.kept")}</dt>
              <dd>
                {t("oversight.export.file.keptUntil", {
                  date: date(job.expiresAt),
                  time: time(job.expiresAt),
                })}
              </dd>
            </>
          ) : null}
        </dl>
      ) : null}

      {shown === "ready" && cut ? (
        <Notice kind="info" title={t("oversight.export.cut.title")}>
          {t("oversight.export.cut.body", { cells: n(cut.underFloor), hidden: n(cut.hidden) })}
        </Notice>
      ) : null}

      {shown === "failed" || shown === "suppressed" ? (
        <Notice
          kind={shown === "suppressed" ? "warning" : "danger"}
          role="alert"
          title={td(`oversight.export.reason.${reason}`, t("oversight.export.reason.unknown"))}
        />
      ) : null}

      {run.downloadError ? (
        <Notice
          kind="danger"
          role="alert"
          title={td(
            `oversight.link.failed.${run.downloadError}`,
            t("oversight.link.failed.unknown"),
          )}
        />
      ) : null}
    </div>
  );
}

/** The sheet that says where an export stands. Mounted by whoever owns the run. */
export function ExportStatusSheet({ run }: { run: ExportRun }) {
  const { t } = useI18n();
  if (!run.open) return null;
  return (
    <OverlaySheet
      footer={
        <>
          <OverlayCancel>{t("oversight.export.status.close")}</OverlayCancel>
          <ExportStatusActions run={run} />
        </>
      }
      title={t("oversight.export.label", { report: run.report })}
      width="narrow"
      onClose={run.close}
    >
      <ExportStatusBody run={run} />
    </OverlaySheet>
  );
}
