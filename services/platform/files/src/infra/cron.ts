// Cron jobs of this service, declared in one place. Each runs an endpoint of the service; the names are the resource names.
import { CronJob } from "encore.dev/cron";
import { exportPurge } from "../modules/files/actions/exports.action";
import { noticeHoldSweep } from "../modules/files/actions/notice-holds";
import { objectCleanupSweep } from "../modules/files/actions/object-cleanup.action";
import { scanSweep } from "../modules/files/actions/scan.action";
import { staffPhotoHashBackfill } from "../modules/files/actions/staff-photo-hashes";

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

export const _noticeHoldSweep = new CronJob("files-notice-hold-sweep", {
  title:
    "Hold family-visible copies of staff photos not cleared for families (notice, replaced, left, withdrawn); restore them when cleared",
  every: "5m",
  endpoint: noticeHoldSweep,
});

export const _staffPhotoHashBackfill = new CronJob("files-staff-photo-hash-backfill", {
  title:
    "Hash staff official photos that have no content hash yet; delete hashes of uploads never attached",
  every: "15m",
  endpoint: staffPhotoHashBackfill,
});
