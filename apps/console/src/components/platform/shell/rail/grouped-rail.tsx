import { Ellipsis, Pin, PinSlash } from "@gravity-ui/icons";
import { Description, Dropdown, Label } from "@heroui/react";
import { Sidebar } from "@heroui-pro/react/sidebar";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { useLocation } from "react-router";

import { useTrack } from "@academorix/analytics/react";
import { navItemById } from "@/components/dashboard/nav";
import { accordionFromKeys, openForRoute, toggleGroup } from "@/components/dashboard/nav-model";
import { Pictogram } from "@/components/dashboard/pictogram";
import { useCanOpen } from "@/lib/access";
import { useLabel, useT } from "@/lib/i18n";

import { useRailCounts, usePinnedPages } from "./rail-data";
import { useCountName } from "./rail-count";
import {
  buildRail,
  canPinMore,
  countText,
  isPinned,
  pinnedRows,
  railPosition,
  sectionHolds,
  type RailCount,
  type RailPage,
  type RailSection,
} from "./rail-model";
import { SectionFlyout } from "./section-flyout";

/*
 * The Grouped rail (ui.md 5e, Navigation style): three labels (Today, People and teams, Business),
 * under them the sections, and under a section its pages on a hairline guide. A section only opens
 * and closes (one open at a time; the one holding the current page opens with the route); only a page
 * navigates. A section with one page is that page's link. Folded, a section opens a flyout of its
 * pages beside its icon. The model (`rail-model.ts`) decides what shows; this file draws it.
 */

const ICON = 20;
const key = {
  section: (id: string) => `section:${id}`,
  page: (id: string) => `page:${id}`,
  pin: (id: string) => `pin:${id}`,
};

/** The chip of a count: filled for what is waiting for you, outlined for what is overdue. */
function Chip({ count }: { count: RailCount | null }) {
  if (!count) return null;
  return (
    <Sidebar.MenuChip aria-hidden data-count={count.look}>
      {countText(count.value)}
    </Sidebar.MenuChip>
  );
}

/** Pin or unpin from a page's row menu. A full list (twelve) leaves "Pin" off with the reason. */
function PinAction({
  id,
  name,
  pinned,
  full,
  onToggle,
}: {
  id: string;
  name: string;
  pinned: boolean;
  full: boolean;
  onToggle: (id: string) => void;
}) {
  const t = useT();
  const blocked = !pinned && full;
  return (
    <Sidebar.MenuActions>
      <Dropdown>
        <Sidebar.MenuAction aria-label={t("console.rail.pageActions", { page: name })}>
          <Ellipsis aria-hidden />
        </Sidebar.MenuAction>
        <Dropdown.Popover className="min-w-48" placement="bottom start">
          <Dropdown.Menu
            aria-label={t("console.rail.pageActions", { page: name })}
            disabledKeys={blocked ? ["pin"] : []}
            onAction={() => onToggle(id)}
          >
            <Dropdown.Item
              id="pin"
              textValue={
                pinned
                  ? t("console.rail.unpin", { page: name })
                  : t("console.rail.pin", { page: name })
              }
            >
              {pinned ? (
                <PinSlash aria-hidden className="size-4" />
              ) : (
                <Pin aria-hidden className="size-4" />
              )}
              <div className="flex min-w-0 flex-1 flex-col">
                <Label>
                  {pinned
                    ? t("console.rail.unpin", { page: name })
                    : t("console.rail.pin", { page: name })}
                </Label>
                {blocked ? <Description>{t("console.rail.pinFull")}</Description> : null}
              </div>
            </Dropdown.Item>
          </Dropdown.Menu>
        </Dropdown.Popover>
      </Dropdown>
    </Sidebar.MenuActions>
  );
}

export function GroupedRail({ folded }: { folded: boolean }) {
  const t = useT();
  const label = useLabel();
  const track = useTrack();
  const canOpen = useCanOpen();
  const countName = useCountName();
  const { pathname, search } = useLocation();
  const position = railPosition(pathname, search);
  const { counts, feeds } = useRailCounts(canOpen);
  const pins = usePinnedPages(t("console.rail.pinFailed"));

  const labels = useMemo(() => buildRail({ canOpen, counts }), [canOpen, counts]);
  const pinned = useMemo(() => pinnedRows(pins.ids, canOpen), [pins.ids, canOpen]);
  const full = !canPinMore(pins.ids);

  // One section open at a time; the one holding the current page opens when the route changes.
  const holder = position ? key.section(position.sectionId) : null;
  const [expanded, setExpanded] = useState<Set<string>>(() => openForRoute(new Set(), holder));
  const routeKey = `${holder}|${position?.itemId}`;
  const [seen, setSeen] = useState(routeKey);
  if (seen !== routeKey) {
    setSeen(routeKey);
    setExpanded((s) => openForRoute(s, holder));
  }

  // Folded: one flyout for the whole rail, anchored to the pressed section's icon.
  const anchor = useRef<HTMLElement | null>(null);
  const anchors = useRef(new Map<string, HTMLElement>());
  const [pressed, setFlyout] = useState<string | null>(null);
  const flyout = folded ? pressed : null;
  const flyoutSection =
    flyout === null
      ? null
      : (labels.flatMap((l) => l.sections).find((s) => s.id === flyout) ?? null);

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
      <Sidebar.MenuIcon className={marked ? "text-foreground" : undefined}>
        <span
          ref={(el) => {
            if (el) anchors.current.set(s.id, el);
            else anchors.current.delete(s.id);
          }}
          className="flex"
        >
          <Pictogram name={s.pictogram} size={ICON} />
        </span>
        {foldedName(text)}
      </Sidebar.MenuIcon>
    );
    if (s.single) {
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
          id={key.section(s.id)}
          textValue={text}
          tooltip={text}
          onAction={() => {
            anchor.current = anchors.current.get(s.id) ?? null;
            setFlyout((f) => (f === s.id ? null : s.id));
          }}
        >
          {icon}
          <Sidebar.MenuLabel>{text}</Sidebar.MenuLabel>
        </Sidebar.MenuItem>
      );
    }
    return (
      <Sidebar.MenuItem
        key={key.section(s.id)}
        aria-label={countName(text, s.count)}
        id={key.section(s.id)}
        textValue={text}
        onAction={() => setExpanded((e) => toggleGroup(e, key.section(s.id)))}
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
        <Sidebar.MenuIcon>
          <Pictogram name={item.pictogram} size={ICON} />
          {foldedName(name)}
        </Sidebar.MenuIcon>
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
        className="gap-1 [--sidebar-menu-row-gap:0.25rem]"
        expandedKeys={expanded}
        onExpandedChange={(keys) => setExpanded((s) => accordionFromKeys(s, [...keys].map(String)))}
      >
        {pinnedItems.length ? (
          <Sidebar.MenuSection key="pinned" id="pinned">
            <Sidebar.MenuHeader>{t("console.rail.pinned")}</Sidebar.MenuHeader>
            {pinnedItems}
          </Sidebar.MenuSection>
        ) : null}
        {labels.map((l) => (
          <Sidebar.MenuSection key={l.id} id={`label:${l.id}`}>
            <Sidebar.MenuHeader>
              {t.dynamic(`console.rail.label.${l.id}`, l.label)}
            </Sidebar.MenuHeader>
            {l.sections.map(sectionRow)}
          </Sidebar.MenuSection>
        ))}
      </Sidebar.Menu>
      {folded ? (
        <SectionFlyout
          anchor={anchor}
          currentPage={position?.pageId}
          section={flyoutSection}
          title={flyoutSection ? sectionName(flyoutSection) : ""}
          onClose={() => setFlyout(null)}
        />
      ) : null}
    </>
  );
}
