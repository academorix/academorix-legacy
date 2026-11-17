import { useT } from "@/lib/i18n";
import {
  ArrowLeft,
  ArrowRight,
  ArrowsExpand,
  LayoutSideContentLeft,
  Sliders,
} from "@gravity-ui/icons";
import { Button, ButtonGroup, Popover, SearchField, Tooltip } from "@heroui/react";
import { clsx } from "clsx";
import { useCallback, useState, type ComponentType, type ReactNode, type SVGProps } from "react";
import { useResolvedPath } from "react-router";

import { useMediaQuery } from "../crud/use-media-query";
import { RouteHelpButton, TitleWithHelp } from "../help/page-help";
import type { PageHelpId } from "../help/registry";
import { currentNavItem } from "../nav";
import { PageActionsSlot, useShellChrome } from "./shell-layout";
import { ViewSegment } from "./view-segment";

/*
 * PageShell — the three console page layouts. Pick by what the page is FOR:
 *
 *   document  settings, forms, a record's detail — one centred column ≤ 720px
 *   list      tables and card grids — wide, with a sticky toolbar row
 *             (title · search · Filters popover · actions)
 *   canvas    boards, calendars, maps, kanbans — full-bleed and exactly the viewport
 *             height: a compact one-row header (title · date nav · view switcher ·
 *             Filters · Focus · actions), filters in a popover or a collapsible slim
 *             rail, and a content area that fills the rest and scrolls internally.
 *             "Focus" collapses the primary sidebar to its icon rail, remembered per page.
 *
 * Drawers keep working unchanged: route overlays still render through the page's
 * <Outlet/> (RoutePage), outside PageShell.
 */

export type PageShellVariant = "document" | "list" | "canvas";

export interface PageSearch {
  value: string;
  onChange: (value: string) => void;
  /** Accessible name; also the placeholder when none is given. */
  label?: string;
  placeholder?: string;
}

export interface PageShellProps {
  variant: PageShellVariant;
  title: ReactNode;
  /** Muted line under the title (document, list) or after it (canvas, wide screens). */
  description?: ReactNode;
  /** Buttons on the end side of the header / toolbar. ONE primary. */
  actions?: ReactNode;
  /** list · canvas — a search field in the toolbar. */
  search?: PageSearch;
  /** list · canvas — filter controls; rendered in a popover (or a rail, see filterMode). */
  filters?: ReactNode;
  /** Number of active filters, shown on the Filters button. */
  filterCount?: number;
  /** canvas — "popover" (default) or a collapsible slim "rail" on the start side (≥ 900px). */
  filterMode?: "popover" | "rail";
  /** canvas — <DateNav/>. */
  dateNav?: ReactNode;
  /** canvas — <ViewSwitcher/>. */
  views?: ReactNode;
  /** Key for per-page memory (Focus, rail open). Defaults to the pathname. */
  pageId?: string;
  /** document — a back link or breadcrumb above the title. */
  eyebrow?: ReactNode;
  /** An ⓘ beside the title that opens the page's help drawer (help/registry.ts). */
  help?: PageHelpId;
  className?: string;
  children: ReactNode;
}

const WIDE = "(min-width: 900px)";

// --- per-page memory ---------------------------------------------------------------------

function readFlag(key: string, fallback: boolean): boolean {
  try {
    const v = window.localStorage.getItem(key);
    return v === null ? fallback : v === "1";
  } catch {
    return fallback;
  }
}

/** A boolean remembered in localStorage (per-browser convenience only). */
export function usePersistentFlag(key: string, fallback = false): [boolean, (v: boolean) => void] {
  const [state, setState] = useState(() =>
    typeof window === "undefined" ? fallback : readFlag(key, fallback),
  );
  const [lastKey, setLastKey] = useState(key);
  if (lastKey !== key) {
    setLastKey(key);
    setState(typeof window === "undefined" ? fallback : readFlag(key, fallback));
  }
  const set = useCallback(
    (v: boolean) => {
      setState(v);
      try {
        window.localStorage.setItem(key, v ? "1" : "0");
      } catch {
        /* storage blocked — the toggle still works for this visit */
      }
    },
    [key],
  );
  return [state, set];
}

// --- toolbar pieces ------------------------------------------------------------------------

function ToolbarSearch({ search, className }: { search: PageSearch; className?: string }) {
  const label = search.label ?? "Search";
  return (
    <SearchField
      aria-label={label}
      className={clsx("w-full sm:w-64", className)}
      value={search.value}
      onChange={search.onChange}
    >
      <SearchField.Group>
        <SearchField.SearchIcon />
        <SearchField.Input placeholder={search.placeholder ?? label} />
        <SearchField.ClearButton />
      </SearchField.Group>
    </SearchField>
  );
}

function FilterLabel({ count }: { count?: number }) {
  const t = useT();
  return (
    <>
      <Sliders aria-hidden className="size-4" />
      <span>{t("console.athletes.list.filters")}</span>
      {count ? (
        <span className="type-data ms-0.5 rounded-control bg-accent px-1 text-[11px] leading-4 text-accent-foreground">
          {count}
        </span>
      ) : null}
    </>
  );
}

/** A "Filters" button that opens its controls in a popover. */
export function FiltersPopover({
  children,
  count,
  compact = false,
}: {
  children: ReactNode;
  count?: number;
  /** Icon-only trigger (narrow headers). */
  compact?: boolean;
}) {
  const t = useT();
  return (
    <Popover>
      <Button
        aria-label={count ? `Filters, ${count} active` : "Filters"}
        isIconOnly={compact}
        size="sm"
        variant="secondary"
      >
        {compact ? <Sliders aria-hidden className="size-4" /> : <FilterLabel count={count} />}
      </Button>
      <Popover.Content className="w-80 max-w-[calc(100vw-2rem)]" placement="bottom end">
        <Popover.Dialog aria-label={t("console.athletes.list.filters")}>
          <div className="flex flex-col gap-3">{children}</div>
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}

/** ‹ Today › and the visible period's label. */
export function DateNav({
  label,
  onPrev,
  onNext,
  onToday,
  prevLabel = "Previous",
  nextLabel = "Next",
}: {
  label: ReactNode;
  onPrev: () => void;
  onNext: () => void;
  onToday?: () => void;
  prevLabel?: string;
  nextLabel?: string;
}) {
  const t = useT();
  return (
    <div className="flex min-w-0 items-center gap-2">
      <ButtonGroup size="sm" variant="secondary">
        <Button isIconOnly aria-label={prevLabel} onPress={onPrev}>
          <ArrowLeft aria-hidden className="size-4 rtl:rotate-180" />
        </Button>
        {onToday ? (
          <Button onPress={onToday}>{t("console.analytics.overview.today")}</Button>
        ) : null}
        <Button isIconOnly aria-label={nextLabel} onPress={onNext}>
          <ArrowRight aria-hidden className="size-4 rtl:rotate-180" />
        </Button>
      </ButtonGroup>
      <span aria-live="polite" className="type-label truncate">
        {label}
      </span>
    </div>
  );
}

export interface ViewOption<T extends string> {
  id: T;
  label: string;
  icon?: ComponentType<SVGProps<SVGSVGElement>>;
}

/**
 * A compact segmented view switcher (Day / Week / … / Map) — ViewSegment. Kept as the
 * PageShell `views` slot's name; new code can use ViewSegment directly.
 */
export function ViewSwitcher<T extends string>({
  value,
  onChange,
  options,
  ariaLabel = "View",
}: {
  value: T;
  onChange: (v: T) => void;
  options: readonly ViewOption<T>[];
  ariaLabel?: string;
}) {
  return <ViewSegment ariaLabel={ariaLabel} options={options} value={value} onChange={onChange} />;
}

function FocusToggle({ focus, onChange }: { focus: boolean; onChange: (v: boolean) => void }) {
  const t = useT();
  const label = focus ? t("console.layout.exitFocus") : t("console.layout.focus");
  return (
    <Tooltip delay={400}>
      <Button
        isIconOnly
        aria-label={label}
        aria-pressed={focus}
        size="sm"
        variant={focus ? "secondary" : "ghost"}
        onPress={() => onChange(!focus)}
      >
        <ArrowsExpand aria-hidden className="size-4" />
      </Button>
      <Tooltip.Content>
        {focus ? t("console.layout.showSidebar") : t("console.layout.focusCollapse")}
      </Tooltip.Content>
    </Tooltip>
  );
}

// --- the three layouts -------------------------------------------------------------------

function DocumentLayout({
  title,
  description,
  actions,
  eyebrow,
  help,
  className,
  children,
}: PageShellProps) {
  return (
    <div
      className={clsx("mx-auto w-full max-w-[720px] space-y-6", className)}
      data-page-layout="document"
    >
      <header className="space-y-2">
        {eyebrow}
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <TitleWithHelp help={help}>
              <h1 className="type-title text-[28px] leading-none italic">{title}</h1>
            </TitleWithHelp>
            {description ? <p className="type-small mt-2 text-muted">{description}</p> : null}
          </div>
          {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
        </div>
      </header>
      {children}
    </div>
  );
}

function ListLayout({
  title,
  description,
  actions,
  search,
  filters,
  filterCount,
  help,
  className,
  children,
}: PageShellProps) {
  const wide = useMediaQuery(WIDE);
  return (
    <div className={clsx("space-y-4", className)} data-page-layout="list">
      <div
        className="sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-10 -mx-4 border-b border-separator bg-background/90 px-4 py-2.5 backdrop-blur sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8"
        data-slot="page-toolbar"
      >
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <div className="me-auto min-w-0">
            <TitleWithHelp help={help}>
              <h1 className="type-title truncate type-h2 leading-tight italic">{title}</h1>
            </TitleWithHelp>
          </div>
          {search ? <ToolbarSearch className="order-last sm:order-none" search={search} /> : null}
          {filters ? (
            <FiltersPopover compact={!wide} count={filterCount}>
              {filters}
            </FiltersPopover>
          ) : null}
          <div className="flex flex-wrap items-center gap-2 empty:hidden">
            <PageActionsSlot />
            {actions}
          </div>
        </div>
      </div>
      {description ? <p className="type-small -mt-1 text-muted">{description}</p> : null}
      {children}
    </div>
  );
}

function CanvasLayout({
  title,
  description,
  actions,
  search,
  filters,
  filterCount,
  filterMode = "popover",
  dateNav,
  views,
  pageId,
  help,
  className,
  children,
}: PageShellProps & { pageId: string }) {
  const t = useT();
  const wide = useMediaQuery(WIDE);
  const [focus, setFocus] = usePersistentFlag(`academorix.console.focus:${pageId}`);
  const [railOpen, setRailOpen] = usePersistentFlag(
    `academorix.console.filter-rail:${pageId}`,
    true,
  );
  useShellChrome("canvas", wide && focus);
  const rail = filters && filterMode === "rail" && wide;

  return (
    <div className={clsx("flex h-full min-h-0 flex-col", className)} data-page-layout="canvas">
      <header
        className="flex min-h-12 shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-separator px-3 py-1.5 sm:px-4"
        data-slot="canvas-header"
      >
        {/* ≥ 900px one row: title · date nav · … · views · search · filters · Focus · actions.
            Narrow: title + actions, then date nav + filters, then the view switcher. */}
        <div className={clsx("flex min-w-0 items-baseline gap-2", !wide && "flex-1")}>
          {typeof title === "string" ? (
            <h1 className="type-title truncate type-h3 leading-tight italic">{title}</h1>
          ) : (
            // A custom title (an editable name, a back link) brings its own heading.
            <div className="min-w-0">{title}</div>
          )}
          <RouteHelpButton className="self-center" help={help} />
          {description && wide ? (
            <span className="type-small hidden truncate text-muted 2xl:inline">{description}</span>
          ) : null}
        </div>
        {!wide && actions ? <div className="flex items-center gap-1.5">{actions}</div> : null}
        {wide ? dateNav : null}
        {!wide && (dateNav || (filters && !rail)) ? (
          <div className="order-1 flex w-full min-w-0 items-center gap-2">
            <div className="min-w-0 flex-1">{dateNav}</div>
            {filters ? (
              <FiltersPopover compact count={filterCount}>
                {filters}
              </FiltersPopover>
            ) : null}
          </div>
        ) : null}
        {wide ? <div className="flex-1" /> : null}
        {views ? (
          <div className={clsx(!wide && "order-2 -mx-1 w-full overflow-x-auto px-1")}>{views}</div>
        ) : null}
        {search ? (
          <ToolbarSearch className={clsx("sm:w-52", !wide && "order-2")} search={search} />
        ) : null}
        {filters ? (
          rail ? (
            <Button
              aria-expanded={railOpen}
              aria-label={
                railOpen ? t("console.layout.hideFilters") : t("console.layout.showFilters")
              }
              size="sm"
              variant={railOpen ? "secondary" : "ghost"}
              onPress={() => setRailOpen(!railOpen)}
            >
              <LayoutSideContentLeft aria-hidden className="size-4 rtl:-scale-x-100" />
              <span>{t("console.athletes.list.filters")}</span>
              {filterCount ? <span className="type-data text-[11px]">{filterCount}</span> : null}
            </Button>
          ) : wide ? (
            <FiltersPopover count={filterCount}>{filters}</FiltersPopover>
          ) : null
        ) : null}
        {wide ? <FocusToggle focus={focus} onChange={setFocus} /> : null}
        {wide && actions ? <div className="flex items-center gap-2">{actions}</div> : null}
      </header>
      <div className="flex min-h-0 flex-1">
        {rail && railOpen ? (
          <aside
            aria-label={t("console.athletes.list.filters")}
            className="flex w-60 shrink-0 flex-col gap-3 overflow-y-auto border-e border-separator p-3"
            data-slot="canvas-filter-rail"
          >
            {filters}
          </aside>
        ) : null}
        <div className="relative min-h-0 min-w-0 flex-1 overflow-auto" data-slot="canvas-content">
          {children}
        </div>
      </div>
    </div>
  );
}

function ChromeFor({ variant }: { variant: "document" | "list" }) {
  useShellChrome(variant);
  return null;
}

export function PageShell(props: PageShellProps) {
  // The page's own route path, not the URL: a drawer open over the page (a child route) must
  // not switch the page's remembered focus and filter rail (T16).
  const { pathname } = useResolvedPath(".");
  if (props.variant === "canvas")
    return <CanvasLayout {...props} pageId={props.pageId ?? pathname} />;
  return (
    <>
      <ChromeFor variant={props.variant} />
      {props.variant === "list" ? <ListLayout {...props} /> : <DocumentLayout {...props} />}
    </>
  );
}
