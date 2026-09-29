"use client";

import { cn } from "@heroui/styles";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

import { localePath, type Locale } from "@/lib/i18n/locale";
import type { NavigationDoc } from "@/lib/marketing/content";

import { useSiteCopy } from "../site/site-copy";
import { CtaLink } from "./cta-link";
import { LanguageSwitch } from "./language-switch";
import { MobileMenu } from "./mobile-menu";
import { MegaMenu } from "./nav/mega-menu";
import { linkFocus } from "./nav-utils";
import { ThemeToggle } from "./theme-toggle";
import { Wordmark } from "./wordmark";

/** The symbol alone, for 1024–1279px where the full wordmark won't fit beside the menus. */
function BrandSymbol() {
  return (
    <svg aria-hidden className="h-8 w-8" style={{ fill: "var(--mark)" }} viewBox="0 0 64 64">
      <path d="M4 56 L26 8 H38 L16 56 Z" />
      <path d="M26 8 H38 L50 56 H38 Z" />
      <path d="M0 42 L3.21 35 H40 V42 Z" />
      <path d="M44 18 L46.75 12 H62 L59.25 18 Z" />
    </svg>
  );
}

/**
 * One volt action per view: the header's "Book a demo" is volt only while no other volt
 * action (a `data-volt` CTA in the page) is on screen and no menu is open; otherwise it
 * steps down to a secondary button. Starts secondary so the first paint never shows two.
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
      { rootMargin: "-64px 0px 0px 0px" },
    );
    const observeAll = () => main.querySelectorAll("[data-volt]").forEach((el) => io.observe(el));
    observeAll();
    const mo = new MutationObserver(observeAll);
    mo.observe(main, { childList: true, subtree: true });
    // An empty initial set means nothing volt is in view.
    const t = setTimeout(() => setOthers(visible.size > 0), 250);
    return () => {
      clearTimeout(t);
      io.disconnect();
      mo.disconnect();
    };
  }, [pathname]);
  return !menuOpen && !others;
}

export function MarketingHeader({ nav, locale }: { nav: NavigationDoc; locale: Locale }) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const volt = useHeaderVolt(pathname, menuOpen);
  const { chrome } = useSiteCopy().settings;
  return (
    <header className="sticky top-0 z-40 border-b border-separator bg-background/90 backdrop-blur supports-[backdrop-filter]:bg-background/80">
      <div className="relative mx-auto flex h-16 max-w-7xl items-center gap-2 px-4 sm:px-6 lg:px-10">
        <Link
          aria-label={chrome.homeLabel}
          className={cn("shrink-0", linkFocus)}
          href={localePath("/", locale)}
        >
          <span className="block lg:max-xl:hidden">
            <Wordmark className="h-6 w-auto sm:h-7" title="Academorix" />
          </span>
          <span className="hidden lg:max-xl:block">
            <BrandSymbol />
          </span>
        </Link>

        <MegaMenu
          footerLinks={nav.footerLinks}
          menus={nav.menus}
          pathname={pathname}
          onOpenChange={setMenuOpen}
        />

        <div className="ms-auto flex items-center gap-1 sm:gap-2">
          <LanguageSwitch />
          <span className="lg:max-xl:hidden">
            <ThemeToggle />
          </span>
          <Link
            className={cn(
              "hidden h-10 items-center px-2 text-sm font-medium whitespace-nowrap hover:text-mark sm:inline-flex",
              linkFocus,
            )}
            href={nav.ctas.signIn.href}
          >
            {nav.ctas.signIn.label}
          </Link>
          <CtaLink
            className="hidden whitespace-nowrap transition-colors sm:inline-flex"
            href={nav.ctas.demo.href}
            size="sm"
            variant={volt ? "primary" : "secondary"}
          >
            {nav.ctas.demo.label}
          </CtaLink>
          <MobileMenu nav={nav} pathname={pathname} />
        </div>
      </div>
    </header>
  );
}
