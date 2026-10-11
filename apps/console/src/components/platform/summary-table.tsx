import { Table } from "@heroui/react";
import { clsx } from "clsx";
import type { ReactNode } from "react";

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
}) {
  const table = (
    <Table className={className} variant="secondary">
      <Table.ScrollContainer>
        <Table.Content aria-label={caption} style={{ minWidth }}>
          <Table.Header>
            {columns.map((c, i) => (
              <Table.Column
                key={c.id}
                className={c.align === "end" ? "text-end" : undefined}
                isRowHeader={i === 0}
              >
                {c.header}
              </Table.Column>
            ))}
          </Table.Header>
          <Table.Body>
            {rows.map((r, i) => (
              <Table.Row key={getRowId(r, i)} id={getRowId(r, i)}>
                {columns.map((c) => (
                  <Table.Cell
                    key={c.id}
                    className={clsx(c.align === "end" && "type-data text-end whitespace-nowrap")}
                  >
                    {c.cell(r, i)}
                  </Table.Cell>
                ))}
              </Table.Row>
            ))}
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
