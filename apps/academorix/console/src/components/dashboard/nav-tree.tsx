import { Popover } from "@heroui/react";
import { Sidebar } from "@heroui-pro/react/sidebar";
import { useMemo, useRef, useState, type RefObject } from "react";
import { Link, useLocation } from "react-router";

import { useTrack } from "@academorix/analytics/react";
import { useCanOpen } from "@/functions/access.function";
import { useLabel, useT } from "@/components/i18n/i18n";

import { navAnchor } from "@academorix/domain";

import { guideAttrs } from "@/components/platform/guide-anchor";
import { routeIdOfPath } from "@/components/platform/ui-tools/registry";

import { NAV, currentNavItem, groupOf, type NavEntry, type NavGroup, type NavItem } from "./nav";
import { accordionFromKeys, isGroupMarked, openForRoute } from "./nav-model";
import { Pictogram } from "./pictogram";

/*
 * The console's primary navigation. Two rules the owner asked for (2026-11 shell review):
 *  - Pressing a group header only opens or closes it (an accordion: one group open at a time,
 *    the group of the current page re-opens when the route changes). Only a page navigates.
 *  - On the icon rail a group header opens a flyout of real links (title + one-line
 *    description), reachable by keyboard, instead of a tooltip nobody can click.
 */

const ICON = 20;

/** The collapsed rail's flyout: every page of the group as a link with its description. */
function RailFlyout({
  group,
  anchor,
  current,
  onClose,
}: {
  group: NavGroup | null;
  anchor: RefObject<HTMLElement | null>;
  current: string | undefined;
  onClose: () => void;
}) {
  const t = useT();
  const label = useLabel();
  const track = useTrack();
  return (
    <Popover isOpen={group !== null} onOpenChange={(o) => (o ? undefined : onClose())}>
      <Popover.Content className="w-80 max-w-[90vw]" placement="end top" triggerRef={anchor}>
        <Popover.Dialog
          aria-label={group ? label("nav.group", group.id, group.label) : ""}
          className="p-2"
        >
          {group ? (
            <>
              <p className="type-label px-3 pt-1 pb-2 text-muted">
                {label("nav.group", group.id, group.label)}
              </p>
              <ul className="flex flex-col gap-1">
                {group.items.map((i) => (
                  <li key={i.id}>
                    <Link
                      aria-current={current === i.id ? "page" : undefined}
                      className="flex items-start gap-3 rounded-control px-3 py-2 text-start hover:bg-surface-row-hover focus-visible:outline-2 focus-visible:outline-focus aria-[current=page]:bg-accent-soft aria-[current=page]:font-semibold"
                      to={i.href}
                      onClick={() => {
                        track("click", { target: `nav.${i.id}`, area: "sidebar", href: i.href });
                        onClose();
                      }}
                    >
                      <span className="mt-0.5 text-muted">
                        <Pictogram name={i.pictogram} size={ICON} />
                      </span>
                      <span className="min-w-0">
                        <span className="type-body block font-medium">
                          {label("nav.item", i.id, i.label)}
                        </span>
                        <span className="type-small block text-muted">
                          {t.dynamic(`nav.desc.${i.id}`, "")}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}

export function NavTree({ rail = false }: { rail?: boolean }) {
  const track = useTrack();
  const { pathname, search } = useLocation();
  const current = currentNavItem(pathname, search);
  const currentGroup = current ? groupOf(current.id) : null;
  const t = useT();
  const label = useLabel();
  const canOpen = useCanOpen();

  const [expanded, setExpanded] = useState<Set<string>>(() =>
    openForRoute(new Set(), currentGroup),
  );

  // Follow navigation: the group that holds the current page opens, the others close. Adjusted
  // during render when the route changes (React's pattern for state that follows a prop), not in an
  // effect, so there is no extra render with the old groups open.
  const routeKey = `${currentGroup ?? ""}|${current?.id ?? ""}`;
  const [seenRoute, setSeenRoute] = useState(routeKey);
  if (seenRoute !== routeKey) {
    setSeenRoute(routeKey);
    setExpanded((s) => openForRoute(s, currentGroup));
  }

  const entries = useMemo<NavEntry[]>(
    () =>
      NAV.flatMap<NavEntry>((e) => {
        // A role sees only the areas it may open (a coach: their teams' areas).
        if (e.kind === "link") return canOpen(e.href) ? [e] : [];
        const items = e.items.filter((i) => canOpen(i.href));
        return items.length ? [{ ...e, items }] : [];
      }),
    [canOpen],
  );

  // Rail flyout: one popover for the whole rail, anchored to the pressed group's icon.
  const anchor = useRef<HTMLElement | null>(null);
  const anchors = useRef(new Map<string, HTMLElement>());
  const [flyout, setFlyout] = useState<string | null>(null);
  // Leaving the rail closes the flyout (adjusted during render when `rail` changes).
  const [seenRail, setSeenRail] = useState(rail);
  if (seenRail !== rail) {
    setSeenRail(rail);
    if (!rail) setFlyout(null);
  }
  const flyoutEntry = flyout === null ? null : entries.find((e) => e.id === flyout);
  const flyoutGroup = flyoutEntry?.kind === "group" ? flyoutEntry : null;

  if (entries.length === 0) return null;

  // The collapsed rail hides Sidebar.MenuLabel (display: none), which leaves the item's trigger
  // (role="button") without a name (axe aria-command-name): name it for assistive tech.
  const railName = (text: string) => (rail ? <span className="sr-only">{text}</span> : null);

  const leaf = (item: NavItem) => {
    const text = label("nav.item", item.id, item.label);
    // A registered route's sidebar entry is a guide anchor: `nav.<route id>` (plan §15).
    const route = routeIdOfPath(item.href);
    return (
      <Sidebar.MenuItem
        key={item.id}
        href={item.href}
        id={item.id}
        isCurrent={current?.id === item.id}
        onAction={() =>
          track("click", { target: `nav.${item.id}`, area: "sidebar", href: item.href })
        }
        textValue={text}
      >
        <Sidebar.MenuIcon>
          <Pictogram name={item.pictogram} size={ICON} />
          {railName(text)}
        </Sidebar.MenuIcon>
        <Sidebar.MenuLabel>
          <span title={text} {...guideAttrs(route ? navAnchor(route) : null)}>
            {text}
          </span>
        </Sidebar.MenuLabel>
      </Sidebar.MenuItem>
    );
  };

  return (
    <>
      <Sidebar.Menu
        aria-label={t("console.shell.consoleSections")}
        expandedKeys={expanded}
        showGuideLines="hover"
        onExpandedChange={(keys) => setExpanded((s) => accordionFromKeys(s, [...keys].map(String)))}
      >
        {entries.map((e) => {
          if (e.kind === "link") return leaf(e);
          const text = label("nav.group", e.id, e.label);
          const marked = isGroupMarked(e.id, currentGroup);
          return rail ? (
            // Icon rail: pressing the group opens its flyout of links; it never navigates.
            <Sidebar.MenuItem
              key={e.id}
              id={e.id}
              textValue={text}
              onAction={() => {
                anchor.current = anchors.current.get(e.id) ?? null;
                setFlyout((f) => (f === e.id ? null : e.id));
              }}
            >
              <Sidebar.MenuIcon className={marked ? "text-foreground" : undefined}>
                <span
                  ref={(el) => {
                    if (el) anchors.current.set(e.id, el);
                    else anchors.current.delete(e.id);
                  }}
                  className="flex"
                >
                  <Pictogram name={e.pictogram} size={ICON} />
                </span>
                {railName(text)}
              </Sidebar.MenuIcon>
              <Sidebar.MenuLabel>{text}</Sidebar.MenuLabel>
            </Sidebar.MenuItem>
          ) : (
            // No onAction here (ACA-2128): a row with children and no action is toggled by the tree
            // itself, through onExpandedChange. An onAction of our own ran first and the tree's
            // toggle after it, so the second answer re-opened the group that was open before.
            <Sidebar.MenuItem key={e.id} id={e.id} textValue={text}>
              <Sidebar.MenuIcon className={marked ? "text-foreground" : undefined}>
                <Pictogram name={e.pictogram} size={ICON} />
              </Sidebar.MenuIcon>
              <Sidebar.MenuLabel className={marked ? "font-semibold" : undefined}>
                <span title={text}>{text}</span>
              </Sidebar.MenuLabel>
              <Sidebar.MenuTrigger>
                <Sidebar.MenuIndicator />
              </Sidebar.MenuTrigger>
              <Sidebar.Submenu>{e.items.map(leaf)}</Sidebar.Submenu>
            </Sidebar.MenuItem>
          );
        })}
      </Sidebar.Menu>
      {rail ? (
        <RailFlyout
          anchor={anchor}
          current={current?.id}
          group={flyoutGroup}
          onClose={() => setFlyout(null)}
        />
      ) : null}
    </>
  );
}
