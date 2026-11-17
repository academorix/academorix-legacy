import type { OversightSession } from "@academorix/oversight-api";
import { useRecordReportExport } from "@academorix/oversight-api/react";
import { ArrowDownToLine, ChevronDown, Printer } from "@gravity-ui/icons";
import { Button, Dropdown, Label } from "@heroui/react";
import { useEffect, useRef, useState } from "react";

import { MenuButton } from "@/components/menu-button";
import { PrintSheet } from "@/components/print-sheet";
import { useReportPrint } from "@/components/report-print";
import { downloadText } from "@/lib/download";
import { useI18n } from "@/lib/i18n";
import { notify } from "@/lib/notify";

/*
 * The one Export control of the list and figure screens (the pattern of Cases, Participation and
 * the audit log): a secondary small button that opens a menu (docs/standards/ui.md: Export is a
 * menu item under permission) and is there only when the server says the official may export
 * (`session.can.exportReports`). Choosing "Download as CSV" records the export (one line of the
 * exports log and one of the audit log, written by the server) and then saves a sample file
 * made from what the screen already shows, so a figure that was cut or banded is cut or banded in
 * the file too. "Print or save as PDF" records the export as a PDF and opens the print dialogue on
 * a print page made from the same table (`components/print-sheet.tsx`: A4, the authority and the
 * as-of line at the head, no app chrome). The demo makes no other file.
 */

export type ExportSurface =
  | "register"
  | "overview"
  | "national"
  | "compare"
  | "corrective"
  | "safeguarding"
  | "rulebook"
  | "roles"
  | "approvals"
  | "bands"
  | "cases";

/** The id `recordReportExport` knows a screen's export by (Cases is a catalogue report's own). */
const reportIdOf = (surface: ExportSurface) =>
  surface === "cases" ? "cases_enforcement" : `export_${surface}`;

export interface ExportTable {
  head: readonly string[];
  rows: readonly (readonly string[])[];
}

/** A cell as CSV: quoted when it needs it, and never read back as a formula. */
function cell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export function toCsv({ head, rows }: ExportTable): string {
  // A byte-order mark so a spreadsheet opens Arabic text as UTF-8.
  return `\uFEFF${[head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n")}\r\n`;
}

/**
 * What an export does, for a button of its own or a menu item (the Export button below, a
 * figure's "Download as CSV"): records the export through the server, then saves the sample file.
 * `allowed` is the server's answer about the official, never worked out here.
 */
export function useSurfaceExport(session: OversightSession, surface: ExportSurface) {
  const { t, td } = useI18n();
  const record = useRecordReportExport();
  const id = reportIdOf(surface);
  const report = td(`oversight.report.${id}.title`, id);
  return {
    allowed: session.can.exportReports,
    isPending: record.isPending,
    report,
    run: (build: () => ExportTable, fileName: string) =>
      record.mutate(
        { reportId: id, format: "csv" },
        {
          onSuccess: () => {
            downloadText(`${fileName}.csv`, toCsv(build()));
            notify.success(t("oversight.export.recorded", { report }));
          },
          onError: () => notify.error(t("oversight.export.failed")),
        },
      ),
  };
}

export function ExportMenu({
  session,
  surface,
  build,
  fileName,
}: {
  session: OversightSession;
  surface: ExportSurface;
  /** What the screen shows right now as a table, or `null` while it has nothing to export. */
  build: (() => ExportTable) | null;
  /** The file's name without its ending. */
  fileName: string;
}) {
  const { t } = useI18n();
  const exporting = useSurfaceExport(session, surface);
  const record = useRecordReportExport();
  const print = useReportPrint();
  // The table being printed: mounted as the print page, printed once it is in the document, and
  // taken away when the dialogue is done (printed or cancelled).
  const [sheet, setSheet] = useState<ExportTable | null>(null);
  const printNow = useRef(print);
  printNow.current = print;
  useEffect(() => {
    if (!sheet) return;
    const done = () => setSheet(null);
    window.addEventListener("afterprint", done, { once: true });
    printNow.current();
    return () => window.removeEventListener("afterprint", done);
  }, [sheet]);
  if (!exporting.allowed) return null;
  const printIt = () => {
    if (!build) return;
    record.mutate(
      { reportId: reportIdOf(surface), format: "pdf" },
      {
        onSuccess: () => {
          notify.success(t("oversight.export.printed", { report: exporting.report }));
          setSheet(build());
        },
        onError: () => notify.error(t("oversight.export.failed")),
      },
    );
  };
  const label = t("oversight.export.label", { report: exporting.report });
  const menu = (
    <MenuButton
      label={label}
      renderTrigger={(open) => (
        <Button
          aria-label={label}
          isDisabled={!build}
          isPending={exporting.isPending || record.isPending}
          size="sm"
          variant="secondary"
          onPress={open}
        >
          {t("oversight.export")}
          <ChevronDown aria-hidden className="size-4" />
        </Button>
      )}
    >
      {build ? (
        <Dropdown.Item
          id="csv"
          textValue={t("oversight.export.csv")}
          onAction={() => exporting.run(build, fileName)}
        >
          <ArrowDownToLine aria-hidden className="size-4" />
          <Label>{t("oversight.export.csv")}</Label>
        </Dropdown.Item>
      ) : null}
      {build ? (
        <Dropdown.Item id="pdf" textValue={t("oversight.export.pdf")} onAction={printIt}>
          <Printer aria-hidden className="size-4" />
          <Label>{t("oversight.export.pdf")}</Label>
        </Dropdown.Item>
      ) : null}
    </MenuButton>
  );
  return (
    <>
      {menu}
      {sheet ? <PrintSheet session={session} table={sheet} title={exporting.report} /> : null}
    </>
  );
}
