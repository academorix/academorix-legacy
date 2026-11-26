import { formatNumber } from "@/components/dashboard/format";
import type { ReportCatalog } from "@academorix/api";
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
import { Button } from "@heroui/react";
import { useMemo, useSyncExternalStore, type ReactNode } from "react";
import { Link } from "react-router";

import { InlineDisclosure } from "@/components/platform/disclosure-section";
import { SummaryTable } from "@/components/platform/summary-table";

import { useConsoleSession } from "@/lib/console-session";
import { useI18n, useT } from "@/lib/i18n";
import { useAcademyDefaults } from "@/lib/use-academy-defaults";

import { Bound } from "../commerce/kit";
import { runWithToast } from "../crud";
import { exportQueuedMessage } from "../notifications/running-jobs";
import { useAllOfLevel } from "@academorix/tenancy";
import { Mark } from "@/components/platform/mark";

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

/** The report periods with their labels in the UI language. */
export function usePeriodOptions() {
  const t = useT();
  return REPORT_PERIODS.map((p) => ({
    id: p.id,
    label: t.dynamic(`console.ops.reports.period.${p.id}`, p.label),
  }));
}

export function PeriodSelect({
  value,
  onChange,
}: {
  value: ReportFilters["period"];
  onChange: (p: ReportFilters["period"]) => void;
}) {
  const t = useT();
  const options = usePeriodOptions();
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
}: {
  table: ReportTable;
  caption: string;
  /** Link the first cell of a row (drill-down). */
  rowHref?: (i: number) => string | null;
  rowKeys?: readonly string[];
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
        header: c.label,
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
 * Print, and the CSV export — a background job (row 20.14): the press answers at once, the bell's
 * "Running" group follows it and the finished job offers the file there.
 */
export function ExportButtons({
  input,
  canExport,
}: {
  input: Parameters<ReturnType<typeof useExportReport>["mutateAsync"]>[0];
  canExport: boolean;
}) {
  const t = useT();
  const ex = useExportReport();
  return (
    <div className="flex items-center gap-2 print:hidden">
      <Button size="sm" variant="secondary" onPress={() => window.print()}>
        <Printer aria-hidden className="size-4" />
        {t("console.ops.reports.print")}
      </Button>
      {canExport ? (
        <Button
          isPending={ex.isPending}
          size="sm"
          variant="secondary"
          onPress={() => void runWithToast(() => ex.mutateAsync(input), exportQueuedMessage(t))}
        >
          <ArrowDownToLine aria-hidden className="size-4" />
          {t("console.ops.reports.exportCsv")}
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

// --- the reports index: groups and stars -----------------------------------------------------

/** The groups of the reports index, in the order the page shows them. */
export const REPORT_GROUPS = [
  {
    id: "attendance",
    title: "console.ops.reports.home.groupAttendance",
    hint: "console.ops.reports.home.groupAttendanceHint",
  },
  {
    id: "enrolment",
    title: "console.ops.reports.home.groupEnrolment",
    hint: "console.ops.reports.home.groupEnrolmentHint",
  },
  {
    id: "money",
    title: "console.ops.reports.home.groupMoney",
    hint: "console.ops.reports.home.groupMoneyHint",
  },
] as const;

export type ReportGroupId = (typeof REPORT_GROUPS)[number]["id"];

const STARS_KEY = "academorix.reports.starred";
const starListeners = new Set<() => void>();
const subscribeStars = (cb: () => void) => {
  starListeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    starListeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
};

/**
 * The reports (and saved views, as `saved:<id>`) a person stars on the index. Stored per person
 * and academy in this browser until the settings registry has a user-scope key for it (the
 * stars would then follow the person across devices); the write path is this hook alone, so
 * that swap touches nothing else. Other tabs arrive through the `storage` event.
 */
export function useReportStars() {
  const { me } = useConsoleSession();
  const key = `${STARS_KEY}.${me?.activeTenantId ?? "-"}.${me?.user.id ?? "-"}`;
  const raw = useSyncExternalStore(
    subscribeStars,
    () => {
      try {
        return window.localStorage.getItem(key) ?? "[]";
      } catch {
        return "[]";
      }
    },
    () => "[]",
  );
  const stars = useMemo((): readonly string[] => {
    try {
      const v: unknown = JSON.parse(raw);
      return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
    } catch {
      return [];
    }
  }, [raw]);
  const toggle = (id: string) => {
    const next = stars.includes(id) ? stars.filter((x) => x !== id) : [...stars, id];
    try {
      window.localStorage.setItem(key, JSON.stringify(next));
    } catch {
      /* storage blocked: the star is not kept */
    }
    for (const l of starListeners) l();
  };
  return { stars, isStarred: (id: string) => stars.includes(id), toggle };
}
