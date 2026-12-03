/**
 * The console report-export guard words' locale namespace (ADR 0084 sections 2 and 10.1; ACA-3228).
 *
 * Board ReportView (canvas console-direction): "Export 412 athlete rows?" with "Why do you need it?"
 * before a file that names people, "This would be 18,400 rows" past the 10,000-row stop, and the
 * export history's Rows and Reason columns (`components/dashboard/reports/export-reason-dialog.tsx`,
 * `reports-exports-history.tsx`). Words in `apps/academorix/console/assets/lang/<locale>/reports.export.json`
 * (English and Arabic first-hand, the other thirteen catalogues drafted); they never lived in the flat
 * catalogue. Code reads them by their dotted keys under `movedFrom`, as the console's catalogue loader
 * (`src/build/catalog-modules.plugin.ts`) adds them back.
 */
import { defineLocaleNamespace } from "@academorix/api";

/** The `reports.export` namespace: the report export guard words, console and desktop app. */
export const reportsExportLocale = defineLocaleNamespace({
  id: "reports.export",
  surfaces: ["console", "desktop"],
  visibility: "module",
  legal: [],
  movedFrom: "console.reportsExport",
});
