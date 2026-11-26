"use client";

import { ChevronDown } from "@gravity-ui/icons";
import { Navbar } from "@heroui-pro/react/navbar";
import { cn } from "@heroui/styles";
import Link from "next/link";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  type ReactNode,
} from "react";

import { localePath, type Locale } from "@/lib/i18n/locale";
import type { NavMenu, NavigationDoc } from "@/lib/marketing/content";
import { pageAt } from "@/lib/marketing/product-bar";
import { CONSOLE_AVAILABLE } from "@/lib/marketing/site";

import { AiMark } from "../brand/ai-mark";
import { Wordmark } from "../brand/wordmark";
import { Cta } from "../kit/cta";
import { chosenLink } from "../util/menu-link";
import { isActiveHref } from "../util/nav-utils";
import { usePagePath } from "../util/page-path";
import { useSignedInHint } from "../util/signed-in-hint";
import { useSiteCopy } from "../util/site-copy";
import { LanguageSwitch } from "../util/preferences";
import { useAfterChange } from "../util/use-after-change";
import { MobileMenu } from "./mobile-menu";
import { HEAD_TOP_ZONE, NAV_SCROLL_END, navScrolling } from "./section-scroll";
import { useStageTone } from "./stage-tone";

const OPEN_DELAY = 80;
const CLOSE_DELAY = 180;
/** The AI menu item keeps its brand tint (never the grey box) while pointed at or current. */
const ITEM_AI =
  "hover:bg-accent-soft hover:text-accent-soft-foreground data-[current=true]:bg-accent-soft data-[current=true]:text-accent-soft-foreground";
const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';

function menuActive(pathname: string, menu: NavMenu) {
  if (menu.href) return isActiveHref(pathname, menu.href);
  return menu.groups?.some((g) => g.items.some((i) => isActiveHref(pathname, i.href))) ?? false;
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

/** Scroll further than this before the header may hide (px): it never hides at the top of a page. */
const HIDE_AFTER = HEAD_TOP_ZONE;

/**
 * The headroom header (owner review 16 Nov, W3): the bar hides when the page scrolls down and
 * comes back on an upward scroll; at the top of the page it stays. While a page's own bar is
 * pinned (the product bar or an add-on page's navigation: `html[data-pbar-stuck]`) it comes back
 * only once the visitor has scrolled up past that bar's start, never in the middle of the page,
 * so the two bars never cover the content together (owner, 25 Nov, ACA-2380 and ACA-2352). A
 * sub-nav press scrolls the page itself (`data-nav-scroll`, section-scroll.ts): the header holds
 * still through it, even when it goes up to an earlier section. It only sets `data-head` on
 * `<html>` ("hide" / "show"); the CSS (land.css, section 4) slides the header with `translate` and
 * moves the pinned product bar with it (`.lk-pbar.is-stuck` sits under the header while it shows and
 * at the top while it is hidden). The header keeps its place in the flow, so nothing jumps.
 * It stays shown while a menu is open or focus is inside it, and the page's overscroll bounce
 * (above the top, past the end) is not a direction.
 */
function useHeadroom(headRef: RefObject<HTMLElement | null>, pathname: string) {
  const restart = useRef<(() => void) | null>(null);
  useEffect(() => {
    const html = document.documentElement;
    let last = window.scrollY;
    let frame = 0;
    const set = (v: "hide" | "show") => {
      if (html.dataset.head !== v) html.dataset.head = v;
    };
    const held = () => {
      const head = headRef.current;
      if (!head) return false;
      // a desktop menu or the phone menu open (the phone menu's own accordion rows are not it)
      return (
        head.matches(":focus-within") ||
        head.querySelector('[data-top][aria-expanded="true"], dialog[open]') !== null
      );
    };
    const read = () => {
      frame = 0;
      const y = window.scrollY;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      // the bounce above the top and past the end moves the page without the visitor's direction
      if (y < 0 || y > max + 1) return;
      const dy = y - last;
      last = y;
      // the page's own scroll to a section (a sub-nav press) is not the visitor's direction
      if (navScrolling()) return;
      if (y <= HIDE_AFTER) set("show");
      else if (dy < 0 && !html.hasAttribute("data-pbar-stuck")) set("show");
      else if (dy > 0 && !held()) set("hide");
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(read);
    };
    // a route change starts at the top; focus or a key into the header brings it back
    last = window.scrollY;
    set("show");
    restart.current = () => {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      delete html.dataset.head;
      last = window.scrollY;
      set("show");
    };
    const onFocus = () => set("show");
    // after a sub-nav scroll the next direction is read from where it arrived
    const onNavEnd = () => {
      last = window.scrollY;
    };
    const head = headRef.current;
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener(NAV_SCROLL_END, onNavEnd);
    head?.addEventListener("focusin", onFocus);
    return () => {
      restart.current = null;
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener(NAV_SCROLL_END, onNavEnd);
      head?.removeEventListener("focusin", onFocus);
      delete html.dataset.head;
    };
  }, [headRef]);
  // a route change starts the read again from the top, as a new page does
  useAfterChange(pathname, () => restart.current?.());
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
 * closes and returns focus. A route change, a chosen link (even to the page being read) and an
 * outside press close it.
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
  const pathname = usePagePath();
  const [open, setOpen] = useState<string | null>(null);
  const pinned = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const navRef = useRef<HTMLElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const base = useId();
  const { chrome, land } = useSiteCopy().settings;
  const href = (path: string) => localePath(path, locale);
  const page = pageAt(pages, pathname);
  const headRef = useRef<HTMLElement>(null);
  const scrolled = useScrolled();
  useHeadroom(headRef, pathname);
  const tone = useStageTone(headRef, scrolled);
  // The console's signed-in hint (`amx_signed_in`): "Open dashboard" takes the place of Sign in and
  // the page's action. Server and first client render show the default pair, so hydration matches.
  const signedIn = useSignedInHint() && CONSOLE_AVAILABLE;
  const demo = signedIn ? nav.ctas.dashboard : (page?.cta ?? nav.ctas.demo);

  const close = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    pinned.current = false;
    setOpen(null);
  }, [timer, pinned]);

  // A route change closes the menu while rendering (the menu never shows a frame on the new page);
  // what the refs hold (a waiting hover, a pinned press) is dropped once that page is committed.
  const [menuPath, setMenuPath] = useState(pathname);
  if (menuPath !== pathname) {
    setMenuPath(pathname);
    setOpen(null);
  }
  useAfterChange(pathname, () => {
    if (timer.current) clearTimeout(timer.current);
    pinned.current = false;
  });

  const clear = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  const schedule = (fn: () => void, ms: number) => {
    clear();
    timer.current = setTimeout(fn, ms);
  };
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [timer],
  );
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!navRef.current?.contains(e.target as Node)) close();
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open, close]);

  // Choosing a link in the bar or the open panel closes the menu, also when it leads to the page
  // being read (a hash or the same path: no route change follows), and Esc closes it wherever focus
  // is (ACA-2443). A key press hands focus back to the menu's trigger, so it is not lost with the
  // hidden panel. The press is read in the capture phase (React Aria links stop its propagation)
  // and acted on once it is over: closing at once would take the link out of the page before
  // next/link handles the press, and the browser would load the page in full.
  useEffect(() => {
    if (!open) return;
    let later: ReturnType<typeof setTimeout> | undefined;
    const trigger = () => navRef.current?.querySelector<HTMLElement>(`[data-menu="${open}"]`);
    const onClick = (e: MouseEvent) => {
      if (!chosenLink(e, navRef.current)) return;
      const back = e.detail === 0 ? trigger() : null;
      later = setTimeout(() => {
        close();
        back?.focus({ preventScroll: true });
      });
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const back = navRef.current?.contains(document.activeElement) ? trigger() : null;
      close();
      back?.focus({ preventScroll: true });
    };
    const onHistory = () => close();
    document.addEventListener("click", onClick, true);
    document.addEventListener("keydown", onKey);
    window.addEventListener("popstate", onHistory);
    window.addEventListener("hashchange", onHistory);
    return () => {
      clearTimeout(later);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("popstate", onHistory);
      window.removeEventListener("hashchange", onHistory);
    };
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
    // The header slides away by `translate` only while <html data-head="hide"> (useHeadroom,
    // land.css section 4); its box never changes, so nothing shifts.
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

        <Navbar
          ref={navRef}
          aria-label={chrome.mainNavLabel}
          className="hidden w-auto bg-transparent min-[1100px]:block"
          position="static"
          onPointerLeave={() => {
            if (open && !pinned.current) schedule(close, CLOSE_DELAY);
          }}
        >
          <Navbar.Content className="ms-2">
            {nav.menus.map((menu) => {
              const active = page ? page.menu === menu.key : menuActive(pathname, menu);
              if (!menu.groups) {
                return (
                  // A link: next/link draws it and handles the click (prefetch, modifier keys), so
                  // the item leaves the click alone (`forceReload`).
                  <Navbar.Item
                    key={menu.key}
                    forceReload
                    // AI is a branded item: the Academorix AI mark before the word, brand tint on hover.
                    className={menu.key === "ai" ? ITEM_AI : undefined}
                    data-top=""
                    href={menu.href ?? href("/")}
                    isCurrent={active}
                    render={(props) => <Link {...props} href={menu.href ?? href("/")} />}
                    onKeyDown={(e: KeyboardEvent<HTMLElement>) => onTriggerKey(e, menu)}
                    onPointerEnter={() => {
                      if (open && !pinned.current) schedule(close, OPEN_DELAY);
                    }}
                  >
                    {menu.key === "ai" ? <AiMark className="size-4! text-(--ai-ink)!" /> : null}
                    {menu.title}
                  </Navbar.Item>
                );
              }
              const expanded = open === menu.key;
              return (
                <Navbar.Item
                  key={menu.key}
                  aria-controls={`${base}-panel`}
                  aria-expanded={expanded}
                  className="aria-expanded:text-foreground aria-expanded:[&_svg]:rotate-180"
                  data-current={active ? "true" : undefined}
                  data-menu={menu.key}
                  data-top=""
                  onClick={() => {
                    clear();
                    if (expanded && pinned.current) close();
                    else {
                      pinned.current = true;
                      setOpen(menu.key);
                    }
                  }}
                  onKeyDown={(e: KeyboardEvent<HTMLElement>) => onTriggerKey(e, menu)}
                  onPointerEnter={(e: ReactPointerEvent<HTMLElement>) => {
                    if (e.pointerType !== "mouse") return;
                    if (expanded) clear();
                    else if (!pinned.current || open) schedule(() => setOpen(menu.key), OPEN_DELAY);
                  }}
                >
                  {menu.title}
                  <ChevronDown
                    aria-hidden="true"
                    className="size-3.5 text-muted transition-transform motion-reduce:transition-none"
                  />
                </Navbar.Item>
              );
            })}
          </Navbar.Content>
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
        </Navbar>

        <div className="ms-auto flex items-center gap-1 md:gap-2">
          <div className="hidden min-[1100px]:block" data-shell-lang="">
            <LanguageSwitch />
          </div>
          {CONSOLE_AVAILABLE && !signedIn ? (
            <Cta
              href={nav.ctas.signIn.href}
              size="sm"
              track="cta.header.signIn"
              variant="ghost"
              volt={false}
            >
              {nav.ctas.signIn.label}
            </Cta>
          ) : null}
          {/* The brand's primary action, always (owner, 25 Nov, ACA-2380): never the outline step.
              A pinned product bar's own action shows only while this header is hidden. */}
          <Cta
            className="lk-head-cta max-md:hidden"
            href={demo.href}
            size="sm"
            track={signedIn ? "cta.header.dashboard" : "cta.header.demo"}
            variant="primary"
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
