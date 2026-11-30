import { files, notifications } from "~encore/clients";

import type { ExportFilesPort, JobsPort } from "#lib/queued-jobs";

/*
 * The clients `platform/service-kit/queued-jobs.ts` needs (row 20.14), as plain functions. Encore only accepts a
 * service client as a direct call (`notifications.startBackgroundJob(...)`) in the service that
 * makes it, never as a value handed to shared code, so each producing service declares its own.
 */

/** Open and update the member's background job (notifications). */
export const jobs: JobsPort = {
  startBackgroundJob: (req) => notifications.startBackgroundJob(req),
  updateBackgroundJob: (req) => notifications.updateBackgroundJob(req),
};

/** Store an export's file and read its scan verdict (platform/files). */
export const exportFiles: ExportFilesPort = {
  storeGenerated: (req) => files.storeGenerated(req),
  fileInfo: (req) => files.fileInfo(req),
};
