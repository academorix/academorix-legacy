import { KPI } from "@heroui-pro/react/kpi";
import { KPIGroup } from "@heroui-pro/react/kpi-group";
import { clsx } from "clsx";
import type { ReactNode } from "react";

/*
 * Headline figures (ui.md §3: KPI rows are HeroUI Pro `KPIGroup` + `KPI`, never hand-made tiles).
 * The only file that touches the Pro KPI parts. The value is formatted by the caller (the i18n
 * formatters, or a privacy mark), then set in the KPI value slot; `KPI.Value` is not used
 * because it formats a raw number itself.
 *
 * `wall` is the command centre on a large screen: the same parts, larger, nothing under 18px.
 */

export function KpiTiles({
  label,
  children,
  layout = "row",
  className,
}: {
  label: string;
  children: ReactNode;
  /** `row`: one row on wide screens, two columns below. `stack`: one column. `grid`: the caller's columns. */
  layout?: "row" | "stack" | "grid";
  className?: string;
}) {
  return (
    <KPIGroup
      aria-label={label}
      className={clsx(
        layout === "row" &&
          "grid grid-cols-2 gap-px bg-separator xl:flex xl:gap-0 xl:divide-x xl:divide-separator xl:bg-surface [&>*:last-child:nth-child(odd)]:col-span-2 xl:[&>*:last-child]:col-auto",
        layout === "stack" && "flex flex-col divide-y divide-separator",
        layout === "grid" && "grid gap-px bg-separator",
        className,
      )}
    >
      {children}
    </KPIGroup>
  );
}

export function KpiTile({
  label,
  value,
  hint,
  wall = false,
  className,
  children,
}: {
  label: string;
  value?: ReactNode;
  hint?: ReactNode;
  wall?: boolean;
  className?: string;
  /** Content in place of a single value (the bands bar, two live counters side by side). */
  children?: ReactNode;
}) {
  return (
    <KPI className={clsx("min-w-0 bg-surface", className)}>
      <KPI.Header>
        <KPI.Title className={clsx(wall ? "text-lg" : "truncate")}>{label}</KPI.Title>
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
