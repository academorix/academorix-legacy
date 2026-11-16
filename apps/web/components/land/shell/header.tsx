"use client";

import { ChevronDown } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";

import { localePath, type Locale } from "@/lib/i18n/locale";
import type { NavMenu, NavigationDoc } from "@/lib/marketing/content";
import { pageAt } from "@/lib/marketing/product-bar";
import { CONSOLE_AVAILABLE } from "@/lib/marketing/site";

import { AiMark } from "../brand/ai-mark";
import { Wordmark } from "../brand/wordmark";
import { Cta } from "../kit/cta";
import { isActiveHref } from "../util/nav-utils";
import { useSignedInHint } from "../util/signed-in-hint";
import { useSiteCopy } from "../util/site-copy";
import { LanguageMenu } from "./language-menu";
import { MobileMenu } from "./mobile-menu";
import { useStageTone } from "./stage-tone";
import { useOtherVolt } from "./volt";

const OPEN_DELAY = 80;
const CLOSE_DELAY = 180;
const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';

function menuActive(pathname: string, menu: NavMenu) {
  if (menu.href) return isActiveHref(pathname, menu.href);
  return menu.groups?.some((g) => g.items.some((i) => isActiveHref(pathname, i.href))) ?? false;
}

/**
 * The header's one lime action (LandNavMega: it stays lime while a menu is open) steps down to an
 * outline button while the page body's own lime action is on screen.
 */
function useHeaderVolt(pathname: string) {
  return !useOtherVolt(pathname);
}

/**
 * False while the page is at its top (header and hero are one surface: the header has the hero's
 * ground, no line and no blur); true once it has scrolled (PAGE-TYPES section 11). Only colours
 * change, so nothing shifts. The server renders the top state.
 */
function useScrolled() {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    let frame = 0;
    const read = () => {
      frame = 0;
      setScrolled(window.scrollY > 2);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(read);
    };
    read();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
    };
  }, []);
  return scrolled;
}

/** What the header needs of a page's product-bar entry: the lit menu, night, its own action. */
export interface HeaderPage {
  href: string;
  menu: string;
  dark?: boolean;
  cta?: { label: string; href: string };
}

/**
 * The site header: wordmark, the menus (from the `navigation` document), the language menu and the
 * account actions. From 1100px the menus sit in the bar and open one panel under it; below that a
 * burger opens the full-screen menu.
 *
 * Menus follow the disclosure-navigation pattern. Pointer: a menu opens shortly after the pointer
 * rests on its trigger and closes shortly after it leaves both trigger and panel; a click pins it.
 * Keyboard: Enter / Space / ↓ opens, ← → move between triggers, Tab walks into the panel, Esc
 * closes and returns focus. A route change and an outside press close it.
 *
 * `panels` are the menus' panels, rendered on the server (`MegaPanel`) so photos and pictograms
 * stay out of this component's JavaScript.
 */
export function LandHeader({
  nav,
  locale,
  panels,
  pages = [],
  phonePanels = {},
}: {
  nav: NavigationDoc;
  locale: Locale;
  /** menu key → its panel content, rendered by the server shell. */
  panels: Readonly<Record<string, ReactNode>>;
  /** Pages with a product bar: the menu they light, night pages, a page's own header action. */
  pages?: readonly HeaderPage[];
  /** menu key → extra content for the phone menu's section (the Product menu's card and band). */
  phonePanels?: Readonly<Record<string, ReactNode>>;
}) {
  // Hrefs in the navigation carry the locale prefix, and so does this path.
  const pathname = usePathname() ?? "/";
  const [open, setOpen] = useState<string | null>(null);
  const pinned = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const navRef = useRef<HTMLElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const base = useId();
  const { chrome, land } = useSiteCopy().settings;
  const volt = useHeaderVolt(pathname);
  const href = (path: string) => localePath(path, locale);
  const page = pageAt(pages, pathname);
  const headRef = useRef<HTMLElement>(null);
  const scrolled = useScrolled();
  const tone = useStageTone(headRef, scrolled);
  // The console's signed-in hint (`amx_signed_in`): "Open dashboard" takes the place of Sign in and
  // the page's action. Server and first client render show the default pair, so hydration matches.
  const signedIn = useSignedInHint() && CONSOLE_AVAILABLE;
  const demo = signedIn ? nav.ctas.dashboard : (page?.cta ?? nav.ctas.demo);

  const clear = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  const schedule = (fn: () => void, ms: number) => {
    clear();
    timer.current = setTimeout(fn, ms);
  };
  const close = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    pinned.current = false;
    setOpen(null);
  }, []);

  useEffect(() => close(), [pathname, close]);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!navRef.current?.contains(e.target as Node)) close();
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open, close]);

  // The open panel lights the link of the page being read (LandNavMega: "the current page's link
  // is lit"); the panels are rendered on the server, so the mark is set here.
  useEffect(() => {
    const panel = panelRef.current;
    if (!open || !panel) return;
    const here = pathname.replace(/(.)\/+$/, "$1");
    for (const a of panel.querySelectorAll<HTMLAnchorElement>("a.ld-mlink[href]")) {
      if (a.getAttribute("href") === here) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    }
  }, [open, pathname]);

  const tops = () => Array.from(navRef.current?.querySelectorAll<HTMLElement>("[data-top]") ?? []);
  const firstInPanel = () => panelRef.current?.querySelector<HTMLElement>(FOCUSABLE) ?? null;

  const onTriggerKey = (e: KeyboardEvent<HTMLElement>, menu: NavMenu) => {
    const list = tops();
    const i = list.indexOf(e.currentTarget);
    const rtl = getComputedStyle(e.currentTarget).direction === "rtl";
    const forward = rtl ? "ArrowLeft" : "ArrowRight";
    const back = rtl ? "ArrowRight" : "ArrowLeft";
    if (e.key === forward || e.key === back) {
      e.preventDefault();
      const next = list[(i + (e.key === forward ? 1 : -1) + list.length) % list.length];
      next?.focus();
      if (open) setOpen(next?.dataset.menu ?? null);
      return;
    }
    if (!menu.groups) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      pinned.current = true;
      setOpen(menu.key);
      requestAnimationFrame(() => requestAnimationFrame(() => firstInPanel()?.focus()));
    } else if (e.key === "Tab" && !e.shiftKey && open === menu.key) {
      const first = firstInPanel();
      if (first) {
        e.preventDefault();
        first.focus();
      }
    } else if (e.key === "Escape" && open) {
      e.preventDefault();
      close();
    }
  };

  const onPanelKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Escape" || !open) return;
    e.preventDefault();
    const trigger = navRef.current?.querySelector<HTMLElement>(`[data-menu="${open}"]`);
    close();
    trigger?.focus();
  };

  const openMenu = nav.menus.find((m) => m.key === open && m.groups);

  return (
    // No translate or transition on .ld-header: a page hides the header through this class.
    <header
      ref={headRef}
      className={cn(
        "ld-header lk-head",
        !scrolled && "ld-header-flush",
        // stuck: the stage under the bar decides (Paper or Night); at the top the page's own tone
        (tone ? tone === "dark" : page?.dark) && "dark",
        scrolled && tone === "light" && "light",
      )}
    >
      {openMenu ? <div aria-hidden="true" className="ld-mega-dim max-[1099px]:hidden" /> : null}
      <div className="ld-header-in">
        <Link
          aria-label={chrome.homeLabel}
          className="shrink-0 hover:opacity-80 active:opacity-70 rounded-(--radius) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          href={href("/")}
        >
          <Wordmark className="h-6 w-auto" locale={locale} />
        </Link>

        <nav
          ref={navRef}
          aria-label={chrome.mainNavLabel}
          className="hidden min-[1100px]:block"
          onPointerLeave={() => {
            if (open && !pinned.current) schedule(close, CLOSE_DELAY);
          }}
        >
          <div className="ld-menu">
            {nav.menus.map((menu) => {
              const active = page ? page.menu === menu.key : menuActive(pathname, menu);
              if (!menu.groups) {
                return (
                  // states: styled by `.ld-menu > *` in land.css
                  <Link
                    key={menu.key}
                    aria-current={active ? "page" : undefined}
                    // AI is a branded item: the Academorix AI mark before the word, brand tint on hover.
                    className={menu.key === "ai" ? "ai" : undefined}
                    data-top=""
                    href={menu.href ?? href("/")}
                    onKeyDown={(e) => onTriggerKey(e, menu)}
                    onPointerEnter={() => {
                      if (open && !pinned.current) schedule(close, OPEN_DELAY);
                    }}
                  >
                    {menu.key === "ai" ? <AiMark className="size-4! text-(--ai-ink)!" /> : null}
                    {menu.title}
                  </Link>
                );
              }
              const expanded = open === menu.key;
              return (
                // states: styled by `.ld-menu > *` in land.css
                <button
                  key={menu.key}
                  aria-controls={`${base}-panel`}
                  aria-expanded={expanded}
                  className={cn(active && "on")}
                  data-menu={menu.key}
                  data-top=""
                  type="button"
                  onClick={() => {
                    clear();
                    if (expanded && pinned.current) close();
                    else {
                      pinned.current = true;
                      setOpen(menu.key);
                    }
                  }}
                  onKeyDown={(e) => onTriggerKey(e, menu)}
                  onPointerEnter={(e) => {
                    if (e.pointerType !== "mouse") return;
                    if (expanded) clear();
                    else if (!pinned.current || open) schedule(() => setOpen(menu.key), OPEN_DELAY);
                  }}
                >
                  {menu.title}
                  <ChevronDown aria-hidden="true" />
                </button>
              );
            })}
          </div>
          <div
            ref={panelRef}
            aria-label={openMenu ? land.menu.panel.replace("{menu}", openMenu.title) : undefined}
            className={cn("ld-mega", !openMenu && "hidden")}
            id={`${base}-panel`}
            role="group"
            onKeyDown={onPanelKey}
            onPointerEnter={clear}
          >
            <div className="ld-mega-in">{openMenu ? panels[openMenu.key] : null}</div>
          </div>
        </nav>

        <div className="ms-auto flex items-center gap-1 md:gap-2">
          <LanguageMenu className="hidden min-[1100px]:block" />
          {CONSOLE_AVAILABLE && !signedIn ? (
            <Link
              className="inline-flex h-10 items-center rounded-(--radius) px-2.5 text-[15px] font-medium whitespace-nowrap hover:bg-default focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              data-cta="cta.header.signIn"
              href={nav.ctas.signIn.href}
            >
              {nav.ctas.signIn.label}
            </Link>
          ) : null}
          {/* Same size in both steps: only the colour changes (no layout shift). */}
          <Cta
            className="lk-head-cta max-md:hidden"
            href={demo.href}
            size="sm"
            track={signedIn ? "cta.header.dashboard" : "cta.header.demo"}
            variant={volt ? "primary" : "outline"}
            volt={false}
          >
            {demo.label}
          </Cta>
          <MobileMenu
            demo={demo}
            locale={locale}
            signedIn={signedIn}
            nav={nav}
            panels={phonePanels}
            pathname={pathname}
          />
        </div>
      </div>
    </header>
  );
}
