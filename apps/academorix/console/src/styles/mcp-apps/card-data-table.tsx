/**
 * Academorix file contract:
 * Purpose: `DataTable`, the rows of the table card (ACA-2727, ACA-2863): HeroUI v3's Table with compact rows, a first
 *          column that names the row, per-column alignment and an empty state.
 * Boundary: presentation only; it never sorts, pages or selects, and the card passes every cell already written for the
 *           reader's language. Cut from Stackra's web `Table` under ADR 0052 (copy, don't depend) to the compact,
 *           read-only case; see NOTICE in this folder.
 * Runtime: browser (a card's sandboxed frame)
 * Governing contract: ADR 0052 decisions 2 and 3; WCAG 2.2 SC 1.3.1.
 */
import { Table } from "@heroui/react";
import type { ReactElement, ReactNode } from "react";

/** The least width of the table: it fills its parent and never shrinks to its content. */
const MIN_INLINE_SIZE = "min(36rem, calc(100vw - 6rem))";

/** The class that lines a column's cell text up; `start` is HeroUI's own. */
const ALIGN_CLASS = Object.freeze({ start: "text-start", end: "text-end" } as const);

/** One column of the table. */
export interface DataTableColumn {
  /** The column's key in a row's cells. */
  id: string;
  /** The header text. */
  label: string;
  /** Where the cell text sits: `end` for figures; `start` when left out. */
  align?: "start" | "end";
  /** Whether the column's cells name their row (the one a screen reader announces with the row). */
  isRowHeader?: boolean;
}

/** One row of the table. */
export interface DataTableItem {
  /** The row's key. */
  id: string;
}

/** Props of {@link DataTable}. */
export interface DataTableProps<TItem extends DataTableItem> {
  /** The table's accessible name. */
  label: string;
  /** The columns, in order. */
  columns: readonly DataTableColumn[];
  /** The rows, in order. */
  items: readonly TItem[];
  /** Draws one cell. */
  renderCell: (item: TItem, column: DataTableColumn) => ReactNode;
  /** Shown instead of the table when there are no rows. */
  emptyState: ReactNode;
}

/**
 * A compact, read-only table.
 *
 * @param props - the columns, the rows and how a cell is drawn
 * @returns the table, or the empty state when there are no rows
 */
export function DataTable<TItem extends DataTableItem>({
  label,
  columns,
  items,
  renderCell,
  emptyState,
}: DataTableProps<TItem>): ReactElement {
  return (
    <Table
      className="[&_td]:h-8 [&_td]:py-1 [&_th]:h-8 [&_th]:py-0"
      style={{ minInlineSize: MIN_INLINE_SIZE }}
    >
      {items.length === 0 ? (
        <div role="group" aria-label={label}>
          {emptyState}
        </div>
      ) : (
        <Table.ScrollContainer className="group/scroll">
          <Table.Content aria-label={label}>
            <Table.Header>
              <Table.Collection items={columns}>
                {(column) => (
                  <Table.Column
                    id={column.id}
                    isRowHeader={column.isRowHeader === true}
                    className={`group/header ${ALIGN_CLASS[column.align ?? "start"]}`}
                  >
                    <span className="block truncate">{column.label}</span>
                  </Table.Column>
                )}
              </Table.Collection>
            </Table.Header>
            <Table.Body>
              <Table.Collection items={items}>
                {(item) => (
                  <Table.Row id={item.id}>
                    <Table.Collection items={columns} dependencies={[item, renderCell]}>
                      {(column) => (
                        <Table.Cell className={ALIGN_CLASS[column.align ?? "start"]}>
                          {renderCell(item, column)}
                        </Table.Cell>
                      )}
                    </Table.Collection>
                  </Table.Row>
                )}
              </Table.Collection>
            </Table.Body>
          </Table.Content>
        </Table.ScrollContainer>
      )}
    </Table>
  );
}
