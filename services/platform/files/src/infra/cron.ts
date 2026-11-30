// Cron jobs of this service, declared in one place. Each runs an endpoint of the service; the names are the resource names.
import { CronJob } from "encore.dev/cron";
import { exportPurge } from "../modules/files/actions/exports.action";
import { objectCleanupSweep } from "../modules/files/actions/object-cleanup.action";
import { scanSweep } from "../modules/files/actions/scan.action";

export const _exportPurge = new CronJob("files-export-purge", {
  title: "Remove export files a day after they were made",
  every: "1h",
  endpoint: exportPurge,
});

export const _objectCleanup = new CronJob("files-object-cleanup", {
  title: "Retry object removals that failed, and flag the stuck ones",
  every: "1h",
  endpoint: objectCleanupSweep,
});

export const _scanSweep = new CronJob("files-scan-sweep", {
  title: "Read virus-scan verdicts for queued uploads; alert when one is overdue",
  every: "1m",
  endpoint: scanSweep,
});
