import { useMemo, type ReactNode } from "react";

import { useT } from "@/components/i18n/i18n";

import { autoBoard, autoCalendar } from "./list-layouts";
import type { BoardLayout, CalendarLayout, ListLayouts, ResourceColumn } from "./types";

/** The board column of rows with no value in the grouping field (a react-aria key cannot be empty). */
const NO_VALUE = "__none";

const plain = (v: string | number | null | undefined) =>
  v === null || v === undefined || v === "" ? "" : String(v);

/**
 * The layouts a list shows (R1-34): what it declared, plus, for what it left out and when `auto`
 * is on, a board by its status (or another groupable) column and a calendar on its date column.
 * A board found this way is read-only: moving a card is an action only the list can declare. Its
 * cards carry the list's title column and the next two columns a person sees.
 */
export function useListLayouts<T extends object>(
  declared: ListLayouts<T> | undefined,
  auto: boolean,
  columns: readonly ResourceColumn<T>[],
  rows: readonly T[] | null | undefined,
): ListLayouts<T> | undefined {
  const t = useT();
  return useMemo(() => {
    if (!auto || !rows || rows.length === 0) return declared;
    const primary = columns.find((c) => c.isPrimary) ?? columns[0];
    if (!primary) return declared;
    const textValue = (row: T) => plain(primary.value?.(row));
    const title = (row: T): ReactNode => (primary.cell ? primary.cell(row) : textValue(row) || "—");

    let board = declared?.board;
    if (!board) {
      const found = autoBoard(columns, rows);
      if (found) {
        const shown =
          (c: ResourceColumn<T>) =>
          (row: T): ReactNode =>
            c.cell ? c.cell(row) : plain(c.value?.(row)) || "—";
        const factColumns = columns.filter(
          (c) =>
            c !== primary &&
            c.id !== found.groupBy &&
            !c.defaultHidden &&
            !c.id.startsWith("__") &&
            (c.cell || c.value),
        );
        const none = () => null;
        board = {
          groupBy: found.groupBy,
          columns: found.columns.map((g) => ({
            id: g || NO_VALUE,
            label: g || t("console.list.groupEmpty"),
          })),
          columnOf: (row) => found.groupOf(row) || NO_VALUE,
          title,
          textValue,
          facts: [
            factColumns[0] ? shown(factColumns[0]) : none,
            factColumns[1] ? shown(factColumns[1]) : none,
          ],
        } satisfies BoardLayout<T>;
      }
    }

    let calendar = declared?.calendar;
    if (!calendar) {
      const found = autoCalendar(columns, rows);
      if (found) {
        calendar = {
          dateField: found.dateField,
          dateOf: found.dateOf,
          title: (row) => textValue(row) || "—",
        } satisfies CalendarLayout<T>;
      }
    }

    if (board === declared?.board && calendar === declared?.calendar) return declared;
    return { ...declared, board, calendar };
  }, [declared, auto, columns, rows, t]);
}
