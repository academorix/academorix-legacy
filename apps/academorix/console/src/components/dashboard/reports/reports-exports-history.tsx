import { useAuditLogPages } from "@academorix/api/react";
import type { AuditEventView } from "@academorix/audit";
import { Button } from "@heroui/react";
import { useMemo } from "react";

import { useI18n } from "@/components/i18n/i18n";

import { ResourceTable, useResource, type ResourceColumn } from "../crud";
import { exportHistoryFacts } from "./export-reason-model";

const REASON_WORDS = {
  family_letters: "console.reportsExport.reason.family_letters",
  coach_planning: "console.reportsExport.reason.coach_planning",
  guardian_request: "console.reportsExport.reason.guardian_request",
} as const;

/*
 * Who exported which report and when (R1-76): the audit log's `report.exported` events, newest
 * first, in the console's list (cards on a phone, sort, remembered columns). The log keeps who,
 * which report and when, never a value or a file name. The server pages the log, so "Load older"
 * fetches the next page into the same list. A finished export file is offered in the notification
 * bell's Running group, to the person who started it only. ACA-3228 (board ReportView "What is
 * recorded"): the row count, and why a file that names people was needed (the record's `reason`,
 * a listed reason in the reader's language); totals say no reason was asked.
 */

export function ReportsExportsHistory() {
  const { t, format } = useI18n();
  const q = useAuditLogPages({ action: "report.exported", limit: 25 });
  // One array per fetched page set, so the resource's "keep the last rows" state does not churn.
  const events = useMemo(() => q.data?.pages.flatMap((p) => p.items), [q.data]);
  const title = t("console.ops.reports.home.exportsTitle");

  const exports = useResource<AuditEventView>({
    noun: title,
    plural: title,
    list: {
      data: events,
      isPending: q.isPending,
      isError: q.isError,
      error: q.error,
      isFetching: q.isFetching,
      refetch: q.refetch,
    },
  });

  const reasonOf = (e: AuditEventView) => {
    const f = exportHistoryFacts(e);
    if (f.reasonKind) return t(REASON_WORDS[f.reasonKind]);
    return f.reasonText ?? t("console.reportsExport.history.noReason");
  };

  const columns: readonly ResourceColumn<AuditEventView>[] = [
    {
      id: "report",
      header: t("console.ops.reports.exports.report"),
      isPrimary: true,
      sortable: true,
      value: (e) => e.target.label,
      cell: (e) => <span className="font-medium">{e.target.label}</span>,
    },
    {
      id: "who",
      header: t("console.ops.reports.exports.who"),
      sortable: true,
      card: "subtitle",
      value: (e) => e.actor.name,
      cell: (e) => e.actor.name,
    },
    {
      id: "rows",
      header: t("console.reportsExport.history.rows"),
      sortable: true,
      card: "field",
      value: (e) => exportHistoryFacts(e).rows,
      cell: (e) => {
        const rows = exportHistoryFacts(e).rows;
        return rows === null ? "—" : format.number(rows);
      },
    },
    {
      id: "reason",
      header: t("console.reportsExport.history.reason"),
      card: "field",
      value: reasonOf,
      cell: (e) =>
        exportHistoryFacts(e).reasonText === null ? (
          <span className="text-muted">{reasonOf(e)}</span>
        ) : (
          reasonOf(e)
        ),
    },
    {
      id: "when",
      header: t("console.ops.reports.exports.when"),
      sortable: true,
      card: "field",
      value: (e) => e.occurredAt,
      cell: (e) => <time dateTime={e.occurredAt}>{format.dateTime(e.occurredAt)}</time>,
    },
  ];

  return (
    <div className="space-y-4">
      <p className="type-small text-muted">
        {`${t("console.ops.reports.home.exportsDescription")}. ${t("console.ops.reports.home.exportsInBell")}`}
      </p>
      <ResourceTable
        ariaLabel={title}
        columns={columns}
        csvFilename="report-exports"
        empty={{
          title: t("console.ops.reports.home.noExports"),
          description: t("console.ops.reports.home.noExportsWhy"),
        }}
        getRowId={(e) => e.id}
        initialSort={{ column: "when", direction: "descending" }}
        resource={exports}
        selectable={false}
      />
      {q.hasNextPage ? (
        <Button
          isPending={q.isFetchingNextPage}
          size="sm"
          variant="secondary"
          onPress={() => void q.fetchNextPage()}
        >
          {t("console.ops.reports.home.loadOlder")}
        </Button>
      ) : null}
    </div>
  );
}
