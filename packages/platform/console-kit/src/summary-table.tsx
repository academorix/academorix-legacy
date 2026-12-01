/*
 * `SummaryTable`, the console's name and props (apps/academorix/docs/src/internal/standards/ui.md §3 "fixed tables are
 * `SummaryTable`", spec 051 D16): a read-only table of fixed shape, no search, selection or paging
 * (a list of records the person works through is `ResourceTable`). The kit's part adds two things
 * to the console's: a row that opens something (`onRowAction`) and the phone-scroll mode.
 *
 * A small fixed table (ui.md §3: never a raw <table>): the HeroUI Table from 768 px. On a phone
 * (below 768 px) each row becomes a card, as ResourceTable does for a list: the first column is
 * the card's title and every other column a labelled line, so nothing is cut at the edge and
 * nothing hides at the end in Arabic.
 *
 * `phone="scroll"` keeps the table as a table on a phone for the few that are read across
 * (a comparison of academies side by side): it scrolls in its own box with a fade at each edge
 * that still has columns and the first column fixed.
 *
 * Moved from apps/oversight/oversight/src/components/kit-console/summary-table.tsx (ACA-1292); the
 * console's `platform/summary-table.tsx` is the original. The app's stylesheet gives
 * `table__row--action` and `data-table--phone-scroll` their look.
 */
import { Table } from "@heroui/react";
import { clsx } from "clsx";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { CardRow } from "./card-row";
import type { CursorPaging } from "./core/react/use-cursor-list";
import { useIsDesktopTable } from "./core/react/use-media-query";
import { LoadMoreFoot } from "./load-more-foot";

/** The share of its `minWidth` a table needs from its box to stay a table. */
export const TABLE_GIVES = 0.85;

/** A line under the table: `strong` for the grand total, muted otherwise. */
export interface SummaryTotal {
  id: string;
  label: ReactNode;
  value: ReactNode;
  tone?: "muted" | "strong";
}

export interface SummaryColumn<T> {
  id: string;
  header: ReactNode;
  /** Numbers and money: end-aligned, tabular figures. */
  align?: "start" | "end";
  cell: (row: T, index: number) => ReactNode;
  /** Leave the column out of the phone card (a column that only repeats the title). */
  noCard?: boolean;
}

/**
 * A table whose rows open something names each row's target: `rowTitle` is required with
 * `onRowAction`, so two cards never share the same "Open <caption>" name. Without a row action
 * there is no target to name.
 */
type RowTarget<T> =
  | { onRowAction?: undefined; rowOpens?: undefined; rowTitle?: undefined }
  | {
      /** What the whole row opens: a click, Enter and Space; the row shows hover, pressed and focus. */
      onRowAction: (row: T) => void;
      /** Rows for which this is false have no row target. Absent: all rows. */
      rowOpens?: (row: T) => boolean;
      /** Names a row's target on a phone's card ("Open Ace Tennis Club"). */
      rowTitle: (row: T) => string;
    };

/**
 * A read-only table of fixed shape; a card per row on a phone.
 *
 * @param props.caption - the table's accessible name
 * @param props.columns - the columns, the first one the row header and the card's title
 * @param props.rows - the rows
 * @param props.getRowId - a row's id
 * @param props.minWidth - the width the table needs to stay a table
 * @param props.phone - a card per row (default) or the table scrolling in its own box
 * @param props.totals - lines under the table (subtotal, discount, tax, total)
 * @param props.paging - a list read a cursor page at a time: the foot loads more
 * @param props.onRowAction - what the whole row opens
 * @param props.rowOpens - rows for which this is false have no row target
 * @param props.rowTitle - names a row's target on a phone's card
 */
export function SummaryTable<T>({
  caption,
  columns,
  rows,
  getRowId,
  minWidth = 520,
  phone = "cards",
  onRowAction,
  rowOpens,
  rowTitle,
  totals,
  paging,
}: {
  /** The table's accessible name. */
  caption: string;
  columns: readonly SummaryColumn<T>[];
  rows: readonly T[];
  getRowId: (row: T) => string;
  minWidth?: number;
  /** What a phone gets: a card per row (default) or the table scrolling in its own box. */
  phone?: "cards" | "scroll";
  /** A totals line under the table: subtotal, discount, tax, total. */
  totals?: readonly SummaryTotal[];
  /** A table of a list read a cursor page at a time (`useCursorList`): the foot loads more. */
  paging?: CursorPaging;
} & RowTarget<T>) {
  const opens = (row: T) => onRowAction !== undefined && (rowOpens?.(row) ?? true);
  const viewportWide = useIsDesktopTable();
  // The table needs its width: in a box narrower than that (a phone, a tablet, the Assistant
  // docked beside the page) the rows are cards, never a table cut at the box's edge.
  const boxRef = useRef<HTMLDivElement>(null);
  const [boxWidth, setBoxWidth] = useState<number>();
  useEffect(() => {
    const el = boxRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(() => setBoxWidth(el.clientWidth));
    watch.observe(el);
    setBoxWidth(el.clientWidth);
    return () => watch.disconnect();
  }, []);
  // Cards only when the box is really too narrow: a table may give up a sixth of its width (its
  // columns wrap a little more) before it stops being a table, and it never scrolls for that.
  const wide = viewportWide && (boxWidth === undefined || boxWidth >= minWidth * TABLE_GIVES);
  // A table no wider than a phone's column stays a table.
  const scroll = wide || phone === "scroll" || minWidth <= 300;

  return (
    <div ref={boxRef} className="min-w-0 space-y-2">
      {scroll ? tableView() : cardView()}
      {paging ? (
        <div className="-mx-3 -mb-2">
          <LoadMoreFoot paging={paging} />
        </div>
      ) : null}
      {totals?.length ? (
        <dl className="ms-auto grid max-w-sm grid-cols-[1fr_auto] gap-x-6 gap-y-1 px-3 text-sm">
          {totals.map((x) => (
            <div key={x.id} className="contents">
              <dt className={x.tone === "strong" ? "font-semibold" : "text-muted"}>{x.label}</dt>
              <dd className={clsx("text-end tabular-nums", x.tone === "strong" && "font-semibold")}>
                {x.value}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
    </div>
  );

  function cardView() {
    const [first, ...rest] = columns;
    const fields = rest.filter((c) => !c.noCard);
    return (
      <ul
        aria-label={caption}
        className="divide-y divide-separator overflow-hidden rounded-control border border-separator"
        data-slot="data-table-cards"
      >
        {rows.map((r, i) => (
          <CardRow
            key={getRowId(r)}
            opens={opens(r)}
            title={rowTitle?.(r) ?? caption}
            onOpen={() => onRowAction?.(r)}
          >
            {first ? (
              <div className="min-w-0 font-medium" data-card-title>
                {first.cell(r, i)}
              </div>
            ) : null}
            {fields.length ? (
              <dl className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-x-3 gap-y-2">
                {fields.map((c) => (
                  <div key={c.id} className="contents">
                    <dt className="text-xs text-muted">{c.header}</dt>
                    <dd className="min-w-0 break-words">{c.cell(r, i)}</dd>
                  </div>
                ))}
              </dl>
            ) : null}
          </CardRow>
        ))}
      </ul>
    );
  }

  function tableView() {
    return (
      <Table
        className={!wide ? "data-table--phone-scroll" : undefined}
        data-slot="data-table"
        variant="secondary"
      >
        <Table.ScrollContainer>
          <Table.Content
            aria-label={caption}
            className="text-sm"
            style={{ minWidth: viewportWide && boxWidth ? Math.min(minWidth, boxWidth) : minWidth }}
          >
            <Table.Header>
              {columns.map((c, i) => (
                <Table.Column
                  key={c.id}
                  className={c.align === "end" ? "text-end" : "text-start"}
                  id={c.id}
                  isRowHeader={i === 0}
                >
                  {c.header}
                </Table.Column>
              ))}
            </Table.Header>
            <Table.Body>
              {rows.map((r, row) => (
                <Table.Row
                  key={getRowId(r)}
                  className={opens(r) ? "table__row--action" : undefined}
                  id={getRowId(r)}
                  onAction={opens(r) ? () => onRowAction?.(r) : undefined}
                >
                  {columns.map((c, i) => (
                    <Table.Cell
                      key={c.id}
                      className={
                        c.align === "end"
                          ? "text-end whitespace-nowrap"
                          : i === 0
                            ? "font-medium"
                            : undefined
                      }
                    >
                      {c.cell(r, row)}
                    </Table.Cell>
                  ))}
                </Table.Row>
              ))}
            </Table.Body>
          </Table.Content>
        </Table.ScrollContainer>
      </Table>
    );
  }
}
