import { Check } from "@gravity-ui/icons";
import { KPI } from "@heroui-pro/react/kpi";
import { KPIGroup } from "@heroui-pro/react/kpi-group";
import { Dropdown, Label } from "@heroui/react";
import { clsx } from "clsx";
import type { ReactNode } from "react";

import { MenuButton } from "@/components/menu-button/menu-button";
import { Pressable } from "@/components/pressable/pressable";

/*
 * Headline figures (ui.md §3: KPI rows are HeroUI Pro `KPIGroup` + `KPI`, never hand-made tiles).
 * The only file that touches the Pro KPI parts. The value is formatted by the caller (the i18n
 * formatters, or a privacy mark), then set in the KPI value slot; `KPI.Value` is not used
 * because it formats a raw number itself.
 *
 * `wall` is the command centre on a large screen: the same parts, larger, nothing under 18px.
 *
 * `menu` is the figure's own menu (ui.md "The Assistant's fixed places": "Explain this number"
 * lives in the widget's menu). It opens below its button, lined up with the button's end edge.
 */

export interface KpiMenu {
  /** The menu button's accessible name: it says which figure the menu is about. */
  label: string;
  items: readonly { id: string; label: string; icon?: ReactNode; onAction: () => void }[];
}

export function KpiTiles({
  label,
  children,
  layout = "row",
  fill = false,
  className,
}: {
  label: string;
  children: ReactNode;
  /** `row`: one row on wide screens, two columns below. `stack`: one column. `grid`: the caller's columns. */
  layout?: "row" | "stack" | "grid";
  /** The tiles share the height of the box they sit in (the wall's left column). */
  fill?: boolean;
  className?: string;
}) {
  // The columns follow the box's own width (a container query), not the window's: a page with the
  // Assistant docked beside it has far less room than the window says.
  return (
    <div className={clsx("@container", fill && "h-full")}>
      <KPIGroup
        aria-label={label}
        className={clsx(
          fill && "h-full [&>*]:flex-1",
          layout === "row" &&
            "grid grid-cols-2 gap-px bg-separator @min-[1100px]:flex @min-[1100px]:gap-0 @min-[1100px]:divide-x @min-[1100px]:divide-separator @min-[1100px]:bg-surface [&>*:last-child:nth-child(odd)]:col-span-2 @min-[1100px]:[&>*:last-child]:col-auto",
          layout === "stack" && "flex flex-col divide-y divide-separator",
          layout === "grid" && "grid gap-px bg-separator",
          className,
        )}
      >
        {children}
      </KPIGroup>
    </div>
  );
}

export function KpiTile({
  label,
  value,
  hint,
  wall = false,
  className,
  children,
  onPress,
  isSelected = false,
  menu,
  nested = false,
  plain = false,
}: {
  label: string;
  value?: ReactNode;
  hint?: ReactNode;
  wall?: boolean;
  className?: string;
  /** Content in place of a single value (the bands bar, two live counters side by side). */
  children?: ReactNode;
  /** A figure that filters the list under it: the whole tile is the button. */
  onPress?: () => void;
  /** The filter this figure sets is the one in force (said by the tick, not by colour alone). */
  isSelected?: boolean;
  menu?: KpiMenu;
  /** The tile sits inside a panel: one surface step up, never a surface on a surface. */
  nested?: boolean;
  /** A figure set straight into a panel's own layout: the KPI parts with no tile around them. */
  plain?: boolean;
}) {
  return (
    <KPI
      className={clsx(
        "relative min-w-0",
        plain ? "kpi--plain" : nested ? "bg-surface-secondary" : "bg-surface",
        // The whole tile is the target (the title's pressable is stretched over it): the tile
        // shows the states. Selected is the accent tint, the tick and the strong weight.
        onPress && "kpi-pressable",
        onPress && isSelected && "kpi-pressable--selected",
        className,
      )}
    >
      <KPI.Header>
        <KPI.Title
          className={clsx("min-w-0 text-balance", wall && "text-lg", menu && "pe-7")}
          // The Pro title is a <dt> outside a <dl>: its own role says it is a term (axe dlitem).
          role="term"
        >
          {onPress ? (
            <Pressable
              className="after:absolute after:inset-0"
              isSelected={isSelected}
              onPress={onPress}
            >
              {label}
            </Pressable>
          ) : (
            label
          )}
        </KPI.Title>
        {onPress && isSelected ? <Check aria-hidden className="size-4 shrink-0" /> : null}
        {menu && menu.items.length ? (
          <MenuButton
            label={menu.label}
            renderTrigger={(open) => (
              <KPI.Actions aria-label={menu.label} className="z-10" onPress={open} />
            )}
          >
            {menu.items.map((item) => (
              <Dropdown.Item
                key={item.id}
                id={item.id}
                textValue={item.label}
                onAction={item.onAction}
              >
                {item.icon}
                <Label>{item.label}</Label>
              </Dropdown.Item>
            ))}
          </MenuButton>
        ) : null}
      </KPI.Header>
      <KPI.Content className="grid-cols-1">
        {children ?? (
          <div className="flex min-w-0 flex-col gap-1">
            <span
              className={clsx("kpi__value block truncate leading-tight", wall && "text-5xl")}
              data-slot="kpi-value"
            >
              {value}
            </span>
            {hint ? (
              <span className={clsx("text-muted", wall ? "text-lg" : "text-xs")}>{hint}</span>
            ) : null}
          </div>
        )}
      </KPI.Content>
    </KPI>
  );
}

/**
 * A figure with its label above and a line under it, set into a panel's own layout. It is the
 * KPI component (ui.md 5f: stat tiles are the KPI components, never a hand-made card), without
 * a tile of its own.
 */
export function Stat({
  label,
  value,
  hint,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
}) {
  return <KpiTile plain hint={hint} label={label} value={value} />;
}
