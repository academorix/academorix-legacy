import {
  ArrowUpArrowDown,
  Calendar,
  ChevronDown,
  Ellipsis,
  Layers,
  LayoutCells,
  LayoutColumns3,
  LayoutRows3,
  Printer,
} from "@gravity-ui/icons";
import {
  Button,
  Description,
  Dropdown,
  Header,
  Label,
  Popover,
  Toolbar,
  Tooltip,
} from "@heroui/react";
import { useState, type ComponentType, type ReactNode, type SVGProps } from "react";

import { ChoiceCards, type ChoiceCardOption } from "@/components/platform/choice-cards";
import { useT } from "@/components/i18n/i18n";

import type { ListLayout } from "./list-model";
import type { ResourceColumn } from "./types";

type Direction = "ascending" | "descending";

// --- layout pictures ---------------------------------------------------------------------------
// Drawn from the theme's tokens, so they follow light, dark and the academy's accent. Decorative:
// the choice card's name and line carry the meaning.

function Mini({ children }: { children: ReactNode }) {
  return (
    <svg className="block h-auto w-full rtl:-scale-x-100" focusable="false" viewBox="0 0 160 100">
      <rect className="fill-surface-secondary" height={100} width={160} />
      {children}
    </svg>
  );
}

function TableMini() {
  return (
    <Mini>
      <rect className="fill-muted opacity-60" height={4} rx={1} width={96} x={10} y={9} />
      {[22, 38, 54, 70, 86].map((y, i) => (
        <g key={y}>
          <rect
            className={i === 1 ? "fill-accent" : "fill-muted opacity-40"}
            height={7}
            rx={1}
            width={7}
            x={10}
            y={y}
          />
          <rect
            className={i === 1 ? "fill-accent" : "fill-muted opacity-40"}
            height={4}
            rx={1}
            width={i === 1 ? 62 : 44}
            x={24}
            y={y + 1.5}
          />
          <rect className="fill-muted opacity-30" height={4} rx={1} width={28} x={98} y={y + 1.5} />
          <rect
            className="fill-muted opacity-30"
            height={4}
            rx={1}
            width={18}
            x={132}
            y={y + 1.5}
          />
        </g>
      ))}
    </Mini>
  );
}

function CardsMini() {
  const xs = [10, 58, 106];
  const ys = [10, 54];
  return (
    <Mini>
      {ys.flatMap((y) =>
        xs.map((x) => (
          <g key={`${x}-${y}`}>
            <rect
              className="fill-surface stroke-separator"
              height={36}
              rx={3}
              width={44}
              x={x}
              y={y}
            />
            <rect
              className={x === 10 && y === 10 ? "fill-accent" : "fill-muted opacity-40"}
              height={8}
              rx={1.5}
              width={8}
              x={x + 5}
              y={y + 5}
            />
            <rect
              className="fill-muted opacity-40"
              height={4}
              rx={1}
              width={30}
              x={x + 5}
              y={y + 20}
            />
            <rect
              className="fill-muted opacity-25"
              height={3}
              rx={1}
              width={20}
              x={x + 5}
              y={y + 27}
            />
          </g>
        )),
      )}
    </Mini>
  );
}

function BoardMini() {
  const xs = [10, 58, 106];
  return (
    <Mini>
      {xs.map((x, c) => (
        <g key={x}>
          <rect className="fill-muted opacity-60" height={4} rx={1} width={32} x={x} y={10} />
          {Array.from({ length: c === 1 ? 3 : 2 }, (_, r) => (
            <rect
              key={r}
              className={
                c === 1 && r === 1 ? "fill-surface stroke-accent" : "fill-surface stroke-separator"
              }
              height={16}
              rx={2}
              width={44}
              x={x}
              y={22 + r * 22}
            />
          ))}
        </g>
      ))}
    </Mini>
  );
}

function CalendarMini() {
  const cols = Array.from({ length: 7 }, (_, i) => 10 + i * 20);
  return (
    <Mini>
      {cols.map((x) => (
        <rect key={x} className="fill-muted opacity-50" height={3} rx={1} width={14} x={x} y={9} />
      ))}
      {[18, 40, 62].flatMap((y) =>
        cols.map((x) => (
          <rect
            key={`${x}-${y}`}
            className="fill-surface stroke-separator"
            height={18}
            rx={2}
            width={18}
            x={x - 2}
            y={y}
          />
        )),
      )}
      <rect className="fill-accent" height={4} rx={1} width={14} x={cols[2]!} y={44} />
      <rect className="fill-muted opacity-50" height={4} rx={1} width={14} x={cols[4]!} y={66} />
    </Mini>
  );
}

/**
 * The list's one toolbar line (board "Toolbar: search and arrange, on one line"): search, the
 * filters as chips and Filter, then Layout, Sort and Columns at the end. 32 px high; it wraps only
 * when the window is too narrow for one line. A HeroUI Toolbar, so the arrow keys move along it.
 * `children` are the leading parts (search, filters); `end` the arranging controls.
 */
export function ListToolbar({
  label,
  children,
  end,
}: {
  label: string;
  children: ReactNode;
  end?: ReactNode;
}) {
  return (
    <Toolbar aria-label={label} className="flex min-h-8 min-w-0 flex-wrap items-center gap-2">
      {children}
      {end ? <div className="ms-auto flex items-center gap-1">{end}</div> : null}
    </Toolbar>
  );
}

type Icon = ComponentType<SVGProps<SVGSVGElement>>;

/**
 * The layout picker (R1-12, board "Layout picker"): one button naming the current layout, with
 * its icon, that opens a popover of picture cards (Table, Cards, and Board or Calendar only where
 * the list declares them, R1-34). The name drops at narrow widths and stays in the accessible
 * name. A list with one layout has no button. Phones have cards only, so it is not drawn there.
 * Where the list passes `density`, the popover ends with the row height and a way to change it.
 */
export function LayoutControl({
  value,
  onChange,
  layouts = ["table", "cards"],
  density,
}: {
  value: ListLayout;
  onChange: (v: ListLayout) => void;
  /** The layouts to offer (from `offeredLayouts`); a single one draws nothing. */
  layouts?: readonly ListLayout[];
  /** Row height, for the popover's footer; absent = the footer is not drawn. */
  density?: { compact: boolean; onToggle: () => void };
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  if (layouts.length < 2) return null;
  const all: Record<ListLayout, { label: string; hint: string; icon: Icon; preview: ReactNode }> = {
    table: {
      label: t("console.list.layoutTable"),
      hint: t("console.list.layoutTableHint"),
      icon: LayoutRows3,
      preview: <TableMini />,
    },
    cards: {
      label: t("console.list.layoutCards"),
      hint: t("console.list.layoutCardsHint"),
      icon: LayoutCells,
      preview: <CardsMini />,
    },
    board: {
      label: t("console.lists.r134.layoutBoard"),
      hint: t("console.list.layoutBoardHint"),
      icon: LayoutColumns3,
      preview: <BoardMini />,
    },
    calendar: {
      label: t("console.lists.r134.layoutCalendar"),
      hint: t("console.list.layoutCalendarHint"),
      icon: Calendar,
      preview: <CalendarMini />,
    },
  };
  const options: ChoiceCardOption<ListLayout>[] = layouts.map((id) => ({
    id,
    label: all[id].label,
    description: all[id].hint,
    preview: all[id].preview,
  }));
  const current = all[layouts.includes(value) ? value : layouts[0]!];
  const CurrentIcon = current.icon;
  const heading = t("console.list.layoutLabel");
  const nowCompact = density?.compact ?? false;
  return (
    <Popover isOpen={open} onOpenChange={setOpen}>
      <Button aria-label={`${heading}: ${current.label}`} size="sm" variant="ghost">
        <CurrentIcon aria-hidden className="size-4" />
        <span className="max-md:sr-only">{current.label}</span>
        <ChevronDown aria-hidden className="size-3.5 text-muted" />
      </Button>
      <Popover.Content className="w-[min(520px,calc(100vw-2rem))]" placement="bottom end">
        <Popover.Dialog aria-label={heading} className="space-y-3">
          <div className="flex items-baseline justify-between gap-3">
            <span className="type-label font-semibold">{heading}</span>
            <span className="type-small text-muted">{t("console.list.layoutKept")}</span>
          </div>
          <ChoiceCards<ListLayout>
            ariaLabel={heading}
            className={layouts.length === 3 ? undefined : "grid-cols-2!"}
            options={options}
            value={layouts.includes(value) ? value : layouts[0]!}
            onChange={(next) => {
              onChange(next);
              setOpen(false);
            }}
          />
          {density ? (
            <div className="flex items-center justify-between gap-3 border-t border-separator pt-2">
              <span className="type-small text-muted">
                {t("console.list.rowHeight", {
                  density: nowCompact
                    ? t("setting.option.density.compact")
                    : t("setting.option.density.comfortable"),
                })}
              </span>
              <Button
                aria-label={t("console.table.densityNext", {
                  density: nowCompact
                    ? t("setting.option.density.comfortable")
                    : t("setting.option.density.compact"),
                })}
                size="sm"
                variant="ghost"
                onPress={density.onToggle}
              >
                {t("console.list.rowHeightChange")}
              </Button>
            </div>
          ) : null}
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}

/**
 * Sorting where there are no column headers to press (cards), and a second way in on the table.
 * `iconOnly` is the toolbar's icon button (its name on hover and in the accessible name); with
 * `onGroup` the same menu also holds Group, so Sort and Group are one control.
 */
export function SortMenu<T>({
  columns,
  sort,
  onSort,
  iconOnly,
  group,
  onGroup,
}: {
  columns: readonly ResourceColumn<T>[];
  sort?: { column: string; direction: Direction };
  onSort: (s: { column: string; direction: Direction }) => void;
  iconOnly?: boolean;
  /** The column the list is grouped by; with `onGroup`, the menu offers Group as a second section. */
  group?: string | null;
  onGroup?: (id: string | null) => void;
}) {
  const t = useT();
  const sortable = columns.filter((c) => c.value && c.sortable !== false);
  const groupable = onGroup ? columns.filter((c) => c.group) : [];
  if (!sortable.length && !groupable.length) return null;
  const label = sortable.find((c) => c.id === sort?.column)?.header;
  const name = groupable.length ? t("console.list.sortGroup") : t("console.table.sort");
  const trigger = iconOnly ? (
    <Tooltip delay={300}>
      <Tooltip.Trigger className="inline-flex">
        <Button isIconOnly aria-label={name} size="sm" variant="ghost">
          <ArrowUpArrowDown aria-hidden className="size-4" />
        </Button>
      </Tooltip.Trigger>
      <Tooltip.Content placement="top">{name}</Tooltip.Content>
    </Tooltip>
  ) : (
    <Button size="sm" variant="ghost">
      {label ? t("console.table.sortBy", { column: label }) : t("console.table.sort")}
      {sort ? (sort.direction === "ascending" ? " ↑" : " ↓") : ""}
    </Button>
  );
  const sortItem = (c: ResourceColumn<T>) => (
    <Dropdown.Item key={c.id} id={`sort:${c.id}`} shouldCloseOnSelect textValue={c.header}>
      <Label>{c.header}</Label>
      {sort?.column === c.id ? (
        <Description>
          {sort.direction === "ascending"
            ? t("console.table.ascending")
            : t("console.table.descending")}
        </Description>
      ) : null}
      <Dropdown.ItemIndicator />
    </Dropdown.Item>
  );
  return (
    <Dropdown>
      {trigger}
      <Dropdown.Popover className="min-w-[220px]" placement="bottom end">
        <Dropdown.Menu
          aria-label={name}
          selectedKeys={
            new Set(
              groupable.length
                ? [`sort:${sort?.column ?? ""}`, `group:${group ?? "__none"}`]
                : [`sort:${sort?.column ?? ""}`],
            )
          }
          selectionMode={groupable.length ? "multiple" : "single"}
          onAction={(key) => {
            const [kind, id = ""] = String(key).split(/:(.*)/s);
            if (kind === "group") onGroup?.(id === "__none" ? null : id);
            else
              onSort({
                column: id,
                direction:
                  sort?.column === id && sort.direction === "ascending"
                    ? "descending"
                    : "ascending",
              });
          }}
        >
          {groupable.length ? (
            <Dropdown.Section>
              <Header>{t("console.table.sort")}</Header>
              {sortable.map(sortItem)}
            </Dropdown.Section>
          ) : (
            sortable.map(sortItem)
          )}
          {groupable.length ? (
            <Dropdown.Section>
              <Header>{t("console.list.group")}</Header>
              <Dropdown.Item
                id="group:__none"
                shouldCloseOnSelect
                textValue={t("console.list.groupNone")}
              >
                <Label>{t("console.list.groupNone")}</Label>
                <Dropdown.ItemIndicator />
              </Dropdown.Item>
              {groupable.map((c) => (
                <Dropdown.Item
                  key={c.id}
                  id={`group:${c.id}`}
                  shouldCloseOnSelect
                  textValue={c.header}
                >
                  <Label>{c.header}</Label>
                  <Dropdown.ItemIndicator />
                </Dropdown.Item>
              ))}
            </Dropdown.Section>
          ) : null}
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

/**
 * The list's More menu (board ListAnatomy): the rarer list-wide acts behind one `•••` at the end of
 * the toolbar. Today it holds "Print this list", which prints the rows as the list shows them (its
 * views, filters, sort and columns) through the browser's print window, where it can also be saved
 * as PDF. A list whose rows never leave the console (`exportable: false`) passes no `onPrint`, and
 * then there is no menu.
 */
export function ListMoreMenu({ onPrint }: { onPrint?: () => void }) {
  const t = useT();
  if (!onPrint) return null;
  const name = t("console.lists.rows.more");
  return (
    <Dropdown>
      <Tooltip delay={300}>
        <Tooltip.Trigger className="inline-flex">
          <Button isIconOnly aria-label={name} size="sm" variant="ghost">
            <Ellipsis aria-hidden className="size-4" />
          </Button>
        </Tooltip.Trigger>
        <Tooltip.Content placement="top">{name}</Tooltip.Content>
      </Tooltip>
      <Dropdown.Popover className="min-w-[200px]" placement="bottom end">
        <Dropdown.Menu
          aria-label={name}
          onAction={(key) => {
            if (key === "print") onPrint();
          }}
        >
          <Dropdown.Item id="print" textValue={t("console.lists.rows.print")}>
            <Printer aria-hidden className="size-4 shrink-0 text-muted" />
            <Label>{t("console.lists.rows.print")}</Label>
          </Dropdown.Item>
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}
