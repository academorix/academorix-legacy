import Link from "next/link";

import { localePath, type Locale } from "@/lib/i18n/locale";
import { ui } from "@/lib/i18n/ui";
import type { NavigationDoc } from "@/lib/marketing/content";

import { FooterColumn } from "./footer-column";
import { LanguageSwitch } from "./language-switch";
import { SpeedBar } from "./speed-bar";
import { ThemeToggle } from "./theme-toggle";
import { Wordmark } from "./wordmark";

/**
 * Site footer from the `navigation` document. Logo, tagline, copyright, language and theme
 * stay visible at every width; the link columns collapse into disclosures below 768px.
 */
export function MarketingFooter({ nav, locale }: { nav: NavigationDoc; locale: Locale }) {
  const t = ui(locale);
  return (
    <footer className="border-t border-separator bg-surface-secondary/60 px-4 pt-14 pb-10 sm:px-6 lg:px-10">
      <div className="mx-auto grid max-w-7xl gap-10 lg:grid-cols-[1fr_3fr] lg:gap-12">
        <div className="flex flex-col gap-5">
          <Link
            aria-label={t.home}
            className="self-start rounded-(--radius) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            href={localePath("/", locale)}
          >
            <Wordmark className="h-7 w-auto" />
          </Link>
          <p className="type-body max-w-sm text-muted">{t.tagline}</p>
          <p className="flex items-center gap-3 text-sm font-semibold">
            <SpeedBar className="h-4 w-1.5" />
            {t.motto}
          </p>
        </div>
        <nav aria-label={t.footer} className="grid md:grid-cols-5 md:gap-8">
          {nav.footer.map((col) => (
            <FooterColumn key={col.heading} heading={col.heading} items={col.items} />
          ))}
        </nav>
      </div>
      <div className="mx-auto mt-10 flex max-w-7xl flex-col gap-3 border-t border-separator pt-6 text-sm text-muted sm:flex-row sm:items-center sm:justify-between">
        <p>
          © {new Date().getFullYear()} Academorix. {t.rights}
        </p>
        <div className="flex items-center gap-4">
          <LanguageSwitch />
          <ThemeToggle />
        </div>
      </div>
    </footer>
  );
}
