import { Table } from "@heroui/react";
import { clsx } from "clsx";
import type { ReactNode } from "react";

import { useMediaQuery } from "../dashboard/crud/use-media-query";

/*
 * A read-only summary table (spec 051 D16): report figures, a chart's "show as table"
 * alternative, a short activity list — fixed shape, no search, no selection, no paging.
 * A list of records the person works through is a `ResourceTable`, never this.
 * Density comes from the preference (the shared `.table__cell` tokens in styles.css).
 */

export interface SummaryColumn<T> {
  id: string;
  header: ReactNode;
  /** Numbers and money: end-aligned, tabular figures. */
  align?: "start" | "end";
  cell: (row: T, index: number) => ReactNode;
}

/** A totals line under the table: subtotal, discount, tax, total. */
export interface SummaryTotal {
  id: string;
  label: ReactNode;
  value: ReactNode;
  /** `strong` for the grand total; default is muted. */
  tone?: "muted" | "strong";
}

export function SummaryTable<T>({
  caption,
  columns,
  rows,
  getRowId,
  minWidth = 560,
  totals,
  className,
  headClassName,
  rowNotes,
  noteClassName,
}: {
  /** The table's accessible name. */
  caption: string;
  columns: readonly SummaryColumn<T>[];
  rows: readonly T[];
  getRowId: (row: T, index: number) => string;
  /** Below this width the table scrolls sideways instead of squeezing (px). */
  minWidth?: number;
  totals?: readonly SummaryTotal[];
  className?: string;
  /** Extra classes on every column heading of the desktop table (opt in: the board's small caps). */
  headClassName?: string;
  /**
   * Full-width rows right under a row of the desktop table (a note about that row: "seen on a site
   * not on its list"). The phone cards do not draw them; the caller lists them its own way there.
   */
  rowNotes?: (row: T, index: number) => readonly ReactNode[];
  /** Extra classes on a note row's cell (its tint). */
  noteClassName?: string;
}) {
  const phone = useMediaQuery("(max-width: 639px)");

  // Phone: stacked cards instead of a table (spec 056 §8 responsive).
  if (phone) {
    const totalsDl = totals?.length ? (
      <dl className="type-data ms-auto grid max-w-sm grid-cols-[1fr_auto] gap-x-6 gap-y-1 px-3">
        {totals.map((x) => (
          <div key={x.id} className="contents">
            <dt className={x.tone === "strong" ? "font-semibold" : "text-muted"}>{x.label}</dt>
            <dd className={clsx("text-end", x.tone === "strong" && "font-semibold")}>{x.value}</dd>
          </div>
        ))}
      </dl>
    ) : null;

    if (!rows.length) return totalsDl;

    return (
      <>
        <ul aria-label={caption} className={clsx("space-y-3", className)}>
          {rows.map((r, i) => {
            const id = getRowId(r, i);
            const firstCell = columns[0] ? columns[0].cell(r, i) : null;
            const restColumns = columns.slice(1);
            return (
              <li key={id} className="rounded-surface border border-separator bg-surface p-3">
                <div className="type-label mb-2 font-semibold">{firstCell}</div>
                {restColumns.length ? (
                  <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5">
                    {restColumns.map((c) => (
                      <div key={c.id} className="contents">
                        <dt className="type-small text-muted">{c.header}</dt>
                        <dd className={clsx("type-data", c.align === "end" && "text-end")}>
                          {c.cell(r, i)}
                        </dd>
                      </div>
                    ))}
                  </dl>
                ) : null}
              </li>
            );
          })}
        </ul>
        {totalsDl}
      </>
    );
  }

  // Desktop: unchanged table markup.
  const table = (
    <Table className={className} variant="secondary">
      <Table.ScrollContainer>
        <Table.Content aria-label={caption} style={{ minWidth }}>
          <Table.Header>
            {columns.map((c, i) => (
              <Table.Column
                key={c.id}
                className={clsx(c.align === "end" && "text-end", headClassName)}
                isRowHeader={i === 0}
              >
                {c.header}
              </Table.Column>
            ))}
          </Table.Header>
          <Table.Body>
            {rows.flatMap((r, i) => [
              <Table.Row key={getRowId(r, i)} id={getRowId(r, i)}>
                {columns.map((c) => (
                  <Table.Cell
                    key={c.id}
                    className={clsx(c.align === "end" && "type-data text-end whitespace-nowrap")}
                  >
                    {c.cell(r, i)}
                  </Table.Cell>
                ))}
              </Table.Row>,
              ...(rowNotes?.(r, i) ?? []).map((note, j) => (
                <Table.Row key={`${getRowId(r, i)}:note:${j}`} id={`${getRowId(r, i)}:note:${j}`}>
                  <Table.Cell className={noteClassName} colSpan={columns.length}>
                    {note}
                  </Table.Cell>
                </Table.Row>
              )),
            ])}
          </Table.Body>
        </Table.Content>
      </Table.ScrollContainer>
    </Table>
  );
  if (!totals?.length) return table;
  return (
    <div className="space-y-2">
      {table}
      <dl className="type-data ms-auto grid max-w-sm grid-cols-[1fr_auto] gap-x-6 gap-y-1 px-3">
        {totals.map((x) => (
          <div key={x.id} className="contents">
            <dt className={x.tone === "strong" ? "font-semibold" : "text-muted"}>{x.label}</dt>
            <dd className={clsx("text-end", x.tone === "strong" && "font-semibold")}>{x.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
