import { ScopeSwitcher } from "@academorix/tenancy/web";
import { Wordmark } from "@academorix/web-ui";
import { Pictogram } from "@academorix/web-ui/states";
import { Link } from "@heroui/react";
import { Sidebar, useSidebar } from "@heroui-pro/react/sidebar";
import { clsx } from "clsx";
import type { ReactNode } from "react";

import { useT } from "@/components/i18n/venue-i18n";
import { CONSOLE_LINKS, type ConsoleLink } from "@/constants/console-links.constant";
import { CONSOLE_HOME_PATH, VENUE_PREFIX } from "@/constants/product.constant";

/*
 * Venue's rail (ui.md 5k): the console's rail, folded to icons here, with Venue's own item marked as the current
 * page, in the place it has in the console (under Schedule). Every console item is a full-document link back to the
 * console (the console is another build, so a link never navigates inside this app); the rail head is the lockup,
 * the way back to the console, and the scope switcher (5g.3) while the rail is open (folded, the switcher is in the
 * top bar). The rail's primitives come from `@academorix/web-ui/rail`; its pages are Venue's own list.
 */

const ICON = 20;

/** The rail head: the lockup that goes back to the console, and the scope switcher while the rail is open. */
function RailHead({ folded }: { folded: boolean }) {
  const t = useT();
  return (
    <div className={clsx("flex flex-col gap-2", folded ? "items-center" : "px-1.5")}>
      <Link
        aria-label={t("console.shell.backTo", { page: t.dynamic("nav.section.home", "Home") })}
        className="flex h-9 items-center rounded-control px-1.5 text-foreground no-underline hover:bg-surface-secondary focus-visible:outline-2 focus-visible:outline-focus"
        data-testid="rail-lockup"
        href={CONSOLE_HOME_PATH}
      >
        <Wordmark className="h-5" markOnly={folded} />
      </Link>
      {folded ? null : <ScopeSwitcher label={t("console.shell.scope")} />}
    </div>
  );
}

/** One place on the rail: the icon (named for assistive technology when the rail is folded) and its label. */
function Row({
  id,
  href,
  name,
  pictogram,
  folded,
  current = false,
}: {
  id: string;
  href: string;
  name: string;
  pictogram: ConsoleLink["pictogram"];
  folded: boolean;
  current?: boolean;
}): ReactNode {
  return (
    <Sidebar.MenuItem href={href} id={id} isCurrent={current} textValue={name} tooltip={name}>
      <Sidebar.MenuIcon className={current ? "text-foreground" : undefined}>
        <Pictogram name={pictogram} size={ICON} />
        {folded ? <span className="sr-only">{name}</span> : null}
      </Sidebar.MenuIcon>
      <Sidebar.MenuLabel className={current ? "font-semibold" : undefined}>
        <span title={name}>{name}</span>
      </Sidebar.MenuLabel>
    </Sidebar.MenuItem>
  );
}

/** The body of the rail, drawn inside the `Sidebar` the shell mounts. */
export function VenueRail() {
  const t = useT();
  const { isOpen, isMobile } = useSidebar();
  const folded = !isOpen && !isMobile;
  const venue = t("help.page.venue.title");
  return (
    <>
      <Sidebar.Header className="px-1.5 pt-2 pb-2">
        <RailHead folded={folded} />
      </Sidebar.Header>
      <Sidebar.Content className="px-1.5">
        <Sidebar.Group className="py-1">
          <Sidebar.Menu
            aria-label={t("console.shell.consoleSections")}
            className="gap-1 [--sidebar-menu-row-gap:0.25rem]"
          >
            {CONSOLE_LINKS.flatMap((l) => {
              const row = (
                <Row
                  key={l.id}
                  folded={folded}
                  href={l.href}
                  id={`console:${l.id}`}
                  name={t.dynamic(`nav.section.${l.id}`, l.id)}
                  pictogram={l.pictogram}
                />
              );
              // Venue sits under Schedule, where the console's rail has it (colour is never the only signal:
              // `aria-current` and the semibold name mark it too).
              return l.id === "schedule"
                ? [
                    row,
                    <Row
                      key="venue"
                      current
                      folded={folded}
                      href={VENUE_PREFIX}
                      id="venue"
                      name={venue}
                      pictogram="venue"
                    />,
                  ]
                : [row];
            })}
          </Sidebar.Menu>
        </Sidebar.Group>
      </Sidebar.Content>
    </>
  );
}
