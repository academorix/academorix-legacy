import type { OversightSession, ReportDocument, ReportFormat } from "@academorix/oversight-api";
import { isApiError } from "@academorix/oversight-api";
import { useReport } from "@academorix/oversight-api/react";
import { Calendar, ChevronDown, Printer } from "@gravity-ui/icons";
import { Button, Dropdown, Label } from "@heroui/react";
import { useEffect, useEffectEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useParams } from "react-router";

import { ExportStatusSheet, useExportRun } from "@/components/export-run/export-run";
import { EmptyState } from "@/components/kit-console/empty-state";
import { PageShell } from "@/components/kit-console/page-header";
import { SubPageHeader } from "@/components/kit-console/sub-page-header";
import { LoadError, Loading } from "@/components/kit/kit";
import { MenuButton } from "@/components/menu-button/menu-button";
import { Notice } from "@/components/notice/notice";
import { ActionLink } from "@/components/pressable/pressable";
import { ReportSheet } from "@/components/report-document/report-document";
import { useReportPrint } from "@/components/report-print/report-print";
import { ReportScheduleSheet } from "@/components/report-schedule-sheet/report-schedule-sheet";
import { useRouteSheet } from "@/functions/drawer.function";
import { useI18n } from "@/components/i18n/i18n";
import { useReportWords } from "@/components/report-words/report-words";

/*
 * One report (design canvas, board CcReports; the pages follow CcMinisterReportP1 and P2): the
 * report drawn from its data on screen and on paper, with the three things an official does to
 * it. Printing or saving as PDF asks the server for the PDF first (the export job writes the line
 * of the exports log and of the audit log) and only then opens the browser's print dialogue. A CSV
 * or a workbook is the server's file, saved when it is ready: cut and suppressed as the screen is.
 * Scheduling opens the schedule sheet over the page. A report about staff
 * counts adults only: the named record is asked for through a named record request.
 */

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
  const print = useReportPrint();
  const words = useReportWords();
  // The file is the server's; a PDF is asked for first (recorded and guarded) and the print page opens once it is ready.
  const exportRun = useExportRun(reportId, words.title(reportId));
  const { printing, donePrinting } = exportRun;
  const printNow = useEffectEvent(() => print());
  useEffect(() => {
    if (!printing) return;
    donePrinting();
    printNow();
  }, [printing, donePrinting]);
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
          <LoadError error={report.error} onRetry={() => void report.refetch()} />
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

  const exportAs = (format: ReportFormat) => exportRun.start(format);
  const printIt = () => exportRun.start("pdf", { after: "print" });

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
          isPending={exportRun.isPending}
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
      <ExportStatusSheet run={exportRun} />
      {scheduling ? (
        <ReportScheduleSheet reportId={doc.reportId} session={session} onClose={routeSheet.close} />
      ) : null}
    </PageShell>
  );
}
