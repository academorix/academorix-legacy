// Cron jobs of this service, declared in one place. Each runs an endpoint of the service; the names are the resource names.
import { CronJob } from "encore.dev/cron";
import { ocrSweepDaily } from "../modules/ocr/actions/ocr-sweep.action";

/** Expire reviews left open past their window; purge extracted values past retention. */
export const _ocrSweep = new CronJob("ocr-sweep", {
  title: "Document scans: expire stale reviews and purge extracted values past retention",
  schedule: "45 3 * * *",
  endpoint: ocrSweepDaily,
});
