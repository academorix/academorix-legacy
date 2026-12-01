import { Button, Chip as LibraryChip } from "@heroui/react";
import { Sidebar } from "@heroui-pro/react/sidebar";
import { clsx } from "clsx";
import { useLayoutEffect, useMemo, useRef, useState, type JSX } from "react";
import { useLocation, useNavigate } from "react-router";

import { useTrack } from "@academorix/analytics/react";
import { navItemById } from "@/components/dashboard/nav";
import { Pictogram } from "@/components/dashboard/pictogram";
import { SelectedMark } from "@/components/platform/selected-mark";
import { useCanOpen } from "@/functions/access.function";
import { useLabel, useT } from "@/components/i18n/i18n";

import { useCountName } from "./rail-count";
import { useConsoleLayout } from "./layout-data";
import { applyLayout } from "./layout-model";
import { usePinnedPages, useRailCounts } from "./rail-data";
import {
  buildRail,
  canPinMore,
  countText,
  isPinned,
  layoutRail,
  panelSection,
  pinnedRows,
  railPosition,
  type RailCount,
  type RailSection,
} from "./rail-model";
import type { RailBodyProps } from "./rail-body";
import { Chip, PinAction } from "./rail-parts";
import { RailFoot } from "./rail-foot";
import { RailHead } from "./rail-head";
import { RailTip } from "./rail-tip";
import { SectionFlyout } from "./section-flyout";
import {
  closeFlyout,
  flyoutStart,
  pressFlyout,
  shownFlyout,
  syncFlyout,
} from "./rail-flyout-model";

/*
 * The Two-level rail (R1-04a, plan decision 17): a 56 px strip of the sections (an icon each, a
 * tooltip with its name, a count) and a 208 px panel with the head, the current section's pages and the
 * foot. Folding hides the panel and leaves the strip, with the head and foot as icons; a section then
 * opens the same flyout the Grouped rail uses. It draws the same model as Grouped, so the same sections
 * and pages show; only the layout differs. The current section takes the selected look (the accent
 * tint, its `--lit-edge` ring and the corner dot of `SelectedMark`; CN-1a, never a bar on one side) and
 * `aria-current`, never colour alone; counts are numbers, filled for what waits for you and outlined
 * for overdue.
 */

const STRIP = 56;
const PANEL = 208;
const ICON = 20;

/** The strip is 56 px wide and the panel 208: the sidebar takes both widths while this style is mounted. */
function useSidebarWidths(root: React.RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const els = [".sidebar", ".sidebar__offcanvas-wrapper"].flatMap((q) => {
      const el = root.current?.closest<HTMLElement>(q);
      return el ? [el] : [];
    });
    for (const el of els) {
      el.style.setProperty("--sidebar-width", `${STRIP + PANEL}px`);
      el.style.setProperty("--sidebar-width-collapsed", `${STRIP}px`);
    }
    return () => {
      for (const el of els) {
        el.style.removeProperty("--sidebar-width");
        el.style.removeProperty("--sidebar-width-collapsed");
      }
    };
  }, [root]);
}

function StripCount({ count }: { count: RailCount }) {
  return (
    // data-count goes on a library part (lead, 18 Nov): the theme's count look styles the Chip.
    <LibraryChip
      aria-hidden
      className="pointer-events-none absolute end-0 top-0"
      data-count={count.look}
      size="sm"
    >
      {countText(count.value)}
    </LibraryChip>
  );
}

export function TwoLevelRail({ folded, inSettings }: RailBodyProps): JSX.Element {
  const t = useT();
  const label = useLabel();
  const track = useTrack();
  const navigate = useNavigate();
  const canOpen = useCanOpen();
  const countName = useCountName();
  const { pathname, search } = useLocation();
  const position = railPosition(pathname, search);
  const { counts, feeds } = useRailCounts(canOpen);
  const pins = usePinnedPages(t("console.rail.pinFailed"));
  const { layout } = useConsoleLayout();
  const root = useRef<HTMLDivElement>(null);
  useSidebarWidths(root);

  const sections = useMemo(
    () =>
      layoutRail("two-level", applyLayout(buildRail({ canOpen, counts }), layout)).flatMap(
        (g) => g.sections,
      ),
    [canOpen, counts, layout],
  );
  const pinned = useMemo(() => pinnedRows(pins.ids, canOpen), [pins.ids, canOpen]);
  const full = !canPinMore(pins.ids);

  // The strip's choice lasts until the route moves to another section.
  const [chosen, setChosen] = useState<string | null>(null);
  const routeKey = `${position?.sectionId}|${position?.itemId}`;
  const [seen, setSeen] = useState(routeKey);
  if (seen !== routeKey) {
    setSeen(routeKey);
    setChosen(null);
  }
  const shown = panelSection(sections, chosen, position);

  // Folded, a section opens the flyout. It lives only while the strip stays folded on this route
  // (rail-flyout-model.ts): unfolding, a new route or the section leaving the strip closes it.
  const anchor = useRef<HTMLElement | null>(null);
  const [drawnFlyout, setFlyout] = useState(() => flyoutStart(folded, routeKey));
  const fly = syncFlyout(drawnFlyout, {
    folded,
    route: routeKey,
    has: (id) => sections.some((s) => s.id === id),
  });
  if (fly !== drawnFlyout) setFlyout(fly);
  const flyout = shownFlyout(fly, folded);
  const flyoutSection = flyout === null ? null : (sections.find((s) => s.id === flyout) ?? null);

  const sectionName = (s: RailSection) => t.dynamic(`nav.section.${s.id}`, s.id);
  const go = (id: string, href: string) =>
    track("click", { target: `nav.${id}`, area: "rail", href });

  const press = (s: RailSection, el: HTMLElement | null) => {
    if (!folded) {
      setChosen(s.id);
      return;
    }
    if (s.single) {
      const only = s.pages[0]!;
      go(only.id, only.href);
      void navigate(only.href);
      return;
    }
    anchor.current = el;
    setFlyout((f) => pressFlyout(f, s.id));
  };

  const strip = (
    <nav
      aria-label={t("console.shell.consoleSections")}
      className="titlebar-pad-top flex shrink-0 flex-col items-center gap-3 border-e border-separator py-2"
      style={{ width: STRIP }}
    >
      {folded ? <RailHead folded /> : null}
      <ul className="flex flex-col items-center gap-1">
        {sections.map((s) => {
          const name = sectionName(s);
          const holds = position?.sectionId === s.id;
          const picked = !folded && shown?.id === s.id;
          return (
            <li key={s.id} className="relative">
              <RailTip label={name}>
                <Button
                  isIconOnly
                  aria-current={holds ? "true" : undefined}
                  aria-label={countName(name, s.count)}
                  aria-pressed={folded ? undefined : picked}
                  className={clsx(
                    "relative size-10 text-muted",
                    holds
                      ? "bg-accent-soft text-accent-soft-foreground inset-ring inset-ring-(--lit-edge)"
                      : picked && "bg-default text-foreground",
                  )}
                  data-testid={`rail-section-${s.id}`}
                  variant="ghost"
                  onPress={(e) => press(s, e.target as HTMLElement)}
                >
                  <SelectedMark placement="corner" shown={holds} />
                  <Pictogram name={s.pictogram} size={ICON} />
                </Button>
              </RailTip>
              {s.count ? <StripCount count={s.count} /> : null}
            </li>
          );
        })}
      </ul>
      {folded ? (
        <div className="mt-auto pb-1">
          <RailFoot currentSettings={inSettings} folded />
        </div>
      ) : null}
    </nav>
  );

  const pageRows = shown?.pages.map((p) => {
    const item = navItemById(p.id);
    if (!item) return null;
    const name = label("nav.item", item.id, item.label);
    return (
      <Sidebar.MenuItem
        key={p.id}
        aria-label={countName(name, p.count)}
        href={p.href}
        id={`page:${p.id}`}
        isCurrent={position?.pageId === p.id}
        textValue={name}
        onAction={() => go(p.id, p.href)}
      >
        <Sidebar.MenuIcon>
          <Pictogram name={item.pictogram} size={ICON} />
        </Sidebar.MenuIcon>
        <Sidebar.MenuLabel>
          <span title={name}>{name}</span>
        </Sidebar.MenuLabel>
        <Chip count={p.count} />
        <PinAction
          full={full}
          id={p.id}
          name={name}
          pinned={isPinned(pins.ids, p.id)}
          onToggle={pins.toggle}
        />
      </Sidebar.MenuItem>
    );
  });

  const pinnedItems = pinned.flatMap((p) => {
    const item = navItemById(p.id);
    if (!item) return [];
    const name = label("nav.item", item.id, item.label);
    return [
      <Sidebar.MenuItem
        key={p.id}
        href={p.href}
        id={`pin:${p.id}`}
        isCurrent={position?.itemId === p.id}
        textValue={name}
        onAction={() => go(p.id, p.href)}
      >
        <Sidebar.MenuIcon>
          <Pictogram name={item.pictogram} size={ICON} />
        </Sidebar.MenuIcon>
        <Sidebar.MenuLabel>
          <span title={name}>{name}</span>
        </Sidebar.MenuLabel>
        <PinAction full={full} id={p.id} name={name} pinned onToggle={pins.toggle} />
      </Sidebar.MenuItem>,
    ];
  });

  const panel = folded ? null : (
    <div className="flex min-w-0 flex-1 flex-col" style={{ width: PANEL }}>
      <div className="titlebar-pad-top px-1.5 pt-2 pb-2">
        <RailHead folded={false} />
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-1.5 py-1">
        {shown ? (
          <>
            <h2 className="type-label px-2 text-muted">{sectionName(shown)}</h2>
            <Sidebar.Menu
              aria-label={t("console.rail.sectionPages", { section: sectionName(shown) })}
              className="gap-1 [--sidebar-menu-row-gap:0.25rem]"
            >
              {pageRows}
            </Sidebar.Menu>
          </>
        ) : null}
        {pinnedItems.length ? (
          <>
            <h2 className="type-label px-2 text-muted">{t("console.rail.pinned")}</h2>
            <Sidebar.Menu
              aria-label={t("console.rail.pinned")}
              className="gap-1 [--sidebar-menu-row-gap:0.25rem]"
            >
              {pinnedItems}
            </Sidebar.Menu>
          </>
        ) : null}
      </div>
      <div className="px-1.5 pb-2">
        <RailFoot currentSettings={inSettings} folded={false} />
      </div>
    </div>
  );

  return (
    <div ref={root} className="flex min-h-0 flex-1" data-rail-style="two-level">
      {feeds}
      {strip}
      {panel}
      {/* Mounted only while a section's flyout shows on the folded strip, never hidden in place. */}
      {flyoutSection ? (
        <SectionFlyout
          anchor={anchor}
          currentPage={position?.pageId}
          section={flyoutSection}
          title={sectionName(flyoutSection)}
          onClose={() => setFlyout(closeFlyout)}
        />
      ) : null}
    </div>
  );
}
