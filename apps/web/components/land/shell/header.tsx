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
import { CONSOLE_AVAILABLE } from "@/lib/marketing/site";

import { Wordmark } from "../brand/wordmark";
import { Cta } from "../kit/cta";
import { isActiveHref } from "../util/nav-utils";
import { useSignedInHint } from "../util/signed-in-hint";
import { useSiteCopy } from "../util/site-copy";
import { LanguageMenu } from "./language-menu";
import { MobileMenu } from "./mobile-menu";

const OPEN_DELAY = 80;
const CLOSE_DELAY = 180;
const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';

function menuActive(pathname: string, menu: NavMenu) {
  if (menu.href) return isActiveHref(pathname, menu.href);
  return menu.groups?.some((g) => g.items.some((i) => isActiveHref(pathname, i.href))) ?? false;
}

/**
 * One lime action per view: the header's "Book a demo" is lime only while no other lime action (a
 * `data-volt` call to action in the page) is on screen and no menu is open; otherwise it steps
 * down to an outline button. Starts stepped down so the first paint never shows two.
 */
function useHeaderVolt(pathname: string, menuOpen: boolean) {
  const [others, setOthers] = useState(true);
  useEffect(() => {
    const main = document.getElementById("main");
    if (!main) return;
    const visible = new Set<Element>();
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) visible.add(e.target);
          else visible.delete(e.target);
        }
        setOthers(visible.size > 0);
      },
      { rootMargin: "-72px 0px 0px 0px" },
    );
    const observeAll = () => main.querySelectorAll("[data-volt]").forEach((el) => io.observe(el));
    observeAll();
    const mo = new MutationObserver(observeAll);
    mo.observe(main, { childList: true, subtree: true });
    const t = setTimeout(() => setOthers(visible.size > 0), 250);
    return () => {
      clearTimeout(t);
      io.disconnect();
      mo.disconnect();
    };
  }, [pathname]);
  return !menuOpen && !others;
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
}: {
  nav: NavigationDoc;
  locale: Locale;
  /** menu key → its panel content, rendered by the server shell. */
  panels: Readonly<Record<string, ReactNode>>;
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
  const volt = useHeaderVolt(pathname, open !== null);
  const signedIn = useSignedInHint() && CONSOLE_AVAILABLE;
  const href = (path: string) => localePath(path, locale);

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
    <header className="ld-header">
      <div className="ld-header-in">
        <Link
          aria-label={chrome.homeLabel}
          className="shrink-0 rounded-(--radius) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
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
              const active = menuActive(pathname, menu);
              if (!menu.groups) {
                return (
                  <Link
                    key={menu.key}
                    aria-current={active ? "page" : undefined}
                    data-top=""
                    href={menu.href ?? href("/")}
                    onKeyDown={(e) => onTriggerKey(e, menu)}
                    onPointerEnter={() => {
                      if (open && !pinned.current) schedule(close, OPEN_DELAY);
                    }}
                  >
                    {menu.title}
                  </Link>
                );
              }
              const expanded = open === menu.key;
              return (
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
            {openMenu ? panels[openMenu.key] : null}
          </div>
        </nav>

        <div className="ms-auto flex items-center gap-1 md:gap-2">
          <LanguageMenu className="hidden min-[1100px]:block" />
          {signedIn ? (
            <Cta
              href={nav.ctas.dashboard.href}
              size="sm"
              track="cta.header.dashboard"
              variant={volt ? "primary" : "outline"}
            >
              {nav.ctas.dashboard.label}
            </Cta>
          ) : (
            <>
              {CONSOLE_AVAILABLE ? (
                <Link
                  className="inline-flex h-10 items-center rounded-(--radius) px-2.5 text-[15px] font-medium whitespace-nowrap hover:bg-default focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                  data-cta="cta.header.signIn"
                  href={nav.ctas.signIn.href}
                >
                  {nav.ctas.signIn.label}
                </Link>
              ) : null}
              <Cta
                // Arabic and Russian labels run longer: the trial action waits for a wider bar.
                className={locale === "en" ? "max-[1279px]:hidden" : "max-[1599px]:hidden"}
                href={nav.ctas.startTrial.href}
                size="sm"
                track="cta.header.startTrial"
                variant="outline"
              >
                {nav.ctas.startTrial.label}
              </Cta>
              <Cta
                className="max-md:hidden"
                href={nav.ctas.demo.href}
                size="sm"
                track="cta.header.demo"
                variant={volt ? "primary" : "outline"}
              >
                {nav.ctas.demo.label}
              </Cta>
            </>
          )}
          <MobileMenu locale={locale} nav={nav} pathname={pathname} />
        </div>
      </div>
    </header>
  );
}
