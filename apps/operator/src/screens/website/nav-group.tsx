import { Lock } from "@gravity-ui/icons";
import { Chip, Popover } from "@heroui/react";
import { Sidebar } from "@heroui-pro/react/sidebar";
import { useRef, useState, type ComponentType, type RefObject, type SVGProps } from "react";
import { Link } from "react-router";

import { useI18n } from "@/lib/i18n";
import { isReadOnlyItem, type NavItem, type NavSection } from "@/lib/nav";
import { navStrings } from "@/lib/website/nav-strings";
import { useWebsiteT } from "@/lib/website/i18n";
import { useWaitingChanges } from "@/lib/website/waiting";

/*
 * The sidebar's Website group (board OpsNavWebsite): one row that opens its twelve pages. It
 * opens by itself while one of its pages is the current one, shows the number of changes
 * waiting for this operator while it is closed, and on the icon rail opens a flyout of links.
 * Approvals shows the waiting count, or a lock and "Read only" for an operator without the
 * `website` capability (the server decides everything; this is presentation, AGENTS.md rule 5).
 */

type Icon = ComponentType<SVGProps<SVGSVGElement>>;

function ItemChips({
  item,
  caps,
  waiting,
}: {
  item: NavItem;
  caps: readonly string[];
  waiting: number | null;
}) {
  const w = useWebsiteT(navStrings);
  if (isReadOnlyItem(item, caps))
    return (
      <Sidebar.MenuChip className="flex items-center gap-1 text-xs text-muted">
        <Lock aria-hidden className="size-3" />
        {w("readOnly")}
      </Sidebar.MenuChip>
    );
  if (item.badge === "approvals" && waiting)
    return (
      // The theme's "for you" count (roles.css [data-count]) on the library's menu chip.
      <Sidebar.MenuChip aria-label={w("waiting", { count: waiting })} data-count="for-you">
        {waiting}
      </Sidebar.MenuChip>
    );
  return null;
}

/** The collapsed rail's flyout: every page of the group as a link. */
function RailFlyout({
  section,
  caps,
  current,
  waiting,
  anchor,
  isOpen,
  onClose,
}: {
  section: NavSection;
  caps: readonly string[];
  current: string | undefined;
  waiting: number | null;
  anchor: RefObject<HTMLElement | null>;
  isOpen: boolean;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const w = useWebsiteT(navStrings);
  return (
    <Popover isOpen={isOpen} onOpenChange={(o) => (o ? undefined : onClose())}>
      <Popover.Content className="w-56 max-w-[90vw]" placement="end top" triggerRef={anchor}>
        <Popover.Dialog aria-label={t(section.labelKey)} className="p-2">
          <p className="px-3 pt-1 pb-2 text-xs font-semibold uppercase text-muted">
            {t(section.labelKey)}
          </p>
          <ul className="flex flex-col gap-0.5">
            {section.items.map((item) => {
              const label = t(item.labelKey);
              const readOnly = isReadOnlyItem(item, caps);
              return (
                <li key={item.id}>
                  <Link
                    aria-current={current === item.id ? "page" : undefined}
                    aria-label={
                      readOnly
                        ? w("readOnlyItem", { page: label })
                        : item.badge === "approvals" && waiting
                          ? `${label}, ${w("waiting", { count: waiting })}`
                          : undefined
                    }
                    className="flex items-center gap-2 rounded-surface px-3 py-1.5 text-sm text-start hover:bg-default focus-visible:outline-2 focus-visible:outline-focus aria-[current=page]:bg-default aria-[current=page]:font-semibold"
                    to={item.to}
                    onClick={onClose}
                  >
                    <span className="grow">{label}</span>
                    {readOnly ? (
                      <span className="flex items-center gap-1 text-xs text-muted">
                        <Lock aria-hidden className="size-3" />
                        {w("readOnly")}
                      </span>
                    ) : item.badge === "approvals" && waiting ? (
                      <Chip aria-hidden data-count="for-you" size="sm">
                        {waiting}
                      </Chip>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  );
}

export function NavGroup({
  section,
  Glyph,
  caps,
  current,
  rail,
}: {
  section: NavSection;
  Glyph: Icon;
  caps: readonly string[];
  /** The id of the current navigation item, if any. */
  current: string | undefined;
  rail: boolean;
}) {
  const { t } = useI18n();
  const w = useWebsiteT(navStrings);
  const waiting = useWaitingChanges();
  const label = t(section.labelKey);
  const active = section.items.some((i) => i.id === current);
  const [open, setOpen] = useState(active);
  // Following navigation: arriving on a Website page opens the group (adjusted while rendering;
  // the seen value starts as `open` does, so nothing runs on mount).
  const [wasActive, setWasActive] = useState(active);
  if (wasActive !== active) {
    setWasActive(active);
    if (active) setOpen(true);
  }

  const anchor = useRef<HTMLElement | null>(null);
  const [flyout, setFlyout] = useState(false);
  // Leaving the rail closes the flyout (the flyout starts closed, so nothing runs on mount).
  const [wasRail, setWasRail] = useState(rail);
  if (wasRail !== rail) {
    setWasRail(rail);
    if (!rail) setFlyout(false);
  }

  const count = waiting ? waiting : null;

  if (rail)
    return (
      <>
        <Sidebar.Menu aria-label={label}>
          {/* Icon rail: pressing the group opens its flyout of links; it never navigates. */}
          <Sidebar.MenuItem id={section.id} textValue={label} onAction={() => setFlyout((f) => !f)}>
            <Sidebar.MenuIcon className={active ? "text-foreground" : undefined}>
              <span ref={anchor} className="relative flex">
                <Glyph aria-hidden className="size-4" />
                {count ? (
                  // The count itself on the icon, as the console's rail shows it (no hand-drawn dot).
                  <Chip
                    aria-hidden
                    className="pointer-events-none absolute -end-2 -top-2"
                    data-count="for-you"
                    size="sm"
                  >
                    {count}
                  </Chip>
                ) : null}
              </span>
              <span className="sr-only">
                {count ? `${label}, ${w("waiting", { count })}` : label}
              </span>
            </Sidebar.MenuIcon>
            <Sidebar.MenuLabel>{label}</Sidebar.MenuLabel>
          </Sidebar.MenuItem>
        </Sidebar.Menu>
        <RailFlyout
          anchor={anchor}
          caps={caps}
          current={current}
          isOpen={flyout}
          section={section}
          waiting={waiting}
          onClose={() => setFlyout(false)}
        />
      </>
    );

  return (
    <Sidebar.Menu
      aria-label={label}
      expandedKeys={open ? [section.id] : []}
      showGuideLines="hover"
      onExpandedChange={(keys) => setOpen([...keys].map(String).includes(section.id))}
    >
      <Sidebar.MenuItem id={section.id} textValue={label} onAction={() => setOpen((o) => !o)}>
        <Sidebar.MenuIcon className={active ? "text-foreground" : undefined}>
          <Glyph aria-hidden className="size-4" />
        </Sidebar.MenuIcon>
        <Sidebar.MenuLabel className={active ? "font-semibold" : undefined}>
          {label}
        </Sidebar.MenuLabel>
        {/* Closed: the count of what waits for this operator. Open: it moves onto Approvals. */}
        {!open && count ? (
          <Sidebar.MenuChip aria-label={w("waiting", { count })} data-count="for-you">
            {count}
          </Sidebar.MenuChip>
        ) : null}
        <Sidebar.MenuTrigger aria-label={w("openGroup", { group: label })}>
          <Sidebar.MenuIndicator />
        </Sidebar.MenuTrigger>
        <Sidebar.Submenu>
          {section.items.map((item) => {
            const text = t(item.labelKey);
            const readOnly = isReadOnlyItem(item, caps);
            return (
              <Sidebar.MenuItem
                key={item.id}
                href={item.to}
                id={item.id}
                isCurrent={current === item.id}
                textValue={readOnly ? w("readOnlyItem", { page: text }) : text}
              >
                <Sidebar.MenuLabel>{text}</Sidebar.MenuLabel>
                <ItemChips caps={caps} item={item} waiting={waiting} />
              </Sidebar.MenuItem>
            );
          })}
        </Sidebar.Submenu>
      </Sidebar.MenuItem>
    </Sidebar.Menu>
  );
}
