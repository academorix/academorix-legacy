import type { OversightSession, ReportDocument, ReportFormat } from "@academorix/oversight-api";
import { isApiError } from "@academorix/oversight-api";
import { useRecordReportExport, useReport } from "@academorix/oversight-api/react";
import { Calendar, ChevronDown, Printer } from "@gravity-ui/icons";
import { Button, Dropdown, Label } from "@heroui/react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { useParams } from "react-router";

import { EmptyState } from "@/components/kit-console/empty-state";
import { PageShell } from "@/components/kit-console/page-header";
import { SubPageHeader } from "@/components/kit-console/sub-page-header";
import { LoadError, Loading } from "@/components/kit";
import { MenuButton } from "@/components/menu-button";
import { Notice } from "@/components/notice";
import { ActionLink } from "@/components/pressable";
import { useReportCellText, useReportLabel } from "@/components/report-cells";
import { ReportSheet } from "@/components/report-document";
import { useReportPrint } from "@/components/report-print";
import { ReportScheduleSheet } from "@/components/report-schedule-sheet";
import { downloadText } from "@/lib/download";
import { useRouteSheet } from "@/lib/drawer";
import { useI18n } from "@/lib/i18n";
import { notify } from "@/lib/notify";
import { useReportWords } from "@/components/report-words";

/*
 * One report (design canvas, board CcReports; the pages follow CcMinisterReportP1 and P2): the
 * report drawn from its data on screen and on paper, with the three things an official does to
 * it. Printing or saving as PDF records the export first (the server writes the line of the
 * exports log and of the audit log) and only then opens the browser's print dialogue. A CSV is
 * made on the device from what the screen shows, so a cut cell is cut in the file too; the demo
 * makes no spreadsheet. Scheduling opens the schedule sheet over the page. A report about staff
 * counts adults only: the named record is asked for through a named record request.
 */

/** A CSV of the report: each table under its title, cells as the screen prints them. */
function useCsv() {
  const label = useReportLabel();
  const cell = useReportCellText();
  const quote = (value: string) => {
    const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
    return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
  };
  return (doc: ReportDocument) => {
    const lines: string[] = [];
    for (const section of doc.sections) {
      lines.push(quote(label(section.titleKey)));
      lines.push(section.columns.map((c) => quote(label(c.labelKey))).join(","));
      for (const row of section.rows) lines.push(row.cells.map((c) => quote(cell(c))).join(","));
      lines.push("");
    }
    // A byte-order mark so a spreadsheet opens Arabic text as UTF-8.
    return `﻿${lines.join("\r\n")}`;
  };
}

function Actions({
  doc,
  onPrint,
  onExport,
  onSchedule,
  isPending,
}: {
  doc: ReportDocument;
  onPrint: () => void;
  onExport: (format: ReportFormat) => void;
  onSchedule: () => void;
  isPending: boolean;
}) {
  const { t } = useI18n();
  const others = doc.formats.filter((f) => f !== "pdf");
  return (
    <div className="flex flex-wrap items-center gap-2">
      {doc.canSchedule ? (
        <Button size="sm" variant="secondary" onPress={onSchedule}>
          <Calendar aria-hidden className="size-4" />
          {t("oversight.reportView.schedule")}
        </Button>
      ) : null}
      {doc.canExport && others.length ? (
        <MenuButton
          label={t("oversight.reportView.export")}
          renderTrigger={(open) => (
            <Button isPending={isPending} size="sm" variant="secondary" onPress={open}>
              {t("oversight.reportView.export")}
              <ChevronDown aria-hidden className="size-4" />
            </Button>
          )}
          onAction={(key) => onExport(String(key) as ReportFormat)}
        >
          {others.map((f) => (
            <Dropdown.Item key={f} id={f} textValue={f.toUpperCase()}>
              <Label>{t("oversight.reportView.exportAs", { format: f.toUpperCase() })}</Label>
            </Dropdown.Item>
          ))}
        </MenuButton>
      ) : null}
      {doc.canExport && doc.formats.includes("pdf") ? (
        <Button isPending={isPending} size="sm" variant="primary" onPress={onPrint}>
          <Printer aria-hidden className="size-4" />
          {t("oversight.reportView.print")}
        </Button>
      ) : null}
    </div>
  );
}

export function ReportScreen({ session }: { session: OversightSession }) {
  const { t } = useI18n();
  const { reportId = "" } = useParams();
  const report = useReport(reportId);
  const record = useRecordReportExport();
  const print = useReportPrint();
  const csv = useCsv();
  const words = useReportWords();
  const routeSheet = useRouteSheet();
  const scheduling = routeSheet.sheet?.name === "report-schedule";

  const head = (title: string, actions?: ReactNode) => (
    <SubPageHeader actions={actions} fallback="/reports" title={title} />
  );

  if (!report.data) {
    const title = words.title(reportId);
    if (report.isError && isApiError(report.error, "not_found"))
      return (
        <div className="space-y-4">
          {head(t("oversight.nav.reports"))}
          <EmptyState
            title={t("oversight.reportView.notFound.title")}
            why={t("oversight.reportView.notFound.body")}
          />
        </div>
      );
    if (report.isError && isApiError(report.error, "permission_denied"))
      return (
        <div className="space-y-4">
          {head(title)}
          <EmptyState
            title={t("oversight.reportView.forbidden.title")}
            why={t("oversight.reportView.forbidden.body")}
          />
        </div>
      );
    if (report.isError)
      return (
        <div className="space-y-4">
          {head(title)}
          <LoadError onRetry={() => void report.refetch()} />
        </div>
      );
    return (
      <div className="space-y-4">
        {head(title)}
        <Loading rows={10} />
      </div>
    );
  }
  const doc = report.data;

  const exportAs = (format: ReportFormat) =>
    record.mutate(
      { reportId: doc.reportId, format },
      {
        onSuccess: () => {
          if (format === "csv") {
            downloadText(`${doc.reportId}.csv`, csv(doc));
            notify.success(t("oversight.reportView.recorded"));
          } else
            notify.success(
              t("oversight.reportView.recordedNoFile", { format: format.toUpperCase() }),
            );
        },
        onError: () => notify.error(t("oversight.reportView.recordError")),
      },
    );
  const printIt = () =>
    record.mutate(
      { reportId: doc.reportId, format: "pdf" },
      {
        onSuccess: () => {
          notify.success(t("oversight.reportView.recorded"));
          print();
        },
        onError: () => notify.error(t("oversight.reportView.recordError")),
      },
    );

  const named = doc.namedRecordBehindRequest ? (
    <Notice role="note" title={t("oversight.reportView.namedRecord.title")}>
      <span className="block">{t("oversight.reportView.namedRecord.body")}</span>
      <span className="mt-1 block">
        <ActionLink href="/requests/new">{t("oversight.reportView.namedRecord.action")}</ActionLink>
      </span>
    </Notice>
  ) : null;
  const notShared =
    doc.triageTimes === "not_shared" ? (
      <Notice kind="warning" role="note" title={t("oversight.reportView.notShared")} />
    ) : null;

  return (
    <PageShell variant="list">
      {head(
        words.title(doc.titleKey),
        <Actions
          doc={doc}
          isPending={record.isPending}
          onExport={exportAs}
          onPrint={printIt}
          onSchedule={() => routeSheet.open("report-schedule")}
        />,
      )}
      {doc.canExport ? (
        <p className="text-xs text-muted">{t("oversight.reportView.printNote")}</p>
      ) : null}
      <div className="space-y-6">
        <ReportSheet
          aside={
            named || notShared ? (
              <div className="space-y-3 print:hidden">
                {notShared}
                {named}
              </div>
            ) : undefined
          }
          doc={doc}
          session={session}
        />
      </div>
      {/* The copy that prints: outside the shell, so nothing but the report reaches paper. */}
      {createPortal(
        <div className="print-only">
          <ReportSheet doc={doc} session={session} />
        </div>,
        document.body,
      )}
      {scheduling ? (
        <ReportScheduleSheet reportId={doc.reportId} session={session} onClose={routeSheet.close} />
      ) : null}
    </PageShell>
  );
}
