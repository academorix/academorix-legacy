import { fetchDownload, type ReportExport } from "@academorix/oversight-api";
import { useCreateExportDownload, useIntentKey } from "@academorix/oversight-api/react";
import {
  ArrowDownToLine,
  CircleCheck,
  CircleExclamation,
  Clock,
  CircleXmark,
} from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState } from "react";

import { StatusChip } from "@/components/kit-console/status-chip";
import { fileHasExpired } from "@/functions/export-job.function";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { notify } from "@/components/notify/notify";
import { saveBlob } from "@/functions/save-file.function";
import { linkFailureOf } from "@/functions/signed-link.function";

/*
 * One line of the record of exports, reconciled with its export job (`ReportExport.exportId`, `state`,
 * `expiresAt`): a file the server made says where its job stands (queued, running, ready until the end of its
 * day, failed, stopped, gone) and a ready one is saved through a new signed link on the press. A line with no job
 * is a file made on the device (the older way): it has no state and nothing to download from here.
 */

type Line = NonNullable<ReportExport["state"]> | "device";

/** The state the line shows: a ready file past its day is gone even before the server says so. */
export function exportLineState(row: ReportExport, nowMs: number): Line {
  if (!row.exportId || !row.state) return "device";
  if (row.state === "ready" && fileHasExpired(row.expiresAt, nowMs)) return "expired";
  return row.state;
}

const ICON = {
  queued: Clock,
  running: Clock,
  ready: CircleCheck,
  failed: CircleExclamation,
  cancelled: CircleXmark,
  expired: CircleXmark,
  device: CircleCheck,
} as const;

const TONE = {
  queued: "default",
  running: "accent",
  ready: "success",
  failed: "danger",
  cancelled: "default",
  expired: "default",
  device: "default",
} as const;

export function ExportLogState({ row }: { row: ReportExport }) {
  const { t } = useI18n();
  const { time } = useFmt();
  const [now] = useState(() => Date.now());
  const line = exportLineState(row, now);
  return (
    <span className="block space-y-0.5">
      <StatusChip
        icon={ICON[line]}
        label={t(`oversight.reports.exports.state.${line}`)}
        tone={TONE[line]}
      />
      {line === "ready" && row.expiresAt ? (
        <span className="block text-xs text-muted">
          {t("oversight.reports.exports.until", { time: time(row.expiresAt) })}
        </span>
      ) : null}
    </span>
  );
}

/** Saves a ready file through a signed link asked for now (a new link per press, never kept). */
export function ExportLogDownload({ row }: { row: ReportExport }) {
  const { t, td } = useI18n();
  const create = useCreateExportDownload();
  const intent = useIntentKey();
  const [busy, setBusy] = useState(false);
  const [now] = useState(() => Date.now());
  const line = exportLineState(row, now);
  if (line !== "ready" || !row.exportId) return null;
  const exportId = row.exportId;
  const save = async () => {
    setBusy(true);
    try {
      const link = await create.mutateAsync({ exportId }, { intentKey: intent });
      const blob = await fetchDownload(link);
      if (saveBlob(blob, link.fileName))
        notify.success(t("oversight.reports.exports.saved", { name: link.fileName }));
      else notify.error(t("oversight.link.failed.unavailable"));
    } catch (error) {
      const failure = linkFailureOf(error);
      if (failure)
        notify.error(td(`oversight.link.failed.${failure}`, t("oversight.link.failed.unknown")));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button
      aria-label={t("oversight.reports.exports.downloadNamed", {
        format: row.format.toUpperCase(),
      })}
      isPending={busy}
      size="sm"
      variant="secondary"
      onPress={() => void save()}
    >
      <ArrowDownToLine aria-hidden className="size-4" />
      {t("oversight.export.status.download")}
    </Button>
  );
}
