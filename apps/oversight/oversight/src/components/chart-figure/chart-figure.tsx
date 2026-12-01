import { ArrowDownToLine, CircleQuestion, ListUl } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useId, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";

import { SummaryTable } from "@/components/kit-console/summary-table";
import type { SurfaceExport } from "@/components/export-menu/export-menu";
import { FigureMenu } from "@/components/figure-menu/figure-menu";
import { useI18n } from "@/components/i18n/i18n";

/*
 * The one wrapper of every chart (apps/academorix/docs/src/internal/standards/ui.md 5g.7, MUST): a chart is never alone. Under
 * it sit
 *   - one sentence that says what it shows, the key figure and the period (`summary`), which is
 *     also the figure's accessible description;
 *   - "Show as table", a visible toggle that swaps the chart for an accessible table of the same
 *     values (`table`: the cells are text the caller already made through `useFmt` and
 *     `usePrivacyText`, so a cut or banded figure is cut or banded here too);
 *   - the figure's own menu (board CcAiOff, "More for ..."), only when it has something to hold:
 *     the CSV of the table recorded as an export (`csv`), how the figure is worked out (`how`, a
 *     link to the explanation), and whatever else the screen adds (`extra`);
 *   - a worded key when the chart draws more than one series (`legend`): a shape and a word per
 *     series, never colour alone.
 * The chart itself is `children`, drawn by HeroUI Pro with the authority's mark or a band's status
 * colour (never the Academorix lime). Time runs left to right in every language: the caller wraps
 * the chart in `dir="ltr"`.
 */

export interface ChartTable {
  /** Column heads; the first names the row (a month, a score range), the rest are figures. */
  head: readonly string[];
  /** One row per point: the same cells as the head, already formatted. */
  rows: readonly (readonly string[])[];
}

export interface ChartLegendItem {
  label: string;
  /** The line's look: a solid stroke or a dashed one (a shape, so colour is never the only signal). */
  line: "solid" | "dashed";
}

export interface ChartMenuItem {
  id: string;
  label: string;
  icon?: ReactNode;
  onAction: () => void;
  isPending?: boolean;
}

/*
 * The table view's cell is a component of its own, defined once here (a component defined inside a screen is
 * a new component on every render). It takes its column's place from a small function made per render.
 */

function FigureCell({ row, index }: { row: { cells: readonly string[] }; index: number }) {
  return <span className={index === 0 ? undefined : "tabular-nums"}>{row.cells[index]}</span>;
}
const figureCellOf = (index: number) => (row: { cells: readonly string[] }) => (
  <FigureCell index={index} row={row} />
);

export function ChartFigure({
  title,
  summary,
  table,
  children,
  legend,
  csv,
  how,
  extra,
  menuLabel,
}: {
  /** The figure's name: the table's caption and the menu's button name. */
  title: string;
  /** One sentence: what the chart shows, the key figure and the period. */
  summary: string;
  table: ChartTable;
  children: ReactNode;
  legend?: readonly ChartLegendItem[];
  /**
   * Offer "Download as CSV" of the figure's table: the server makes the file (`useSurfaceExport` of
   * the screen, which also mounts the status sheet).
   */
  csv?: { exporting: SurfaceExport };
  /** The page that explains how the figure is worked out. */
  how?: string;
  /** More menu items (open the academies, ...). */
  extra?: readonly ChartMenuItem[];
  /** The menu button's name; "More for <title>" when absent. */
  menuLabel?: string;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [asTable, setAsTable] = useState(false);
  const summaryId = useId();
  const bodyId = useId();
  const toggle = () => setAsTable((v) => !v);
  const items: ChartMenuItem[] = [
    ...(extra ?? []),
    ...(csv?.exporting.allowed
      ? [
          {
            id: "csv",
            label: t("oversight.chart.csv"),
            icon: <ArrowDownToLine aria-hidden className="size-4" />,
            isPending: csv.exporting.isPending,
            onAction: () => csv.exporting.run("csv"),
          },
        ]
      : []),
    ...(how
      ? [
          {
            id: "how",
            label: t("oversight.chart.how"),
            icon: <CircleQuestion aria-hidden className="size-4" />,
            onAction: () => void navigate(how),
          },
        ]
      : []),
  ];
  // The menu holds the table switch only when it has other things too (a menu of one item is the
  // visible button again).
  const menu: ChartMenuItem[] = items.length
    ? [
        {
          id: "table",
          label: asTable ? t("oversight.chart.showChart") : t("oversight.chart.showTable"),
          icon: <ListUl aria-hidden className="size-4" />,
          onAction: toggle,
        },
        ...items,
      ]
    : [];
  return (
    <figure
      aria-describedby={summaryId}
      aria-label={title}
      className="m-0 min-w-0 space-y-3"
      data-chart-figure
    >
      <div id={bodyId}>
        {asTable ? (
          <SummaryTable
            caption={t("oversight.chart.table", { figure: title })}
            columns={table.head.map((header, i) => ({
              id: `c${i}`,
              header,
              align: i === 0 ? ("start" as const) : ("end" as const),
              cell: figureCellOf(i),
            }))}
            getRowId={(row) => row.id}
            minWidth={Math.max(240, table.head.length * 120)}
            rows={table.rows.map((cells, i) => ({ id: `r${i}`, cells }))}
          />
        ) : (
          children
        )}
      </div>
      {legend && legend.length > 1 && !asTable ? (
        <ul
          aria-label={t("oversight.chart.legend")}
          className="flex flex-wrap gap-x-5 gap-y-1.5 text-sm"
        >
          {legend.map((item) => (
            <li key={item.label} className="flex items-center gap-2">
              <span
                aria-hidden
                className={
                  item.line === "solid"
                    ? "block h-0.5 w-6 shrink-0 bg-mark"
                    : "block w-6 shrink-0 border-t-2 border-dashed border-foreground"
                }
              />
              <span>{item.label}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <figcaption className="space-y-2">
        <p className="text-sm text-muted" id={summaryId}>
          {summary}
        </p>
        <span className="flex items-center justify-between gap-2">
          <Button
            aria-controls={bodyId}
            className="-ms-2"
            size="sm"
            variant="ghost"
            onPress={toggle}
          >
            {asTable ? t("oversight.chart.showChart") : t("oversight.chart.showTable")}
          </Button>
          {menu.length ? (
            <FigureMenu
              items={menu}
              label={menuLabel ?? t("oversight.chart.menu", { figure: title })}
            />
          ) : null}
        </span>
      </figcaption>
    </figure>
  );
}
