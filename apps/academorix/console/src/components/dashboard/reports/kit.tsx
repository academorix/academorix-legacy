import { formatNumber } from "@/components/dashboard/format";
import type { ReportCatalog } from "@academorix/api";
import {
  useExportReport,
  useFlag,
  useRecordReportPrint,
  useReportCatalog,
} from "@academorix/api/react";
import {
  REPORT_EXPORT_GUARD_FLAG,
  REPORT_PERIODS,
  formatMoney,
  reportDefinition,
  type ReportCell,
  type ReportColumn,
  type ReportFilters,
  type ReportPeriod,
  type ReportTable,
} from "@academorix/domain";
import { roleCan } from "@academorix/iam";
import { ArrowDownToLine, Printer } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState, type ReactNode } from "react";
import { Link } from "react-router";

import { InlineDisclosure } from "@/components/platform/disclosure-section";
import { SummaryTable } from "@/components/platform/summary-table";

import { useConsoleSession } from "@/components/console-session/console-session";
import { useI18n, useT } from "@/components/i18n/i18n";
import { useAcademyDefaults } from "@/hooks/use-academy-defaults";

import { Bound } from "../commerce/kit";
import { exportQueuedMessage } from "../notifications/running-jobs";
import { ExportReasonDialog } from "./export-reason-dialog";
import {
  exportAsksReason,
  printAsksReason,
  printRecordedFirst,
  serverAsksReason,
  type ExportOutput,
} from "./export-reason-model";
import { PRINT_LOCK_ATTRIBUTE, printOnce, usePrintLock } from "./print-lock";
import { notify } from "@/components/platform/notify";
import { useAllOfLevel } from "@academorix/tenancy";
import { Mark } from "@/components/platform/mark";

/*
 * Shared pieces for Reports & exports and Attendance analytics: permissions, formatting,
 * the filter controls, the "Show as table" table, CSV download and the print layout.
 */

/**
 * What the caller may do with reports. `finance`, `export` and `schedule` are the server's own
 * answer (the catalogue's `can`, the same query the catalogue page reads, so no extra request);
 * false until it answers. `view`, `history` and `onboarding` have no server flag and stay a
 * presentation hint (every read and write is re-checked by the server). `loaded` is true once the
 * catalogue answered or failed, so a screen can wait instead of flashing "no access".
 */
export function useReportsCan() {
  const { me } = useConsoleSession();
  const role = me?.consoleRole ?? null;
  const view = roleCan(role, "reports.view");
  const catalog = useReportCatalog(view);
  const can = catalog.data?.can;
  return {
    view,
    finance: can?.finance ?? false,
    export: can?.export ?? false,
    schedule: can?.schedule ?? false,
    loaded: !view || !!can || catalog.isError,
    /** The exports history reads the audit log. */
    history: roleCan(role, "audit.view"),
    /** The onboarding funnel (row 12.14) is the academy owner's / admin's. */
    onboarding: roleCan(role, "settings.tenant.edit"),
  };
}

/** A report's title and description in the UI language (the domain's English as fallback). */
export function useReportText() {
  const t = useT();
  return {
    title: (key: string, fallback: string) =>
      t.dynamic(`console.ops.reports.def.${key}.title`, fallback),
    description: (key: string, fallback: string) =>
      t.dynamic(`console.ops.reports.def.${key}.description`, fallback),
  };
}

/** A 0–1 share as a whole percent ("—" when there's nothing to divide). */
export const pct = (x: number | null | undefined) =>
  x === null || x === undefined ? "—" : `${Math.round(x * 100)}%`;

/** `currency`: the table's own, else the academy's (the caller resolves it). */
export function cellText(c: ReportCell, col: ReportColumn, currency: string): string {
  if (c === null) return "—";
  if (col.kind === "percent" && typeof c === "number") return pct(c);
  if (col.kind === "money" && typeof c === "number")
    return formatMoney({ amountMinor: c, currency });
  if (col.kind === "number" && typeof c === "number") return formatNumber(c);
  return String(c);
}

// --- filters ------------------------------------------------------------------------------

export function ReportFilterFields({
  catalog,
  value,
  onChange,
  team = true,
}: {
  catalog: ReportCatalog | undefined;
  value: ReportFilters;
  onChange: (f: ReportFilters) => void;
  team?: boolean;
}) {
  const t = useT();
  const allOf = useAllOfLevel();
  const o = catalog?.options;
  const teams = (o?.teams ?? []).filter(
    (tm) =>
      (!value.branchScopeId || tm.branchScopeId === value.branchScopeId) &&
      (!value.sportKey || tm.sportKey === value.sportKey),
  );
  return (
    <div className="grid w-72 gap-3">
      <Bound
        field={{
          name: "branch",
          label: t("console.ops.reports.filter.branch"),
          kind: "select",
          options: [
            { id: "", label: allOf("branch", t("console.ops.reports.filter.allBranches")) },
            ...(o?.branches ?? []),
          ],
        }}
        value={value.branchScopeId ?? ""}
        onChange={(v) =>
          onChange({
            ...value,
            branchScopeId: ((v as string) || null) as ReportFilters["branchScopeId"],
            teamId: null,
          })
        }
      />
      <Bound
        field={{
          name: "sport",
          label: t("console.ops.reports.filter.sport"),
          kind: "select",
          options: [
            { id: "", label: t("console.ops.reports.filter.allSports") },
            ...(o?.sports ?? []),
          ],
        }}
        value={value.sportKey ?? ""}
        onChange={(v) => onChange({ ...value, sportKey: (v as string) || null, teamId: null })}
      />
      {team ? (
        <Bound
          field={{
            name: "team",
            label: t("console.ops.reports.filter.team"),
            kind: "select",
            options: [
              { id: "", label: allOf("team", t("console.ops.reports.filter.allTeams")) },
              ...teams,
            ],
          }}
          value={value.teamId ?? ""}
          onChange={(v) =>
            onChange({ ...value, teamId: ((v as string) || null) as ReportFilters["teamId"] })
          }
        />
      ) : null}
    </div>
  );
}

export const filterCount = (f: ReportFilters) =>
  [f.branchScopeId, f.sportKey, f.teamId].filter(Boolean).length;

/**
 * The report periods with their labels in the UI language. `withCustom` adds "Custom dates": only
 * a screen that also draws the two day fields asks for it (the report page does).
 */
export function usePeriodOptions(withCustom = false) {
  const t = useT();
  const options: { id: ReportPeriod; label: string }[] = REPORT_PERIODS.map((p) => ({
    id: p.id,
    label: t.dynamic(`console.ops.reports.period.${p.id}`, p.label),
  }));
  return withCustom
    ? [...options, { id: "custom" as const, label: t("console.ops.reports.period.custom") }]
    : options;
}

export function PeriodSelect({
  value,
  onChange,
  custom = false,
}: {
  value: ReportFilters["period"];
  onChange: (p: ReportFilters["period"]) => void;
  /** Offer "Custom dates" (the caller draws the from and to fields). */
  custom?: boolean;
}) {
  const t = useT();
  const options = usePeriodOptions(custom);
  return (
    <div className="w-44">
      <Bound
        field={{
          name: "period",
          label: t("console.ops.reports.filter.period"),
          kind: "select",
          options,
        }}
        value={value}
        onChange={(v) => onChange(v as ReportFilters["period"])}
      />
    </div>
  );
}

// --- tables -------------------------------------------------------------------------------

export function ReportDataTable({
  table,
  caption,
  rowHref,
  rowKeys,
  headerOf,
}: {
  table: ReportTable;
  caption: string;
  /** Link the first cell of a row (drill-down). */
  rowHref?: (i: number) => string | null;
  rowKeys?: readonly string[];
  /** A column's header in the UI language; the server's own label when absent. */
  headerOf?: (column: ReportColumn) => string;
}) {
  const t = useT();
  const academyCurrency = useAcademyDefaults().currency;
  if (table.rows.length === 0)
    return <p className="type-small text-muted">{t("console.ops.reports.noRows")}</p>;
  const rows = table.rows as ReportCell[][];
  return (
    <SummaryTable
      caption={caption}
      getRowId={(_, i) => rowKeys?.[i] ?? String(i)}
      rows={rows}
      columns={table.columns.map((c, j) => ({
        id: c.key,
        header: headerOf ? headerOf(c) : c.label,
        align: j ? "end" : "start",
        cell: (r: ReportCell[], i: number) => {
          const text = cellText(r[j] ?? null, c, table.currency ?? academyCurrency);
          const href = j === 0 ? rowHref?.(i) : null;
          return href ? (
            <Link className="text-link underline-offset-4 hover:underline" to={href}>
              {text}
            </Link>
          ) : (
            text
          );
        },
      }))}
    />
  );
}

/** A chart with its accessible "Show as table" alternative. */
export function ChartWithTable({
  chart,
  table,
  caption,
}: {
  chart: ReactNode;
  table: ReportTable;
  caption: string;
}) {
  const t = useT();
  return (
    <div>
      {chart}
      <InlineDisclosure
        className="mt-3 type-small print:hidden"
        label={t("console.ops.reports.showAsTable")}
      >
        <div className="mt-2">
          <ReportDataTable caption={caption} table={table} />
        </div>
      </InlineDisclosure>
    </div>
  );
}

// --- export + print -----------------------------------------------------------------------

/**
 * Print or save as PDF, and the CSV export — both under `reports.export` (the server's answer,
 * `canExport`). The CSV is a background job (row 20.14): the press answers at once, the bell's
 * "Running" group follows it and the finished job offers the file there, audited as
 * `report.exported`. Print is the browser's: the page prints as A4 through `PrintStyles`.
 *
 * ACA-3228 (flag `reports.exportGuard`): when the rows name people, both the CSV and Print open
 * "Why do you need it?" first. The server checks the reason, asks for the passkey ("Confirm it's
 * you" opens on `step_up_required` and sends the request again) and keeps the reason on the
 * `report.exported` record (format `print` for a print); the print window opens only after the
 * server recorded it, and the browser's own print stays locked meanwhile (`usePrintLock`).
 * `rows`, `report` and `scope` are the run on screen, for the dialog's words only.
 *
 * The flag is guarded by default everywhere (ACA-4005), and the server's answer wins over the
 * console's read of it: a press that skipped the dialog and is refused with
 * `reports_export_reason_required` opens the dialog instead of an error, and a print of rows that
 * name people is recorded by the server before the window opens even while the console reads the
 * guard off, so no unguarded path is left when the server is guarded.
 */
export function ExportButtons({
  input,
  canExport,
  rows,
  report,
  scope,
}: {
  input: Parameters<ReturnType<typeof useExportReport>["mutateAsync"]>[0];
  canExport: boolean;
  rows?: number;
  report?: string;
  scope?: string;
}) {
  const t = useT();
  const ex = useExportReport();
  const pr = useRecordReportPrint();
  const guardOn = useFlag(REPORT_EXPORT_GUARD_FLAG);
  const [asking, setAsking] = useState(false);
  // Kept while the dialog closes, so its words don't change under the closing animation.
  const [output, setOutput] = useState<Extract<ExportOutput, "csv" | "print">>("csv");
  // The server asked for a reason the console's read of the flag did not (ACA-4005): from then on
  // this page asks first, whatever the flag read says.
  const [serverAsked, setServerAsked] = useState(false);
  const asks = serverAsked || exportAsksReason(guardOn, input.key, input.groupBy);
  const printAsks = serverAsked || printAsksReason(guardOn, input.key, input.groupBy);
  // Locked whatever the member's role: without `reports.export` there is no print of these rows.
  usePrintLock(printAsks);
  if (!canExport) return null;
  const ask = (o: "csv" | "print") => {
    setOutput(o);
    setAsking(true);
  };
  /** A press without the dialog; a server that asks for a reason opens the dialog instead. */
  const unasked = async (o: "csv" | "print", send: () => Promise<void>) => {
    try {
      await send();
    } catch (e) {
      if (serverAsksReason(e)) {
        setServerAsked(true);
        ask(o);
        return;
      }
      notify.apiError(e);
    }
  };
  const print = () => {
    if (printAsks) return ask("print");
    if (!printRecordedFirst(input.key, input.groupBy)) return window.print();
    void unasked("print", async () => {
      await pr.mutateAsync(input);
      window.print();
    });
  };
  return (
    <div className="flex items-center gap-2 print:hidden">
      <Button isPending={pr.isPending} size="sm" variant="secondary" onPress={print}>
        <Printer aria-hidden className="size-4" />
        {t("console.ops.reports.printPdf")}
      </Button>
      <Button
        isPending={ex.isPending}
        size="sm"
        variant="secondary"
        onPress={() =>
          asks
            ? ask("csv")
            : void unasked("csv", async () => {
                await ex.mutateAsync(input);
                notify.success(exportQueuedMessage(t));
              })
        }
      >
        <ArrowDownToLine aria-hidden className="size-4" />
        {t("console.ops.reports.exportCsv")}
      </Button>
      {asks || printAsks ? (
        <ExportReasonDialog
          groupBy={input.groupBy}
          isOpen={asking}
          output={output}
          report={report ?? reportDefinition(input.key).title}
          reportKey={input.key}
          rows={rows}
          scope={scope}
          onExport={async (reason) => {
            if (output === "print") {
              await pr.mutateAsync({ ...input, reason });
              // After the dialog has closed, so the print window sees the report alone.
              window.requestAnimationFrame(() => window.requestAnimationFrame(printOnce));
              return;
            }
            await ex.mutateAsync({ ...input, reason });
            notify.success(exportQueuedMessage(t));
          }}
          onOpenChange={setAsking}
        />
      ) : null}
    </div>
  );
}

/**
 * Print-to-PDF: only the report root prints — the console shell, filters and buttons
 * don't. A4, with the report's own header (title, scope, generated at).
 */
export function PrintStyles() {
  const t = useT();
  // ACA-3228: while the page is locked for print (`usePrintLock`), the browser's own print shows
  // this line instead of the report; the Print button, after the reason step, prints the report.
  const locked = `html[${PRINT_LOCK_ATTRIBUTE}]`;
  return (
    <>
      <style>{`
@media print {
  @page { size: A4; margin: 14mm; }
  body * { visibility: hidden !important; }
  .report-print, .report-print * { visibility: visible !important; }
  .report-print { position: absolute; inset: 0 auto auto 0; width: 100%; }
  .report-print details { display: block; }
  .report-print details > summary { display: none; }
  .report-print .print\\:hidden { display: none !important; }
  ${locked} .report-print, ${locked} .report-print * { visibility: hidden !important; }
  ${locked} .report-print-locked { display: block !important; visibility: visible !important; position: absolute; inset: 0 auto auto 0; }
}
`}</style>
      <p aria-hidden className="report-print-locked hidden">
        {t("console.reportsExport.dialog.printLocked")}
      </p>
    </>
  );
}

export function PrintHeader({
  title,
  scope,
  generatedAt,
}: {
  title: string;
  scope: string;
  generatedAt: string;
}) {
  // The academy's own name (never a demo tenant's) on the printout.
  const { t, format } = useI18n();
  const me = useConsoleSession().me;
  const academy = me?.memberships.find((m) => m.tenant.id === me.activeTenantId)?.tenant.name;
  return (
    <header className="mb-4 hidden border-b border-separator pb-2 print:block">
      <p className="type-label text-muted">{academy ? `${academy} · Academorix` : "Academorix"}</p>
      <h1 className="type-h3 font-semibold">{title}</h1>
      <p className="type-small text-muted">
        {scope} · {t("console.ops.reports.generated", { time: format.dateTime(generatedAt) })}
      </p>
    </header>
  );
}

/**
 * Series colours in a fixed order (never cycled — dataviz rules). The theme's chart tokens
 * are one hue stepped in lightness; chart-4/5 run off the top of the ramp in dark mode, so
 * two-series charts use chart-1 + chart-3 (0.24 L apart) and a third series is neutral.
 */
export const SERIES_COLOR = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--muted)",
] as const;

export function Legend({ items }: { items: readonly { label: string; color: string }[] }) {
  return (
    <ul className="type-small mt-2 flex flex-wrap gap-4 text-muted">
      {items.map((s) => (
        <li key={s.label} className="inline-flex items-center gap-1.5">
          <Mark className="inline-block size-2.5" style={{ background: s.color }} />
          {s.label}
        </li>
      ))}
    </ul>
  );
}
