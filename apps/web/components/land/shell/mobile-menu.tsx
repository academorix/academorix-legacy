"use client";

import { ArrowRight, Bars, ChevronDown, Xmark } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";

import { LOCALES, LOCALE_META, localePath, switchLocalePath, type Locale } from "@/lib/i18n/locale";
import type { NavMenu, NavigationDoc } from "@/lib/marketing/content";
import { CONSOLE_AVAILABLE } from "@/lib/marketing/site";

import { AiMark } from "../brand/ai-mark";
import { Icon } from "../brand/icon";
import { Pictogram } from "../brand/pictogram";
import { Wordmark } from "../brand/wordmark";
import { MoreLabel, Status } from "../kit/base";
import { Cta } from "../kit/cta";
import { isActiveHref } from "../util/nav-utils";
import { CurrencyPicker } from "../util/preferences";
import { SmartLink } from "../util/smart-link";
import { useSiteCopy } from "../util/site-copy";
import { ThemeSwitch } from "./theme-switch";

const rowCls =
  "rounded-(--radius) hover:text-mark active:opacity-80 flex min-h-14 w-full items-center justify-between gap-3 text-start text-[17px] font-semibold focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus";

/** One menu as an accordion row: its groups, two links a row, then each group's own link. */
function MenuSection({ menu, pathname }: { menu: NavMenu; pathname: string }) {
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
            className={cn("size-4 text-muted transition-transform", open && "rotate-180")}
          />
        </button>
      </h2>
      <div className={cn("flex-col gap-5 pb-5", open ? "flex" : "hidden")} id={id}>
        {menu.groups?.map((group) => (
          <div key={group.key} className="flex flex-col gap-2">
            {group.title ? (
              <p className="ld-label flex flex-wrap items-center gap-2">
                {group.icon ? (
                  <Pictogram className="text-mark" name={group.icon} size={16} />
                ) : null}
                {group.title}
                {group.badge ? <Status kind="invitation">{group.badge}</Status> : null}
              </p>
            ) : null}
            {group.tagline && group.badge ? (
              <p className="text-sm leading-snug text-muted">{group.tagline}</p>
            ) : null}
            <ul className="grid grid-cols-2 gap-x-3 gap-y-1">
              {group.items.map((item) => (
                <li key={item.href + item.title}>
                  <SmartLink
                    aria-current={isActiveHref(pathname, item.href) ? "page" : undefined}
                    className="flex min-h-11 items-center gap-2.5 rounded-(--radius) text-[15px] hover:bg-default active:bg-surface-tertiary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus aria-[current=page]:bg-accent-soft aria-[current=page]:font-semibold aria-[current=page]:text-accent-soft-foreground"
                    href={item.href}
                    icon={false}
                  >
                    <span
                      aria-hidden="true"
                      className="grid size-5 shrink-0 place-items-center text-mark"
                    >
                      {item.icon ? (
                        <Pictogram name={item.icon} size={18} />
                      ) : item.glyph ? (
                        <Icon className="size-[18px]" name={item.glyph} />
                      ) : null}
                    </span>
                    <span className="min-w-0">{item.title}</span>
                  </SmartLink>
                </li>
              ))}
            </ul>
            {group.module ? (
              <Link
                className="flex flex-col gap-1 rounded-(--radius-lg) bg-surface-secondary p-3 hover:bg-default active:bg-surface-tertiary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                href={group.module.link.href}
              >
                <span className="flex flex-wrap items-center gap-2 text-[15px] font-semibold">
                  {group.module.title}
                  {group.module.badge ? <Status kind="module">{group.module.badge}</Status> : null}
                </span>
                <span className="text-sm leading-snug text-muted">{group.module.body}</span>
              </Link>
            ) : null}
            {group.link ? (
              <Link
                className="self-start rounded-(--radius) hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                href={group.link.href}
              >
                <MoreLabel className="min-h-11">{group.link.label}</MoreLabel>
              </Link>
            ) : null}
          </div>
        ))}
      </div>
    </li>
  );
}

/**
 * The full-screen menu below 1100px, always on night (the dark tokens): every header menu as an
 * accordion, the direct links, the two actions, then language, currency and theme. A native
 * `<dialog>`: it traps focus, closes on Esc and makes the page behind inert.
 */
export function MobileMenu({
  nav,
  pathname,
  locale,
}: {
  nav: NavigationDoc;
  pathname: string;
  locale: Locale;
}) {
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const { chrome, preferences } = useSiteCopy().settings;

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
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={chrome.openMenu}
        className="grid size-11 place-items-center rounded-(--radius) hover:bg-default focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus min-[1100px]:hidden"
        type="button"
        onClick={() => setOpen(true)}
      >
        <Bars aria-hidden="true" className="size-5" />
      </button>
      <dialog
        ref={dialog}
        aria-label={chrome.menuLabel}
        className="dark m-0 h-dvh max-h-none w-screen max-w-none bg-background p-0 text-foreground open:flex open:flex-col"
        onClose={() => setOpen(false)}
      >
        <div className="flex h-(--ld-header-h) shrink-0 items-center gap-2 border-b border-separator px-(--ld-gutter)">
          <Link
            aria-label={chrome.homeLabel}
            className="hover:opacity-80 active:opacity-70 rounded-(--radius) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            href={localePath("/", locale)}
          >
            <Wordmark className="h-6 w-auto" locale={locale} />
          </Link>
          {CONSOLE_AVAILABLE ? (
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
            className="grid size-11 place-items-center rounded-(--radius) hover:bg-default focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            type="button"
            onClick={() => setOpen(false)}
          >
            <Xmark aria-hidden="true" className="size-5" />
          </button>
        </div>
        <nav aria-label={chrome.mobileNavLabel} className="flex-1 overflow-y-auto px-(--ld-gutter)">
          <ul>
            {nav.menus.map((menu) =>
              menu.groups ? (
                <MenuSection key={menu.key} menu={menu} pathname={pathname} />
              ) : (
                <li key={menu.key} className="border-b border-separator">
                  <Link
                    aria-current={isActiveHref(pathname, menu.href ?? "") ? "page" : undefined}
                    className={rowCls}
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
              ),
            )}
          </ul>
        </nav>
        <div className="flex shrink-0 flex-col gap-3 border-t border-separator px-(--ld-gutter) pt-4 pb-[max(16px,env(safe-area-inset-bottom))]">
          <Cta block href={nav.ctas.demo.href} size="lg" track="cta.menu.demo">
            {nav.ctas.demo.label}
          </Cta>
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
                    className="inline-flex h-9 items-center rounded-[3px] px-2.5 text-[13px] font-medium text-muted hover:text-foreground active:bg-surface-tertiary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus aria-[current=true]:bg-accent-soft aria-[current=true]:font-semibold aria-[current=true]:text-accent-soft-foreground"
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
            <CurrencyPicker popoverClassName="dark" />
            <ThemeSwitch />
          </div>
        </div>
      </dialog>
    </>
  );
}
