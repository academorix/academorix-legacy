import { DataGrid, type DataGridProps } from "@heroui-pro/react/data-grid";

/*
 * The Ops data grid (sweep piece 10): HeroUI Pro's DataGrid with the two settings every Ops table
 * used, the secondary variant and a scrolling container, so a table wider than the screen scrolls
 * inside its own box. Everything else is the DataGrid's own (`aria-label`, `columns`, `data`,
 * `getRowId`, `contentClassName="min-w-[...]"` for the table's least width, selection, footer ...).
 * Not for a grid that needs another variant: use DataGrid directly there.
 */
export function OpsGrid<T extends object>(
  props: Omit<DataGridProps<T>, "variant" | "scrollContainerClassName">,
) {
  return <DataGrid<T> scrollContainerClassName="overflow-auto" variant="secondary" {...props} />;
}
