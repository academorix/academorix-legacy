import type { ExportFilterValue, OversightSession, ReportFormat } from "@academorix/oversight-api";
import { ArrowDownToLine, ChevronDown, Printer } from "@gravity-ui/icons";
import { Button, Dropdown, Label } from "@heroui/react";
import { useEffect, useRef, useState } from "react";

import {
  ExportStatusSheet,
  useExportRun,
  type ExportRun,
  type ExportStart,
} from "@/components/export-run";
import { MenuButton } from "@/components/menu-button";
import { PrintSheet } from "@/components/print-sheet";
import { useReportPrint } from "@/components/report-print";
import { useI18n } from "@/lib/i18n";

/*
 * The one Export control of the list and figure screens (the pattern of Cases, Participation and
 * the audit log): a secondary small button that opens a menu (docs/standards/ui.md: Export is a
 * menu item under permission) and is there only when the server says the official may export
 * (`session.can.exportReports`). "Download as CSV" asks the server for the file (`useExportRun`: an
 * export job made from the rows the screen shows, cut to the official's reach and suppressed as the
 * screen is, one line in the exports log and one in the audit log) and saves it when it is ready; the
 * status sheet says where it stands. "Print or save as PDF" asks for the PDF the same way (so it is
 * recorded and guarded) and opens the print dialogue on a print page made from the same table
 * (`components/print-sheet.tsx`: A4, the authority and the as-of line at the head, no app chrome).
 * `filters` narrow the file as the screen is narrowed (the surface's own filter keys). A sensitive
 * surface asks for the step-up first (staff, safeguarding).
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
  | "contract"
  | "cases";

/** The id the server knows a screen's export by (Cases is a catalogue report's own). */
const surfaceIdOf = (surface: ExportSurface) =>
  surface === "cases" ? "cases_enforcement" : `export_${surface}`;

export interface ExportTable {
  head: readonly string[];
  rows: readonly (readonly string[])[];
}

export interface SurfaceExport extends ExportRun {
  /** The server's answer about the official, never worked out here. */
  allowed: boolean;
  /** Asks for the file; the screen's filters are added. */
  run: (format: ReportFormat, options?: ExportStart) => void;
}

/**
 * What an export does, for a button of its own or a menu item (the Export button below, a
 * figure's "Download as CSV"): the run over the server's export job. The owner of the hook mounts
 * `<ExportStatusSheet run={exporting} />` so the status has a place.
 */
export function useSurfaceExport(
  session: OversightSession,
  surface: ExportSurface,
  options: {
    filters?: Readonly<Record<string, ExportFilterValue>>;
    onPrint?: () => void;
  } = {},
): SurfaceExport {
  const { td } = useI18n();
  const id = surfaceIdOf(surface);
  const report = td(`oversight.report.${id}.title`, id);
  const run = useExportRun(id, report, { onPrint: options.onPrint });
  return {
    ...run,
    allowed: session.can.exportReports,
    run: (format, start = {}) =>
      run.start(format, { ...(options.filters ? { filters: options.filters } : {}), ...start }),
  };
}

export function ExportMenu({
  session,
  surface,
  build,
  filters,
}: {
  session: OversightSession;
  surface: ExportSurface;
  /** What the screen shows right now as a table (for the print page), or `null` while it has nothing. */
  build: (() => ExportTable) | null;
  /** The surface's own filters, as the screen has them set (`EXPORT_SURFACES[surface].filters`). */
  filters?: Readonly<Record<string, ExportFilterValue>>;
}) {
  const { t } = useI18n();
  const exporting = useSurfaceExport(session, surface, { filters });
  const print = useReportPrint();
  // The table being printed: mounted as the print page, printed once it is in the document, and
  // taken away when the dialogue is done (printed or cancelled).
  const [sheet, setSheet] = useState<ExportTable | null>(null);
  const { printing, donePrinting } = exporting;
  useEffect(() => {
    if (!printing || !build) return;
    setSheet(build());
    donePrinting();
  }, [printing, build, donePrinting]);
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
  const label = t("oversight.export.label", { report: exporting.report });
  return (
    <>
      <MenuButton
        label={label}
        renderTrigger={(open) => (
          <Button
            aria-label={label}
            isPending={exporting.isPending}
            size="sm"
            variant="secondary"
            onPress={open}
          >
            {t("oversight.export")}
            <ChevronDown aria-hidden className="size-4" />
          </Button>
        )}
      >
        <Dropdown.Item
          id="csv"
          textValue={t("oversight.export.csv")}
          onAction={() => exporting.run("csv")}
        >
          <ArrowDownToLine aria-hidden className="size-4" />
          <Label>{t("oversight.export.csv")}</Label>
        </Dropdown.Item>
        {build ? (
          <Dropdown.Item
            id="pdf"
            textValue={t("oversight.export.pdf")}
            onAction={() => exporting.run("pdf", { after: "print" })}
          >
            <Printer aria-hidden className="size-4" />
            <Label>{t("oversight.export.pdf")}</Label>
          </Dropdown.Item>
        ) : null}
      </MenuButton>
      <ExportStatusSheet run={exporting} />
      {sheet ? <PrintSheet session={session} table={sheet} title={exporting.report} /> : null}
    </>
  );
}
