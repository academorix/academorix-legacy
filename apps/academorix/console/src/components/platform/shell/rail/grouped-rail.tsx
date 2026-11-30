import { Sidebar } from "@heroui-pro/react/sidebar";
import { clsx } from "clsx";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { useLocation } from "react-router";

import { useTrack } from "@academorix/analytics/react";
import { navItemById } from "@/components/dashboard/nav";
import { Pictogram } from "@/components/dashboard/pictogram";
import { useCanOpen } from "@/functions/access.function";
import { useLabel, useT } from "@/components/i18n/i18n";

import { useRailCounts, usePinnedPages } from "./rail-data";
import { useCountName } from "./rail-count";
import { useConsoleLayout } from "./layout-data";
import { applyLayout } from "./layout-model";
import {
  buildRail,
  canPinMore,
  isPinned,
  layoutRail,
  pinnedRows,
  railPosition,
  sectionHolds,
  type RailPage,
  type RailSection,
  type RailStyle,
} from "./rail-model";
import { Chip, PinAction, RailPip } from "./rail-parts";
import { SectionFlyout } from "./section-flyout";
import {
  closeFlyout,
  flyoutStart,
  pressFlyout,
  shownFlyout,
  syncFlyout,
} from "./rail-flyout-model";
import { accordionOpen, listing, loadOpen, openHolder, saveOpen } from "./rail-open-model";

/*
 * The Grouped rail (ui.md 5e, Navigation style): three labels (Today, People and teams, Business),
 * under them the sections, and under a section its pages on a hairline guide; the Pinned pages come
 * last. A section only opens and closes (accordion: one open at a time; closed by default; the one
 * holding the current page opens with the route; the person's choice is remembered, L15); only a page
 * navigates. A section with one page is that page's link. Folded, a section opens a flyout of its
 * pages beside its icon. The model (`rail-model.ts`) decides what shows; this file draws it.
 */

const ICON = 20;

/** localStorage, or null where the browser refuses even to look (the model also guards each call). */
function deviceStore(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}
const key = {
  section: (id: string) => `section:${id}`,
  page: (id: string) => `page:${id}`,
  pin: (id: string) => `pin:${id}`,
};

export function GroupedRail({
  folded,
  variant = "grouped",
}: {
  folded: boolean;
  /** Workspace draws the same sections without the three labels, and keeps pins in its own list. */
  variant?: Exclude<RailStyle, "two-level">;
}) {
  const t = useT();
  const label = useLabel();
  const track = useTrack();
  const canOpen = useCanOpen();
  const countName = useCountName();
  const { pathname, search } = useLocation();
  const position = railPosition(pathname, search);
  const { counts, feeds } = useRailCounts(canOpen);
  const pins = usePinnedPages(t("console.rail.pinFailed"));
  const { layout } = useConsoleLayout();

  const groups = useMemo(
    () => layoutRail(variant, applyLayout(buildRail({ canOpen, counts }), layout)),
    [variant, canOpen, counts, layout],
  );
  const pinned = useMemo(() => pinnedRows(pins.ids, canOpen), [pins.ids, canOpen]);
  const full = !canPinMore(pins.ids);

  // L15: closed by default; the section holding the current page opens (also when the route changes);
  // what the person opens or closes is remembered on this device. Nothing here navigates.
  // Accordion (ui.md 4): one section open at a time. What was just opened wins; a single page, or a
  // section that links to its index, has nothing to open and leaves the open one alone.
  const holder = position ? key.section(position.sectionId) : null;
  const holderOpens = (id: string | undefined) => {
    const section = groups.flatMap((g) => g.sections).find((s) => s.id === id);
    return !!section && !section.single && listing(section.pages.length) === "list";
  };
  const [expanded, setExpanded] = useState<Set<string>>(() => {
    const open = openHolder(
      loadOpen(deviceStore()),
      holderOpens(position?.sectionId) ? holder : null,
    );
    const first = holder && open.has(holder) ? holder : [...open][0];
    return first ? new Set([first]) : new Set<string>();
  });
  const routeKey = `${holder}|${position?.itemId}`;
  const [seen, setSeen] = useState(routeKey);
  if (seen !== routeKey) {
    setSeen(routeKey);
    setExpanded((s) =>
      holder && holderOpens(position?.sectionId) && !s.has(holder) ? new Set([holder]) : s,
    );
  }
  const remember = (next: Set<string>) => {
    saveOpen(deviceStore(), next);
    return next;
  };

  // Folded: one flyout for the whole rail, anchored to the pressed section's icon. It lives only while
  // the rail stays folded on this route (rail-flyout-model.ts): unfolding, a new route or the section
  // leaving the rail closes it, so a refold never re-opens it by itself.
  const anchor = useRef<HTMLElement | null>(null);
  const anchors = useRef(new Map<string, HTMLElement>());
  const sections = groups.flatMap((g) => g.sections);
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
  // Folded, the label is hidden, which would leave the row without a name for assistive technology.
  const foldedName = (text: string) => (folded ? <span className="sr-only">{text}</span> : null);
  const go = (id: string, href: string) => () =>
    track("click", { target: `nav.${id}`, area: "rail", href });

  const pageRow = (p: RailPage) => {
    const item = navItemById(p.id);
    if (!item) return null;
    const name = label("nav.item", item.id, item.label);
    return (
      <Sidebar.MenuItem
        key={key.page(p.id)}
        aria-label={countName(name, p.count)}
        href={p.href}
        id={key.page(p.id)}
        isCurrent={position?.pageId === p.id}
        textValue={name}
        onAction={go(p.id, p.href)}
      >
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
  };

  const sectionRow = (s: RailSection): ReactNode => {
    const text = sectionName(s);
    const marked = sectionHolds(s.id, position);
    const icon = (
      <Sidebar.MenuIcon className={clsx("relative", marked && "text-foreground")}>
        <span
          ref={(el) => {
            if (el) anchors.current.set(s.id, el);
            else anchors.current.delete(s.id);
          }}
          className="flex"
        >
          <Pictogram name={s.pictogram} size={ICON} />
        </span>
        {folded ? <RailPip count={s.count} /> : null}
        {foldedName(text)}
      </Sidebar.MenuIcon>
    );
    // A section with one page is that page's link; one with too many pages links to its index (L15).
    if (s.single || listing(s.pages.length) === "index") {
      const only = s.pages[0]!;
      return (
        <Sidebar.MenuItem
          key={key.section(s.id)}
          aria-label={countName(text, s.count)}
          href={only.href}
          id={key.section(s.id)}
          isCurrent={marked}
          textValue={text}
          tooltip={text}
          onAction={go(only.id, only.href)}
        >
          {icon}
          <Sidebar.MenuLabel>
            <span title={text}>{text}</span>
          </Sidebar.MenuLabel>
          <Chip count={s.count} />
        </Sidebar.MenuItem>
      );
    }
    if (folded) {
      // Pressing a section on the folded rail opens its flyout; it never navigates.
      return (
        <Sidebar.MenuItem
          key={key.section(s.id)}
          aria-label={countName(text, s.count)}
          data-holds-current={marked ? "true" : undefined}
          id={key.section(s.id)}
          textValue={text}
          tooltip={text}
          onAction={() => {
            anchor.current = anchors.current.get(s.id) ?? null;
            setFlyout((f) => pressFlyout(f, s.id));
          }}
        >
          {icon}
          <Sidebar.MenuLabel>{text}</Sidebar.MenuLabel>
        </Sidebar.MenuItem>
      );
    }
    // No onAction here (ACA-2128, as 4a0d9d35f3 did for the old nav tree): a row with pages and no
    // action is toggled by the tree itself, through onExpandedChange. An onAction of our own ran
    // first and the tree's toggle after it, so the second answer re-opened the section that was open
    // and no other section could open while one was.
    return (
      <Sidebar.MenuItem
        key={key.section(s.id)}
        aria-label={countName(text, s.count)}
        id={key.section(s.id)}
        textValue={text}
      >
        {icon}
        <Sidebar.MenuLabel className={marked ? "font-semibold" : undefined}>
          <span title={text}>{text}</span>
        </Sidebar.MenuLabel>
        <Chip count={s.count} />
        <Sidebar.MenuTrigger>
          <Sidebar.MenuIndicator />
        </Sidebar.MenuTrigger>
        <Sidebar.Submenu>{s.pages.map(pageRow)}</Sidebar.Submenu>
      </Sidebar.MenuItem>
    );
  };

  const pinnedItems = pinned.flatMap((p) => {
    const item = navItemById(p.id);
    if (!item) return [];
    const name = label("nav.item", item.id, item.label);
    return [
      <Sidebar.MenuItem
        key={key.pin(p.id)}
        href={p.href}
        id={key.pin(p.id)}
        isCurrent={position?.itemId === p.id}
        textValue={name}
        tooltip={name}
        onAction={go(p.id, p.href)}
      >
        {folded ? (
          <Sidebar.MenuIcon>
            <Pictogram name={item.pictogram} size={ICON} />
            {foldedName(name)}
          </Sidebar.MenuIcon>
        ) : (
          <span aria-hidden className="rail-pin-dot" />
        )}
        <Sidebar.MenuLabel>
          <span title={name}>{name}</span>
        </Sidebar.MenuLabel>
        <PinAction full={full} id={p.id} name={name} pinned onToggle={pins.toggle} />
      </Sidebar.MenuItem>,
    ];
  });

  return (
    <>
      {feeds}
      <Sidebar.Menu
        showGuideLines
        aria-label={t("console.shell.consoleSections")}
        className={clsx(
          "rail-grouped gap-1 [--sidebar-menu-row-gap:0.25rem]",
          // 12 px of inset with the content's 6 px; folded, the 56 px rail keeps its own.
          !folded && "px-1.5",
        )}
        expandedKeys={expanded}
        // The tree reports the set it toggled from the one it was drawn with: compare with that one.
        onExpandedChange={(keys) =>
          setExpanded(remember(accordionOpen(expanded, [...keys].map(String))))
        }
      >
        {groups.map((g) => (
          <Sidebar.MenuSection key={g.id} id={`label:${g.id}`}>
            {g.label === null ? null : (
              <Sidebar.MenuHeader>
                {t.dynamic(`console.rail.label.${g.id}`, g.label)}
              </Sidebar.MenuHeader>
            )}
            {g.sections.map(sectionRow)}
          </Sidebar.MenuSection>
        ))}
        {(variant === "grouped" || folded) && pinnedItems.length ? (
          <Sidebar.MenuSection key="pinned" className="rail-pinned" id="pinned">
            <Sidebar.MenuHeader>{t("console.rail.pinned")}</Sidebar.MenuHeader>
            {pinnedItems}
          </Sidebar.MenuSection>
        ) : null}
      </Sidebar.Menu>
      {/* Mounted only while a section's flyout shows on the folded rail, never hidden in place. */}
      {flyoutSection ? (
        <SectionFlyout
          anchor={anchor}
          currentPage={position?.pageId}
          section={flyoutSection}
          title={sectionName(flyoutSection)}
          onClose={() => setFlyout(closeFlyout)}
        />
      ) : null}
    </>
  );
}
