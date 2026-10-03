"use client";

import { ArrowRight, Bars, ChevronDown, Xmark } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import { AnimatePresence, motion, useReducedMotion, type Variants } from "motion/react";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";

import type { NavGroup, NavItem, NavMenu, NavigationDoc } from "@/lib/marketing/content";

import { localePath } from "@/lib/i18n/locale";
import { CONSOLE_AVAILABLE } from "@/lib/marketing/site";

import { useSiteCopy } from "../site/site-copy";
import { Badge } from "./badge";
import { CtaLink } from "./cta-link";
import { LanguageSwitch } from "./language-switch";
import { isActiveHref, linkFocus } from "./nav-utils";
import { Pictogram } from "./pictogram";
import { useSignedInHint } from "./signed-in-hint";
import { CurrencyPicker } from "./preferences/currency-picker";
import { SmartLink } from "./smart-link";
import { SportPattern } from "./sport-pattern";
import { ThemeToggle } from "./theme-toggle";
import { Wordmark } from "./wordmark";

const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** One row: pictogram tile + title + description (the "Stay" pattern). */
function Row({
  item,
  pathname,
  onNavigate,
  index,
}: {
  item: NavItem;
  pathname: string;
  onNavigate: () => void;
  index?: number;
}) {
  const { chrome } = useSiteCopy().settings;
  const current = isActiveHref(pathname, item.href);
  return (
    <SmartLink
      aria-current={current ? "page" : undefined}
      className={cn("flex min-h-12 items-center gap-3 rounded-[6px] py-2", linkFocus)}
      href={item.href}
      onClick={onNavigate}
    >
      {index !== undefined ? (
        <span className="w-9 shrink-0 font-display text-[22px] font-black text-muted italic tabular-nums">
          {String(index + 1).padStart(2, "0")}
        </span>
      ) : item.icon ? (
        <span className="flex size-10 shrink-0 items-center justify-center rounded-(--radius) bg-surface-secondary">
          <Pictogram name={item.icon} size={20} />
        </span>
      ) : null}
      <span className="flex min-w-0 flex-col">
        <span
          className={cn(
            "flex flex-wrap items-center gap-2 text-base font-semibold",
            current && "text-mark",
          )}
        >
          {item.title}
          {item.badge ? (
            <Badge tone={item.badge === chrome.newBadge ? "new" : "soon"}>{item.badge}</Badge>
          ) : null}
        </span>
        {item.description ? <span className="text-sm text-muted">{item.description}</span> : null}
      </span>
    </SmartLink>
  );
}

function MobileGroup({
  group,
  pathname,
  onNavigate,
}: {
  group: NavGroup;
  pathname: string;
  onNavigate: () => void;
}) {
  return (
    <div>
      {group.title ? <p className="type-label mb-2 text-muted">{group.title}</p> : null}
      {group.layout === "sportTiles" ? (
        <ul className="grid grid-cols-2 gap-2">
          {group.items.map((item) => (
            <li key={item.href}>
              <Link
                aria-current={isActiveHref(pathname, item.href) ? "page" : undefined}
                className={cn(
                  "relative flex min-h-24 flex-col justify-end overflow-hidden rounded-[6px] bg-surface p-3",
                  linkFocus,
                )}
                href={item.href}
                onClick={onNavigate}
              >
                {item.motif ? (
                  <SportPattern
                    className="absolute inset-0 size-full text-foreground/10"
                    kind={item.motif}
                  />
                ) : null}
                {item.icon ? (
                  <Pictogram className="absolute end-3 top-3" name={item.icon} size={20} />
                ) : null}
                <span className="relative font-semibold">{item.title}</span>
                {item.description ? (
                  <span className="relative text-xs text-muted">{item.description}</span>
                ) : null}
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <ul className="grid gap-0.5 min-[560px]:grid-cols-2 min-[560px]:gap-x-4">
          {group.items.map((item, i) => (
            <li key={item.href + item.title}>
              <Row
                index={group.layout === "numbered" ? i : undefined}
                item={item}
                pathname={pathname}
                onNavigate={onNavigate}
              />
            </li>
          ))}
        </ul>
      )}
      {group.link ? (
        <Link
          className={cn(
            "mt-2 inline-flex items-center gap-1 text-sm font-semibold text-link",
            linkFocus,
          )}
          href={group.link.href}
          onClick={onNavigate}
        >
          {group.link.label} <ArrowRight aria-hidden className="size-4 rtl:-scale-x-100" />
        </Link>
      ) : null}
    </div>
  );
}

function Accordion({
  menu,
  pathname,
  onNavigate,
}: {
  menu: NavMenu;
  pathname: string;
  onNavigate: () => void;
}) {
  const reduce = useReducedMotion();
  const id = useId();
  const active =
    menu.groups?.some((g) => g.items.some((i) => isActiveHref(pathname, i.href))) ?? false;
  const [open, setOpen] = useState(active);
  return (
    <div className="border-b border-separator">
      <h2>
        <button
          aria-controls={id}
          aria-expanded={open}
          className={cn(
            "flex w-full items-center justify-between gap-4 py-3 text-start font-display text-[40px] leading-none font-black uppercase italic",
            active && "text-mark",
            linkFocus,
          )}
          type="button"
          onClick={() => setOpen((o: boolean) => !o)}
        >
          <span className="flex items-center gap-3">
            {menu.title}
            {menu.badge ? (
              <Badge className="not-italic" tone="new">
                {menu.badge}
              </Badge>
            ) : null}
          </span>
          <ChevronDown
            aria-hidden
            className={cn(
              "size-6 shrink-0 transition-transform motion-reduce:transition-none",
              open && "rotate-180",
            )}
          />
        </button>
      </h2>
      <AnimatePresence initial={false}>
        {open ? (
          <motion.div
            animate={{ height: "auto", opacity: 1 }}
            className="overflow-hidden"
            exit={{ height: 0, opacity: 0 }}
            id={id}
            initial={{ height: 0, opacity: 0 }}
            transition={{ duration: reduce ? 0 : 0.22, ease: [0.16, 1, 0.3, 1] }}
          >
            <div className="flex flex-col gap-5 pb-5">
              {menu.groups?.map((g) => (
                <MobileGroup key={g.key} group={g} pathname={pathname} onNavigate={onNavigate} />
              ))}
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

/**
 * Full-screen menu below 1024px: large display items, left-aligned; menus with columns are
 * accordions. A modal dialog — focus is trapped, Esc closes, body scroll is locked, focus
 * returns to the trigger. Staggered entrance, off under prefers-reduced-motion. Book a demo
 * (the one volt action), Sign in and the language and currency pickers stay pinned at the bottom.
 */
export function MobileMenu({ nav, pathname }: { nav: NavigationDoc; pathname: string }) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const reduce = useReducedMotion();
  const signedIn = useSignedInHint() && CONSOLE_AVAILABLE;
  const { locale, settings } = useSiteCopy();
  const { chrome } = settings;
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => setMounted(true), []);
  useEffect(() => setOpen(false), [pathname]);

  useEffect(() => {
    if (!open) return;
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    const trigger = triggerRef.current;
    requestAnimationFrame(() => closeRef.current?.focus());
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
        return;
      }
      if (e.key !== "Tab" || !dialogRef.current) return;
      const els = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (el) => el.offsetParent !== null,
      );
      const first = els[0];
      const last = els[els.length - 1];
      if (!first || !last) return;
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    const onResize = () => {
      if (window.innerWidth >= 1024) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    return () => {
      document.body.style.overflow = overflow;
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
      trigger?.focus();
    };
  }, [open]);

  const close = () => setOpen(false);

  const list: Variants = {
    hidden: {},
    show: { transition: { staggerChildren: reduce ? 0 : 0.045, delayChildren: reduce ? 0 : 0.05 } },
  };
  const item: Variants = {
    hidden: { opacity: 0, x: reduce ? 0 : -16 },
    show: {
      opacity: 1,
      x: 0,
      transition: { duration: reduce ? 0 : 0.28, ease: [0.16, 1, 0.3, 1] },
    },
  };

  const overlay = (
    <AnimatePresence>
      {open ? (
        <motion.div
          ref={dialogRef}
          animate={{ opacity: 1 }}
          aria-label={chrome.menuLabel}
          aria-modal="true"
          className="dark fixed inset-0 z-[60] flex flex-col bg-background text-foreground lg:hidden"
          exit={{ opacity: 0, transition: { duration: reduce ? 0 : 0.15 } }}
          initial={{ opacity: 0 }}
          role="dialog"
          transition={{ duration: reduce ? 0 : 0.18 }}
        >
          <div className="flex h-16 shrink-0 items-center justify-between gap-4 border-b border-separator px-4 sm:px-6">
            <Link
              aria-label={chrome.homeLabel}
              className={linkFocus}
              href={localePath("/", locale)}
              onClick={close}
            >
              <Wordmark className="h-6 w-auto" locale={locale} />
            </Link>
            <div className="flex items-center gap-1">
              <ThemeToggle />
              <button
                ref={closeRef}
                aria-label={chrome.closeMenu}
                className={cn("flex size-11 items-center justify-center", linkFocus)}
                type="button"
                onClick={close}
              >
                <Xmark aria-hidden className="size-6" />
              </button>
            </div>
          </div>
          <nav
            aria-label={chrome.mobileNavLabel}
            className="flex-1 overflow-y-auto overscroll-contain px-4 pt-2 pb-6 sm:px-6"
          >
            <motion.ul animate="show" className="flex flex-col" initial="hidden" variants={list}>
              {nav.menus.map((menu) => (
                <motion.li key={menu.key} variants={item}>
                  {menu.groups ? (
                    <Accordion menu={menu} pathname={pathname} onNavigate={close} />
                  ) : (
                    <Link
                      aria-current={
                        menu.href && isActiveHref(pathname, menu.href) ? "page" : undefined
                      }
                      className={cn(
                        "flex items-center gap-3 border-b border-separator py-3 font-display text-[40px] leading-none font-black uppercase italic",
                        menu.href && isActiveHref(pathname, menu.href) && "text-mark",
                        linkFocus,
                      )}
                      href={menu.href ?? "/"}
                      onClick={close}
                    >
                      {menu.title}
                      {menu.badge ? (
                        <Badge className="not-italic" tone="new">
                          {menu.badge}
                        </Badge>
                      ) : null}
                    </Link>
                  )}
                </motion.li>
              ))}
            </motion.ul>
          </nav>
          <motion.div
            animate={{ opacity: 1, y: 0 }}
            className="flex shrink-0 flex-col gap-3 border-t border-separator px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:flex-row sm:flex-wrap sm:px-6"
            initial={{ opacity: 0, y: reduce ? 0 : 12 }}
            transition={{ delay: reduce ? 0 : 0.2, duration: reduce ? 0 : 0.25 }}
          >
            <div className="flex flex-wrap items-center gap-2 sm:basis-full">
              <LanguageSwitch popoverClassName="dark" />
              <CurrencyPicker popoverClassName="dark" />
            </div>
            {signedIn ? (
              <CtaLink
                className="w-full sm:flex-1"
                href={nav.ctas.dashboard.href}
                size="lg"
                track="cta.mobileMenu.dashboard"
                onClick={close}
              >
                {nav.ctas.dashboard.label}
              </CtaLink>
            ) : (
              <CtaLink
                className="w-full sm:flex-1"
                href={nav.ctas.startTrial.href}
                size="lg"
                track="cta.mobileMenu.startTrial"
                onClick={close}
              >
                {nav.ctas.startTrial.label}
              </CtaLink>
            )}
            <CtaLink
              className="w-full sm:flex-1"
              href={nav.ctas.demo.href}
              size="lg"
              variant="secondary"
              onClick={close}
            >
              {nav.ctas.demo.label}
            </CtaLink>
            {signedIn || !CONSOLE_AVAILABLE ? null : (
              <CtaLink
                className="w-full sm:flex-1"
                href={nav.ctas.signIn.href}
                size="lg"
                variant="tertiary"
                onClick={close}
              >
                {nav.ctas.signIn.label}
              </CtaLink>
            )}
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );

  return (
    <>
      <button
        ref={triggerRef}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={chrome.openMenu}
        className={cn("flex size-10 items-center justify-center lg:hidden", linkFocus)}
        type="button"
        onClick={() => setOpen(true)}
      >
        <Bars aria-hidden className="size-5" />
      </button>
      {mounted ? createPortal(overlay, document.body) : null}
    </>
  );
}
