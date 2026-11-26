import { Calendar, Layers, LayoutCells, LayoutColumns3, LayoutRows3 } from "@gravity-ui/icons";
import { Button, Description, Dropdown, Label } from "@heroui/react";

import { useT } from "@/lib/i18n";

import { ViewSegment } from "../layout";
import type { ListLayout } from "./list-model";
import type { ResourceColumn } from "./types";

type Direction = "ascending" | "descending";

/**
 * The layouts a list offers as a segment (R1-12; Board and Calendar only where the list declares
 * them, R1-34): Table and Cards unless `layouts` narrows it. Phones have cards only, so it is not
 * drawn there.
 */
export function LayoutControl({
  value,
  onChange,
  layouts = ["table", "cards"],
}: {
  value: ListLayout;
  onChange: (v: ListLayout) => void;
  /** The layouts to offer (from `offeredLayouts`); a single one draws nothing. */
  layouts?: readonly ListLayout[];
}) {
  const t = useT();
  if (layouts.length < 2) return null;
  const all = {
    table: { id: "table", label: t("console.list.layoutTable"), icon: LayoutRows3 },
    cards: { id: "cards", label: t("console.list.layoutCards"), icon: LayoutCells },
    board: { id: "board", label: t("console.lists.r134.layoutBoard"), icon: LayoutColumns3 },
    calendar: { id: "calendar", label: t("console.lists.r134.layoutCalendar"), icon: Calendar },
  } as const;
  return (
    <ViewSegment<ListLayout>
      ariaLabel={t("console.list.layoutLabel")}
      options={layouts.map((id) => all[id])}
      value={value}
      onChange={onChange}
    />
  );
}

/** Sorting where there are no column headers to press (cards), and a second way in on the table. */
export function SortMenu<T>({
  columns,
  sort,
  onSort,
}: {
  columns: readonly ResourceColumn<T>[];
  sort?: { column: string; direction: Direction };
  onSort: (s: { column: string; direction: Direction }) => void;
}) {
  const t = useT();
  const sortable = columns.filter((c) => c.value && c.sortable !== false);
  if (!sortable.length) return null;
  const label = sortable.find((c) => c.id === sort?.column)?.header;
  return (
    <Dropdown>
      <Button size="sm" variant="ghost">
        {label ? t("console.table.sortBy", { column: label }) : t("console.table.sort")}
        {sort ? (sort.direction === "ascending" ? " ↑" : " ↓") : ""}
      </Button>
      <Dropdown.Popover placement="bottom end">
        <Dropdown.Menu
          aria-label={t("console.table.sort")}
          onAction={(key) => {
            const id = String(key);
            onSort({
              column: id,
              direction:
                sort?.column === id && sort.direction === "ascending" ? "descending" : "ascending",
            });
          }}
        >
          {sortable.map((c) => (
            <Dropdown.Item key={c.id} id={c.id} textValue={c.header}>
              <Label>{c.header}</Label>
              {sort?.column === c.id ? (
                <Description>
                  {sort.direction === "ascending"
                    ? t("console.table.ascending")
                    : t("console.table.descending")}
                </Description>
              ) : null}
            </Dropdown.Item>
          ))}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}

/** Group by one of the columns that declare a `group`; "No grouping" puts the list back. */
export function GroupMenu<T>({
  columns,
  group,
  onGroup,
}: {
  columns: readonly ResourceColumn<T>[];
  group: string | null;
  onGroup: (id: string | null) => void;
}) {
  const t = useT();
  const groupable = columns.filter((c) => c.group);
  if (!groupable.length) return null;
  const label = groupable.find((c) => c.id === group)?.header;
  return (
    <Dropdown>
      <Button size="sm" variant="ghost">
        <Layers aria-hidden className="size-4" />
        {label ? t("console.list.groupBy", { column: label }) : t("console.list.group")}
      </Button>
      <Dropdown.Popover placement="bottom end">
        <Dropdown.Menu
          aria-label={t("console.list.group")}
          selectedKeys={new Set([group ?? "__none"])}
          selectionMode="single"
          onAction={(key) => onGroup(key === "__none" ? null : String(key))}
        >
          <Dropdown.Item id="__none" textValue={t("console.list.groupNone")}>
            <Label>{t("console.list.groupNone")}</Label>
            <Dropdown.ItemIndicator />
          </Dropdown.Item>
          {groupable.map((c) => (
            <Dropdown.Item key={c.id} id={c.id} textValue={c.header}>
              <Label>{c.header}</Label>
              <Dropdown.ItemIndicator />
            </Dropdown.Item>
          ))}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}
