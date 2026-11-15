import { Table } from "@heroui/react";
import type { ReactNode } from "react";

/*
 * A small fixed table (ui.md §3: never a raw <table>): the HeroUI Table, scrolling sideways in
 * its own box on a narrow screen. The first column is each row's header.
 */

export interface Column<T> {
  id: string;
  header: string;
  align?: "start" | "end";
  render: (row: T) => ReactNode;
}

export function DataTable<T>({
  caption,
  columns,
  rows,
  getRowId,
  minWidth = 520,
}: {
  /** The table's accessible name. */
  caption: string;
  columns: readonly Column<T>[];
  rows: readonly T[];
  getRowId: (row: T) => string;
  minWidth?: number;
}) {
  return (
    <Table variant="secondary">
      <Table.ScrollContainer>
        <Table.Content aria-label={caption} className="text-sm" style={{ minWidth }}>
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
            {rows.map((r) => (
              <Table.Row key={getRowId(r)} id={getRowId(r)}>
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
                    {c.render(r)}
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
