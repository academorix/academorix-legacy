"use client";

import { ArrowRight, Bars, ChevronDown, Xmark } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import Link from "next/link";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import { LOCALES, LOCALE_META, localePath, switchLocalePath, type Locale } from "@/lib/i18n/locale";
import type { LinkRef, NavMenu, NavigationDoc } from "@/lib/marketing/content";
import { CONSOLE_AVAILABLE } from "@/lib/marketing/site";

import { AiMark } from "../brand/ai-mark";
import { Wordmark } from "../brand/wordmark";
import { More } from "../kit/base";
import { Cta } from "../kit/cta";
import { isActiveHref } from "../util/nav-utils";
import { CurrencyPicker } from "../util/preferences";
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
 * the two actions and language, currency and theme. A native `<dialog>`: it traps focus, closes on
 * Escape and makes the page behind inert; focus returns to the menu button.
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
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const { chrome, preferences } = useSiteCopy().settings;
  const action = demo ?? nav.ctas.demo;

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  // A route change closes it.
  useEffect(() => setOpen(false), [pathname]);

  return (
    <>
      <button
        ref={opener}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={chrome.openMenu}
        className="grid size-11 place-items-center rounded-(--radius) hover:bg-default active:bg-surface-tertiary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus min-[1100px]:hidden"
        type="button"
        onClick={() => setOpen(true)}
      >
        <Bars aria-hidden="true" className="size-5" />
      </button>
      <dialog
        ref={dialog}
        aria-label={chrome.menuLabel}
        className="lk-pmenu m-0 h-dvh max-h-none w-screen max-w-none bg-background p-0 text-foreground open:flex open:flex-col"
        onClose={() => {
          setOpen(false);
          opener.current?.focus();
        }}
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
          <button
            aria-label={chrome.closeMenu}
            className="grid size-11 place-items-center rounded-(--radius) hover:bg-default active:bg-surface-tertiary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            type="button"
            onClick={() => setOpen(false)}
          >
            <Xmark aria-hidden="true" className="size-5" />
          </button>
        </div>
        <nav aria-label={chrome.mobileNavLabel} className="flex-1 overflow-y-auto px-(--ld-gutter)">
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
          {signedIn ? null : (
            <Cta
              block
              href={nav.ctas.startTrial.href}
              size="lg"
              track="cta.menu.trial"
              variant="outline"
            >
              {nav.ctas.startTrial.label}
            </Cta>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {/* No floating menu at phone width: the three languages are plain links in a row. */}
            <ul
              aria-label={preferences.languageLabel}
              className="inline-flex gap-1 rounded-(--radius) bg-field-background p-0.5 shadow-[inset_0_0_0_1px_var(--field-border)]"
            >
              {LOCALES.map((l) => (
                <li key={l}>
                  <a
                    aria-current={l === locale ? "true" : undefined}
                    className="inline-flex h-9 items-center rounded-[3px] px-2.5 text-[13px] font-medium text-muted hover:bg-default hover:text-foreground active:bg-surface-tertiary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus aria-[current=true]:bg-accent-soft aria-[current=true]:font-semibold aria-[current=true]:text-accent-soft-foreground"
                    href={switchLocalePath(pathname, l)}
                    hrefLang={LOCALE_META[l].htmlLang}
                    lang={LOCALE_META[l].htmlLang}
                    // Keep the query and the #section when the language changes (the href alone drops them).
                    onClick={(e) => {
                      const { search, hash } = window.location;
                      if (!search && !hash) return;
                      e.preventDefault();
                      window.location.assign(`${switchLocalePath(pathname, l)}${search}${hash}`);
                    }}
                  >
                    {LOCALE_META[l].label}
                  </a>
                </li>
              ))}
            </ul>
            <CurrencyPicker />
            <ThemeSwitch compact className="ms-auto" />
          </div>
        </div>
      </dialog>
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
