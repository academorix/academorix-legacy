// Academorix file contract:
// Purpose: Declares the daily ocr-sweep cron job that calls the internal sweep endpoint.
// Boundary: what ocr-sweep.listener declares and nothing the rest of the ocr module owns.
// Runtime: node
// Governing contract: apps/docs/src/internal/standards/member-standard-2026-11.md
import { CronJob } from "encore.dev/cron";

import { ocrSweepDaily } from "../actions/ocr-sweep.action";

/** Expire reviews left open past their window; purge extracted values past retention. */
export const _ocrSweep = new CronJob("ocr-sweep", {
  title: "Document scans: expire stale reviews and purge extracted values past retention",
  schedule: "45 3 * * *",
  endpoint: ocrSweepDaily,
});
