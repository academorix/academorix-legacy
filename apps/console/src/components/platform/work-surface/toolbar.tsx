import {
  ChevronDown,
  Ellipsis,
  Funnel,
  LayoutSideContentLeft,
  LayoutSideContentRight,
} from "@gravity-ui/icons";
import { Button, Dropdown, Label } from "@heroui/react";
import { clsx } from "clsx";
import { SelectedMark } from "@/components/platform/selected-mark";
import type { ComponentType, ReactNode, SVGProps } from "react";

import { activeFilterCount } from "./filter-model";

/*
 * The work-surface toolbar (owner rule of 16 Nov 2026, W4): ONE 48 px row at the top of the
 * surface column, between the two docked panels. In order: the start panel's toggle (an icon
 * button, never the lime primary), the picker or search, ONE Filter menu with a count (never a
 * row of chips), the surface's mode switch (a slot), a More menu, at most one primary action and
 * the end panel's toggle at the very end. Elements that do not fit hide their words first (the
 * icon and its accessible name stay); the row never wraps and never scrolls. Every word comes in
 * through props, so the same row serves a map, a plan, a canvas editor or a wall.
 */

/** The pressed look of a panel toggle: the accent tint (never the lime primary) and its dot. */
const TOGGLE = "relative aria-pressed:bg-accent-soft aria-pressed:text-accent-soft-foreground";

type Icon = ComponentType<SVGProps<SVGSVGElement>>;

/** A panel's toggle: a ghost icon button, pressed while the panel shows; mirrored in Arabic. */
export function PanelToggle({
  side,
  shown,
  label,
  onToggle,
}: {
  side: "start" | "end";
  shown: boolean;
  /** What pressing it does, as a name: "Hide pages and sections" while shown, "Show ..." else. */
  label: string;
  onToggle: () => void;
}) {
  const IconFor = side === "start" ? LayoutSideContentLeft : LayoutSideContentRight;
  return (
    <Button
      isIconOnly
      aria-label={label}
      aria-pressed={shown}
      className={TOGGLE}
      data-panel-toggle={side}
      size="sm"
      variant="ghost"
      onPress={onToggle}
    >
      <IconFor aria-hidden className="size-4 rtl:-scale-x-100" />
      <SelectedMark placement="corner" shown={shown} />
    </Button>
  );
}

export interface PickerOption {
  id: string;
  label: string;
  /** A quiet second column (a path, a code); shown in its own direction. */
  hint?: string;
  icon?: Icon;
}

/** The surface's picker (a page, a venue, a team): one menu button, one choice. */
export function ToolbarPicker({
  label,
  menuLabel,
  value,
  options,
  onPick,
  icon: Leading,
}: {
  /** The button's accessible name ("Page: Home"). */
  label: string;
  /** The menu's accessible name ("Pages"). */
  menuLabel: string;
  value: string;
  options: readonly PickerOption[];
  onPick: (id: string) => void;
  /** The icon of the chosen option; defaults to the option's own. */
  icon?: Icon;
}) {
  const current = options.find((o) => o.id === value) ?? options[0];
  if (!current) return null;
  const CurrentIcon = Leading ?? current.icon;
  return (
    <Dropdown>
      <Button
        aria-label={label}
        className="min-w-0 max-w-[240px] shrink justify-start gap-2"
        size="sm"
        variant="secondary"
      >
        {CurrentIcon ? <CurrentIcon aria-hidden className="size-4 shrink-0 text-muted" /> : null}
        <span className="min-w-0 truncate">{current.label}</span>
        <ChevronDown aria-hidden className="ms-auto size-4 shrink-0 text-muted" />
      </Button>
      <Dropdown.Popover className="max-h-80 min-w-[240px]" offset={8} placement="bottom start">
        <Dropdown.Menu
          aria-label={menuLabel}
          selectedKeys={new Set([current.id])}
          selectionMode="single"
          onAction={(key) => onPick(String(key))}
        >
          {options.map((o) => (
            <Dropdown.Item key={o.id} id={o.id} textValue={o.label}>
              <Label>{o.label}</Label>
              {o.hint ? (
                <span className="type-caption ms-auto font-mono! text-muted" dir="ltr">
                  {o.hint}
                </span>
              ) : null}
              <Dropdown.ItemIndicator />
            </Dropdown.Item>
          ))}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}

export interface FilterOption<Key extends string = string> {
  id: Key;
  label: string;
}

/**
 * ONE Filter menu. Checked items add up (see `filterByAny`) and the button carries how many are
 * on, in words for screen readers.
 */
export function ToolbarFilter<Key extends string>({
  options,
  checked,
  onChange,
  label,
  countLabel,
  menuLabel,
}: {
  options: readonly FilterOption<Key>[];
  checked: ReadonlySet<Key>;
  onChange: (next: Set<Key>) => void;
  /** The button's word and plain name ("Filter"). */
  label: string;
  /** The name while some are on ("Filter, 2 on"). */
  countLabel: (count: number) => string;
  /** The menu's accessible name. */
  menuLabel: string;
}) {
  const count = activeFilterCount(checked);
  return (
    <Dropdown>
      <Button
        aria-label={count ? countLabel(count) : label}
        className="shrink-0"
        size="sm"
        variant="secondary"
      >
        <Funnel aria-hidden className="size-4" />
        <span className="@max-[44rem]:hidden">{label}</span>
        {count ? (
          <span className="type-caption ms-0.5 rounded-control bg-accent px-1.5 leading-4 font-semibold! text-accent-foreground tabular-nums">
            {count}
          </span>
        ) : null}
      </Button>
      <Dropdown.Popover className="min-w-[240px]" offset={8} placement="bottom end">
        <Dropdown.Menu
          aria-label={menuLabel}
          selectedKeys={new Set<string>(checked)}
          selectionMode="multiple"
          onSelectionChange={(keys) => {
            if (keys === "all") return;
            onChange(new Set(Array.from(keys).map(String) as Key[]));
          }}
        >
          {options.map((o) => (
            <Dropdown.Item key={o.id} id={o.id} textValue={o.label}>
              <Label>{o.label}</Label>
              <Dropdown.ItemIndicator />
            </Dropdown.Item>
          ))}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}

export interface MoreItem {
  id: string;
  label: string;
  onAction: () => void;
}

/** The More menu (export, import, history, words ...); nothing renders without items. */
export function ToolbarMore({ items, label }: { items: readonly MoreItem[]; label: string }) {
  if (items.length === 0) return null;
  return (
    <Dropdown>
      <Button isIconOnly aria-label={label} size="sm" variant="ghost">
        <Ellipsis aria-hidden className="size-4" />
      </Button>
      <Dropdown.Popover className="min-w-[220px]" offset={8} placement="bottom end">
        <Dropdown.Menu
          aria-label={label}
          onAction={(key) => items.find((i) => i.id === String(key))?.onAction()}
        >
          {items.map((i) => (
            <Dropdown.Item key={i.id} id={i.id} textValue={i.label}>
              <Label>{i.label}</Label>
            </Dropdown.Item>
          ))}
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  );
}

export interface ToolbarToggle {
  shown: boolean;
  onToggle: () => void;
  label: string;
}

export interface WorkSurfaceToolbarProps<FilterKey extends string = string> {
  /** The toolbar's accessible name. */
  label: string;
  testId?: string;
  /** The start panel's toggle (absent when the surface has no start panel). */
  start?: ToolbarToggle;
  /** The end panel's toggle (absent when the surface has no end panel). */
  end?: ToolbarToggle;
  /** Search or a picker (`ToolbarPicker`, a search field). Sits right after the start toggle. */
  picker?: ReactNode;
  /** Time or scope (a date range, an office); between the picker and the Filter menu. */
  scope?: ReactNode;
  /** The ONE Filter menu, at the trailing group's head. */
  filter?: {
    options: readonly FilterOption<FilterKey>[];
    checked: ReadonlySet<FilterKey>;
    onChange: (next: Set<FilterKey>) => void;
    label: string;
    countLabel: (count: number) => string;
    menuLabel: string;
  };
  /** The surface's mode switch (Pins, Heat map; Plan, 3D; the width and language of a page). */
  mode?: ReactNode;
  /** The More menu (export, import ...). */
  more?: { label: string; items: readonly MoreItem[] };
  /** At most ONE primary action (Publish, Add). Never a panel toggle. */
  primary?: ReactNode;
}

export function WorkSurfaceToolbar<FilterKey extends string = string>({
  label,
  testId,
  start,
  end,
  picker,
  scope,
  filter,
  mode,
  more,
  primary,
}: WorkSurfaceToolbarProps<FilterKey>) {
  return (
    <div
      aria-label={label}
      className={clsx(
        "@container flex h-12 shrink-0 items-center gap-2 border-b border-separator bg-surface px-2",
      )}
      data-testid={testId}
      role="toolbar"
    >
      {start ? (
        <PanelToggle
          label={start.label}
          shown={start.shown}
          side="start"
          onToggle={start.onToggle}
        />
      ) : null}
      {picker}
      {scope}
      <span className="min-w-0 flex-1" />
      {filter ? <ToolbarFilter {...filter} /> : null}
      {mode}
      {more ? <ToolbarMore items={more.items} label={more.label} /> : null}
      {primary}
      {end ? (
        <PanelToggle label={end.label} shown={end.shown} side="end" onToggle={end.onToggle} />
      ) : null}
    </div>
  );
}

/** A docked panel's head: what it lists and how many (W2: the count moves here), and an action. */
export function PanelHead({
  title,
  count,
  action,
}: {
  title: string;
  count?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex h-12 shrink-0 items-center gap-2 border-b border-separator px-4">
      <h2 className="type-small min-w-0 truncate font-semibold!">{title}</h2>
      {count ? <span className="type-caption shrink-0 text-muted">{count}</span> : null}
      <span className="min-w-0 flex-1" />
      {action}
    </div>
  );
}
