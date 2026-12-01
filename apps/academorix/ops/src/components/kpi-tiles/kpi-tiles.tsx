import { TriangleExclamation } from "@gravity-ui/icons";
import { KPI } from "@heroui-pro/react/kpi";
import { KPIGroup } from "@heroui-pro/react/kpi-group";
import { Button, Skeleton } from "@heroui/react";
import { Children, type ReactNode } from "react";
import { Link } from "react-router";

import { useT } from "@/components/i18n/i18n";

/*
 * Headline figures above a page (ui.md §3: KPI rows are HeroUI Pro `KPIGroup` + `KPI`, never
 * hand-made tiles). The only place the operator app touches the Pro KPI components, so a library
 * swap is this file.
 *
 * The value is formatted by the app's i18n formatter (counts, and money from integer minor units),
 * then set in the KPI value slot. `KPI.Value` is not used: it formats a raw number itself, which
 * would turn minor-unit money into a float and bypass the operator's locale and currency rules.
 */

/** A row of `KpiTile`s on one KPIGroup surface: one row with dividers on wide screens, two columns below. */
export function KpiTiles({ label, children }: { label?: string; children: ReactNode }) {
  const count = Children.toArray(children).filter(Boolean).length;
  return (
    <KPIGroup
      aria-label={label}
      className={[
        "grid grid-cols-2 gap-px bg-separator xl:flex xl:gap-0 xl:divide-x xl:divide-separator xl:bg-surface",
        count % 2 === 1 ? "[&>*:last-child]:col-span-2 xl:[&>*:last-child]:col-auto" : "",
        count === 1 ? "grid-cols-1" : "",
      ].join(" ")}
    >
      {children}
    </KPIGroup>
  );
}

/**
 * One figure: a label, the formatted value and an optional short line under it. `to` makes the
 * whole tile a link to the page behind the figure; `onPress` makes it a toggle button that filters
 * the list under it (board OpsAcademies: "figure tiles that filter"), pressed while `isSelected`.
 * `state` covers a figure whose own read is still loading or failed (the dashboard loads each block
 * on its own). `warning` marks a figure near or over its allowance (ACA-2634): the hint gets the
 * warning tone and icon, and its words say why, so the state is never colour alone.
 */
export function KpiTile({
  label,
  value,
  hint,
  to,
  onPress,
  isSelected = false,
  state = "ready",
  warning = false,
}: {
  label: string;
  value: string;
  hint?: string;
  to?: string;
  onPress?: () => void;
  isSelected?: boolean;
  state?: "loading" | "error" | "ready";
  warning?: boolean;
}) {
  const t = useT();
  const body = (
    <>
      <KPI.Header>
        <KPI.Title className="truncate">{label}</KPI.Title>
      </KPI.Header>
      <KPI.Content className="grid-cols-1">
        <div className="flex min-w-0 flex-col gap-1">
          {state === "loading" ? (
            <Skeleton aria-label={t("ops.state.loading")} className="h-8 w-16" />
          ) : (
            <span
              className="kpi__value block truncate leading-tight tabular-nums"
              data-slot="kpi-value"
            >
              {state === "error" ? "—" : value}
            </span>
          )}
          {state === "error" ? (
            <span className="text-xs text-danger">{t("ops.state.error")}</span>
          ) : hint && warning ? (
            <span className="flex items-center gap-1 text-xs text-warning">
              <TriangleExclamation aria-hidden className="size-3 shrink-0" />
              {hint}
            </span>
          ) : hint ? (
            <span className="text-xs text-muted">{hint}</span>
          ) : null}
        </div>
      </KPI.Content>
    </>
  );
  if (onPress)
    // A toggle: pressed reads as the accent tint with a stronger edge, and `aria-pressed` says it,
    // so the state is never colour alone (ui.md 5g.3 "Current place").
    return (
      <KPI className={["min-w-0 p-0", isSelected ? "bg-accent-soft" : "bg-surface"].join(" ")}>
        <Button
          fullWidth
          aria-pressed={isSelected}
          className="h-full min-w-0 flex-col items-stretch justify-start p-4 text-start font-normal"
          isDisabled={state !== "ready"}
          variant="ghost"
          onPress={onPress}
        >
          {body}
        </Button>
      </KPI>
    );
  if (!to) return <KPI className="min-w-0 bg-surface">{body}</KPI>;
  // The link fills the tile, so its name is the tile's text, as before.
  return (
    <KPI className="min-w-0 bg-surface p-0">
      <Link
        className="flex h-full min-w-0 flex-col p-4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
        to={to}
      >
        {body}
      </Link>
    </KPI>
  );
}
