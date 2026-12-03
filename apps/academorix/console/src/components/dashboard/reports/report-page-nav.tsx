/**
 * @file report-page-nav.tsx
 * @description Purpose: the pages of a report whose rows name people (ACA-3966). The reports service
 * answers such a run 200 rows at a time and counts each page per member, so the view is never the
 * export by another name; this shows where the page sits ("Rows 201 to 400 of 1,234") and steps to
 * the previous or next page with the server's own cursors.
 * Boundary: presentation; the page size, the cursors and the per-member count live in the reports
 * service (`runReport`). Words: locale namespace `reports.export` (read under `console.reportsExport`).
 * Board: none yet for the pager (board ReportView shows the table only); built to ui.md 5g.7.
 * Governing contract: Linear ACA-3966.
 */
import type { ReportPage } from "@academorix/api";
import { Button } from "@heroui/react";

import { useI18n } from "@/components/i18n/i18n";

export function ReportPageNav({
  page,
  pending,
  onCursor,
}: {
  page: ReportPage;
  /** A page is being fetched: both steps wait. */
  pending: boolean;
  onCursor: (cursor: string) => void;
}) {
  const { t, format } = useI18n();
  const from = page.total ? page.offset + 1 : 0;
  const to = Math.min(page.offset + page.size, page.total);
  const previous = page.previousCursor;
  const next = page.nextCursor;
  return (
    <nav
      aria-label={t("console.reportsExport.page.label")}
      className="flex flex-wrap items-center justify-between gap-3 print:hidden"
    >
      <div className="space-y-1">
        <p aria-live="polite" className="type-small">
          {t("console.reportsExport.page.showing", {
            from: format.number(from),
            to: format.number(to),
            total: format.number(page.total),
          })}
        </p>
        <p className="type-small text-muted">
          {t("console.reportsExport.page.why", { size: format.number(page.size) })}
        </p>
      </div>
      <div className="flex gap-2">
        <Button
          isDisabled={!previous || pending}
          size="sm"
          variant="secondary"
          onPress={() => previous && onCursor(previous)}
        >
          {t("console.reportsExport.page.previous")}
        </Button>
        <Button
          isDisabled={!next || pending}
          isPending={pending && !!next}
          size="sm"
          variant="secondary"
          onPress={() => next && onCursor(next)}
        >
          {t("console.reportsExport.page.next")}
        </Button>
      </div>
    </nav>
  );
}
