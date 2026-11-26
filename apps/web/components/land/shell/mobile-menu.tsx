"use client";

import { ArrowRight, Bars, ChevronDown, Xmark } from "@gravity-ui/icons";
import { Button, Modal } from "@heroui/react";
import { cn } from "@heroui/styles";
import Link from "@/components/land/kit/page-link";
import { useEffect, useId, useState, type ReactNode } from "react";

import { localePath, type Locale } from "@/lib/i18n/locale";
import type { LinkRef, NavMenu, NavigationDoc } from "@/lib/marketing/content";
import { CONSOLE_AVAILABLE } from "@/lib/marketing/site";

import { AiMark } from "../brand/ai-mark";
import { Wordmark } from "../brand/wordmark";
import { More } from "../kit/base";
import { Cta } from "../kit/cta";
import { chosenLink } from "../util/menu-link";
import { isActiveHref } from "../util/nav-utils";
import { CurrencyPicker, LanguageSwitch } from "../util/preferences";
import { useSiteCopy } from "../util/site-copy";
import { MenuLink } from "./mega-panel";
import { ThemeSwitch } from "./theme-switch";

const rowCls =
  "lk-prow flex min-h-14 w-full items-center justify-between gap-3 rounded-(--radius) text-start text-[17px] font-semibold hover:bg-default active:bg-surface-tertiary focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus";

/** One menu as an accordion row: its groups (a labelled list each), then the menu's extras. */
function MenuSection({
  menu,
  pathname,
  extra,
}: {
  menu: NavMenu;
  pathname: string;
  extra?: ReactNode;
}) {
  const { land } = useSiteCopy().settings;
  const active = menu.groups?.some((g) => g.items.some((i) => isActiveHref(pathname, i.href)));
  const [open, setOpen] = useState(Boolean(active));
  const id = useId();
  return (
    <li className="border-b border-separator">
      <h2>
        <button
          aria-controls={id}
          aria-expanded={open}
          className={rowCls}
          type="button"
          onClick={() => setOpen((o) => !o)}
        >
          {menu.title}
          <ChevronDown
            aria-hidden="true"
            className={cn("size-4 text-muted", open && "rotate-180 text-mark")}
          />
        </button>
      </h2>
      <div className={cn("flex-col gap-5 pb-5", open ? "flex" : "hidden")} id={id}>
        {menu.groups?.map((group) => (
          <div key={group.key} className="flex flex-col gap-1">
            {group.title ? <p className="ld-label lk-mlabel px-1.5 pb-1">{group.title}</p> : null}
            {/* The phone menu has the desktop anatomy, one column (PAGE-TYPES section 12). */}
            <ul className="lk-mlist">
              {group.items.map((item) => (
                <li key={item.href + item.title}>
                  <MenuLink item={item} status={land.status} />
                </li>
              ))}
            </ul>
            {group.link ? (
              <More className="mt-1 min-h-11 px-1.5 text-[15px]" href={group.link.href}>
                {group.link.label}
              </More>
            ) : null}
          </div>
        ))}
        {extra}
      </div>
    </li>
  );
}

/**
 * The full-screen menu below 1100px (board LandNavMegaPhone), in the page's theme: every header
 * menu as an accordion, the direct links (AI with its mark), the Oversight row after Pricing, then
 * the two actions and language, currency and theme. A full-size library `Modal` (React Aria): it
 * traps focus, closes on Escape and makes the page behind inert; focus returns to the menu button.
 */
export function MobileMenu({
  nav,
  pathname,
  locale,
  demo,
  signedIn = false,
  panels = {},
}: {
  nav: NavigationDoc;
  pathname: string;
  locale: Locale;
  /** The page's lime action (Book a demo, or the page's own). */
  demo?: LinkRef;
  /** The console's signed-in hint: `demo` is then "Open dashboard"; Sign in and the trial step aside. */
  signedIn?: boolean;
  /**
   * Server-rendered extras by menu key: `<key>` closes that menu's section (the Product menu's
   * feature card and footer row); `after:<key>` follows that menu's row (the Oversight row).
   */
  panels?: Readonly<Record<string, ReactNode>>;
}) {
  const [open, setOpen] = useState(false);
  /** The open menu's nav element (set by its ref), for marking the page being read. */
  const [dialog, setDialog] = useState<HTMLElement | null>(null);
  const { chrome } = useSiteCopy().settings;
  const action = demo ?? nav.ctas.demo;

  // A route change closes it (reset while rendering, so the menu never shows a frame on the new page).
  const [openedAt, setOpenedAt] = useState(pathname);
  if (openedAt !== pathname) {
    setOpenedAt(pathname);
    setOpen(false);
  }
  // The panels are rendered on the server: the link of the page being read is marked here, as the
  // desktop panel does (the tile and the row take the current style in land.css).
  useEffect(() => {
    const d = dialog;
    if (!open || !d) return;
    const here = pathname.replace(/(.)\/+$/, "$1");
    for (const a of d.querySelectorAll<HTMLAnchorElement>("a.ld-mlink[href]")) {
      if (a.getAttribute("href") === here) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    }
  }, [open, dialog, pathname]);
  // Choosing any link in the menu closes it, also one to the page being read (a hash or the same
  // path: no route change follows; ACA-2443). The Modal hands focus back to the menu button. The
  // press is read in the capture phase (React Aria links, the actions, stop its propagation) and
  // acted on once it is over: closing at once would take the link out of the page before it
  // handles the press, and the browser would load the page in full.
  useEffect(() => {
    if (!open || !dialog) return;
    let later: ReturnType<typeof setTimeout> | undefined;
    const within = dialog.closest('[role="dialog"]') ?? dialog;
    const onClick = (e: MouseEvent) => {
      if (chosenLink(e, within)) later = setTimeout(() => setOpen(false));
    };
    document.addEventListener("click", onClick, true);
    return () => {
      clearTimeout(later);
      document.removeEventListener("click", onClick, true);
    };
  }, [open, dialog]);

  return (
    <>
      <Button
        isIconOnly
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={chrome.openMenu}
        className="size-11 min-h-11 min-w-11 min-[1100px]:hidden"
        data-shell-menu=""
        variant="ghost"
        onPress={() => setOpen(true)}
      >
        <Bars aria-hidden="true" className="size-5" />
      </Button>
      <Modal.Backdrop isOpen={open} onOpenChange={setOpen}>
        <Modal.Container size="full">
          <Modal.Dialog
            aria-label={chrome.menuLabel}
            className="lk-pmenu flex flex-col bg-background p-0 text-foreground"
          >
            <div className="flex h-(--ld-header-h) shrink-0 items-center gap-2 border-b border-separator px-(--ld-gutter)">
              <Link
                aria-label={chrome.homeLabel}
                className="rounded-(--radius) hover:opacity-80 active:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                href={localePath("/", locale)}
              >
                <Wordmark className="h-6 w-auto" locale={locale} />
              </Link>
              {CONSOLE_AVAILABLE && !signedIn ? (
                <Link
                  className="ms-auto inline-flex h-11 items-center rounded-(--radius) px-2.5 text-[15px] font-medium hover:bg-default active:bg-surface-tertiary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                  data-cta="cta.menu.signIn"
                  href={nav.ctas.signIn.href}
                >
                  {nav.ctas.signIn.label}
                </Link>
              ) : (
                <span className="ms-auto" />
              )}
              <Button
                isIconOnly
                aria-label={chrome.closeMenu}
                className="size-11 min-h-11 min-w-11"
                variant="ghost"
                onPress={() => setOpen(false)}
              >
                <Xmark aria-hidden="true" className="size-5" />
              </Button>
            </div>
            <nav
              ref={setDialog}
              aria-label={chrome.mobileNavLabel}
              className="flex-1 overflow-y-auto px-(--ld-gutter)"
            >
              <ul>
                {nav.menus.map((menu) => (
                  <MenuRow
                    key={menu.key}
                    after={panels[`after:${menu.key}`]}
                    extra={panels[menu.key]}
                    menu={menu}
                    pathname={pathname}
                  />
                ))}
              </ul>
            </nav>
            <div className="flex shrink-0 flex-col gap-3 border-t border-separator px-(--ld-gutter) pt-4 pb-[max(16px,env(safe-area-inset-bottom))]">
              <Cta
                block
                href={action.href}
                size="lg"
                track={signedIn ? "cta.menu.dashboard" : "cta.menu.demo"}
              >
                {action.label}
              </Cta>
              {/* ACA-2135: with sign-up by invitation only, the trial reads "Book a demo" too
                  (lib/website/signup-gate.ts): one button is enough then. */}
              {signedIn || nav.ctas.startTrial.href === action.href ? null : (
                <Cta
                  block
                  href={nav.ctas.startTrial.href}
                  size="lg"
                  track="cta.menu.trial"
                  variant="secondary"
                >
                  {nav.ctas.startTrial.label}
                </Cta>
              )}
              <div className="flex flex-wrap items-center gap-2">
                {/* The shared language switcher, the bordered control beside the currency. */}
                <LanguageSwitch variant="header" />
                <CurrencyPicker />
                <ThemeSwitch compact className="ms-auto" />
              </div>
            </div>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </>
  );
}

/** A menu's row: an accordion for a menu with groups, a link row otherwise (AI with its mark). */
function MenuRow({
  menu,
  pathname,
  extra,
  after,
}: {
  menu: NavMenu;
  pathname: string;
  extra?: ReactNode;
  after?: ReactNode;
}) {
  return (
    <>
      {menu.groups ? (
        <MenuSection extra={extra} menu={menu} pathname={pathname} />
      ) : (
        <li className="border-b border-separator">
          <Link
            aria-current={isActiveHref(pathname, menu.href ?? "") ? "page" : undefined}
            className={cn(rowCls, "aria-[current=page]:text-mark")}
            href={menu.href ?? "/"}
          >
            <span className="flex items-center gap-2">
              {menu.key === "ai" ? <AiMark className="size-5 text-(--ai-ink)" /> : null}
              {menu.title}
            </span>
            {/* rtl-physical: mirrored with rtl:-scale-x-100 */}
            <ArrowRight aria-hidden="true" className="size-4 text-muted rtl:-scale-x-100" />
          </Link>
        </li>
      )}
      {after ? <li className="border-b border-separator py-3">{after}</li> : null}
    </>
  );
}
