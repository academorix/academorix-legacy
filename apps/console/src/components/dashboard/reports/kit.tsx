import type { ReportCatalog, ReportExport } from "@academorix/api";
import { useExportReport } from "@academorix/api/react";
import {
  REPORT_PERIODS,
  formatMoney,
  type ReportCell,
  type ReportColumn,
  type ReportFilters,
  type ReportTable,
} from "@academorix/domain";
import { roleCan } from "@academorix/iam";
import { ArrowDownToLine, Printer } from "@gravity-ui/icons";
import { Button, Table } from "@heroui/react";
import type { ReactNode } from "react";
import { Link } from "react-router";

import { useConsoleSession } from "@/lib/console-session";

import { Bound } from "../commerce/kit";
import { runWithToast } from "../crud";

/*
 * Shared pieces for Reports & exports and Attendance analytics: permissions, formatting,
 * the filter controls, the "Show as table" table, CSV download and the print layout.
 */

export function useReportsCan() {
  const { me } = useConsoleSession();
  const role = me?.consoleRole ?? null;
  return {
    view: roleCan(role, "reports.view"),
    finance: roleCan(role, "reports.finance"),
    export: roleCan(role, "reports.export"),
  };
}

/** A 0–1 share as a whole percent ("—" when there's nothing to divide). */
export const pct = (x: number | null | undefined) =>
  x === null || x === undefined ? "—" : `${Math.round(x * 100)}%`;

export function cellText(c: ReportCell, col: ReportColumn, currency: string | null): string {
  if (c === null) return "—";
  if (col.kind === "percent" && typeof c === "number") return pct(c);
  if (col.kind === "money" && typeof c === "number")
    return formatMoney({ amountMinor: c, currency: currency ?? "AED" });
  if (col.kind === "number" && typeof c === "number") return c.toLocaleString("en");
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
  const o = catalog?.options;
  const teams = (o?.teams ?? []).filter(
    (t) =>
      (!value.branchScopeId || t.branchScopeId === value.branchScopeId) &&
      (!value.sportKey || t.sportKey === value.sportKey),
  );
  return (
    <div className="grid w-72 gap-3">
      <Bound
        field={{
          name: "branch",
          label: "Branch",
          kind: "select",
          options: [{ id: "", label: "All branches" }, ...(o?.branches ?? [])],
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
          label: "Sport",
          kind: "select",
          options: [{ id: "", label: "All sports" }, ...(o?.sports ?? [])],
        }}
        value={value.sportKey ?? ""}
        onChange={(v) => onChange({ ...value, sportKey: (v as string) || null, teamId: null })}
      />
      {team ? (
        <Bound
          field={{
            name: "team",
            label: "Team",
            kind: "select",
            options: [{ id: "", label: "All teams" }, ...teams],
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

export const PERIOD_OPTIONS = REPORT_PERIODS.map((p) => ({ id: p.id, label: p.label }));

export function PeriodSelect({
  value,
  onChange,
}: {
  value: ReportFilters["period"];
  onChange: (p: ReportFilters["period"]) => void;
}) {
  return (
    <div className="w-44">
      <Bound
        field={{ name: "period", label: "Period", kind: "select", options: PERIOD_OPTIONS }}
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
}: {
  table: ReportTable;
  caption: string;
  /** Link the first cell of a row (drill-down). */
  rowHref?: (i: number) => string | null;
  rowKeys?: readonly string[];
}) {
  if (table.rows.length === 0)
    return <p className="type-small text-muted">No rows for these filters.</p>;
  return (
    <Table variant="secondary">
      <Table.ScrollContainer>
        <Table.Content aria-label={caption} className="min-w-[560px]">
          <Table.Header>
            {table.columns.map((c, i) => (
              <Table.Column
                key={c.key}
                className={i ? "text-end" : undefined}
                isRowHeader={i === 0}
              >
                {c.label}
              </Table.Column>
            ))}
          </Table.Header>
          <Table.Body>
            {table.rows.map((r, i) => (
              <Table.Row key={rowKeys?.[i] ?? i} id={rowKeys?.[i] ?? String(i)}>
                {table.columns.map((c, j) => {
                  const text = cellText(r[j] ?? null, c, table.currency);
                  const href = j === 0 ? rowHref?.(i) : null;
                  return (
                    <Table.Cell
                      key={c.key}
                      className={j ? "type-data text-end whitespace-nowrap" : undefined}
                    >
                      {href ? (
                        <Link className="text-link underline-offset-4 hover:underline" to={href}>
                          {text}
                        </Link>
                      ) : (
                        text
                      )}
                    </Table.Cell>
                  );
                })}
              </Table.Row>
            ))}
          </Table.Body>
        </Table.Content>
      </Table.ScrollContainer>
    </Table>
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
  return (
    <div>
      {chart}
      <details className="mt-3 text-sm print:hidden">
        <summary className="type-small cursor-pointer text-muted select-none">
          Show as table
        </summary>
        <div className="mt-2">
          <ReportDataTable caption={caption} table={table} />
        </div>
      </details>
    </div>
  );
}

// --- export + print -----------------------------------------------------------------------

export function downloadCsv(x: ReportExport) {
  // BOM so Excel opens UTF-8 (Arabic names) correctly.
  const blob = new Blob(["﻿", x.csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = x.filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ExportButtons({
  input,
  canExport,
}: {
  input: Parameters<ReturnType<typeof useExportReport>["mutateAsync"]>[0];
  canExport: boolean;
}) {
  const ex = useExportReport();
  return (
    <div className="flex items-center gap-2 print:hidden">
      <Button size="sm" variant="secondary" onPress={() => window.print()}>
        <Printer aria-hidden className="size-4" />
        Print / PDF
      </Button>
      {canExport ? (
        <Button
          isPending={ex.isPending}
          size="sm"
          variant="secondary"
          onPress={() =>
            void runWithToast(() => ex.mutateAsync(input).then(downloadCsv), "CSV downloaded")
          }
        >
          <ArrowDownToLine aria-hidden className="size-4" />
          Export CSV
        </Button>
      ) : null}
    </div>
  );
}

/**
 * Print-to-PDF: only the report root prints — the console shell, filters and buttons
 * don't. A4, with the report's own header (title, scope, generated at).
 */
export function PrintStyles() {
  return (
    <style>{`
@media print {
  @page { size: A4; margin: 14mm; }
  body * { visibility: hidden !important; }
  .report-print, .report-print * { visibility: visible !important; }
  .report-print { position: absolute; inset: 0 auto auto 0; width: 100%; }
  .report-print details { display: block; }
  .report-print details > summary { display: none; }
  .report-print .print\\:hidden { display: none !important; }
}
`}</style>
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
  const me = useConsoleSession().me;
  const academy = me?.memberships.find((m) => m.tenant.id === me.activeTenantId)?.tenant.name;
  return (
    <header className="mb-4 hidden border-b border-separator pb-2 print:block">
      <p className="type-label text-muted">{academy ? `${academy} · Academorix` : "Academorix"}</p>
      <h1 className="text-xl font-semibold">{title}</h1>
      <p className="type-small text-muted">
        {scope} · generated {new Date(generatedAt).toLocaleString("en")}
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
          <span
            aria-hidden
            className="inline-block size-2.5 rounded-sm"
            style={{ background: s.color }}
          />
          {s.label}
        </li>
      ))}
    </ul>
  );
}
