import type { OversightSession } from "@academorix/oversight-api";
import { useRecordReportExport } from "@academorix/oversight-api/react";
import { ArrowDownToLine, ChevronDown, Printer } from "@gravity-ui/icons";
import { Button, Dropdown, Label } from "@heroui/react";

import { MenuButton } from "@/components/menu-button";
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
 * the file too. "Print or save as PDF" is there only on a screen that has a print page. The demo
 * makes no other file.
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
  | "bands";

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
  const id = `export_${surface}`;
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
  print,
}: {
  session: OversightSession;
  surface: ExportSurface;
  /** What the screen shows right now as a table, or `null` while it has nothing to export. */
  build: (() => ExportTable) | null;
  /** The file's name without its ending. */
  fileName: string;
  /**
   * Only on a screen that has a print page (`useReportPrint`): adds "Print or save as PDF",
   * which records the export as a PDF and then opens the print dialogue.
   */
  print?: () => void;
}) {
  const { t } = useI18n();
  const exporting = useSurfaceExport(session, surface);
  const record = useRecordReportExport();
  if (!exporting.allowed) return null;
  const printIt = () =>
    record.mutate(
      { reportId: `export_${surface}`, format: "pdf" },
      {
        onSuccess: () => {
          notify.success(t("oversight.export.recorded", { report: exporting.report }));
          print?.();
        },
        onError: () => notify.error(t("oversight.export.failed")),
      },
    );
  const label = t("oversight.export.label", { report: exporting.report });
  return (
    <MenuButton
      label={label}
      renderTrigger={(open) => (
        <Button
          aria-label={label}
          isDisabled={!build && !print}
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
      {print ? (
        <Dropdown.Item id="pdf" textValue={t("oversight.export.pdf")} onAction={printIt}>
          <Printer aria-hidden className="size-4" />
          <Label>{t("oversight.export.pdf")}</Label>
        </Dropdown.Item>
      ) : null}
    </MenuButton>
  );
}
