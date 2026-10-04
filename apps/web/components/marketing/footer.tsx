import Link from "next/link";

import { localePath, type Locale } from "@/lib/i18n/locale";
import { fill } from "@/lib/marketing/copy";
import type { NavigationDoc, SiteSettingsDoc } from "@/lib/marketing/content";

import { FooterColumn } from "./footer-column";
import { LanguageSwitch } from "./language-switch";
import { CURRENCY_PICKER_ID, CurrencyPicker } from "./preferences/currency-picker";
import { PrivacyChoicesButton } from "./privacy-choices";
import { SpeedBar } from "./speed-bar";
import { ThemeToggle } from "./theme-toggle";
import { Wordmark } from "./wordmark";

// Evaluated once per process; the footer is rendered on the server.
const COPYRIGHT_YEAR = new Date().getFullYear();

/**
 * Site footer: link columns from the `navigation` document; tagline, motto, copyright, contact
 * and social links from `siteSettings`. Logo, tagline, copyright, the language and currency
 * pickers and the theme switch stay visible at every width; the link columns collapse into disclosures below 768px.
 */
export function MarketingFooter({
  nav,
  locale,
  settings,
}: {
  nav: NavigationDoc;
  locale: Locale;
  settings: SiteSettingsDoc;
}) {
  const { chrome, footer, contact, social } = settings;
  return (
    <footer className="relative isolate border-t border-separator bg-surface-secondary/60 px-4 pt-14 pb-10 sm:px-6 lg:px-10">
      {/* Brand lanes along the footer's top edge. */}
      <div
        aria-hidden
        className="brand-pattern-lanes brand-pattern-fade-down pointer-events-none absolute inset-x-0 top-0 -z-10 h-24"
      />
      <div className="mx-auto grid max-w-7xl gap-10 lg:grid-cols-[1fr_3fr] lg:gap-12">
        <div className="flex flex-col gap-5">
          <Link
            aria-label={chrome.homeLabel}
            className="self-start rounded-(--radius) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            href={localePath("/", locale)}
          >
            <Wordmark className="h-7 w-auto" locale={locale} />
          </Link>
          <p className="type-body max-w-sm text-muted">{footer.tagline}</p>
          <p className="flex items-center gap-3 text-sm font-semibold">
            <SpeedBar className="h-4 w-1.5" />
            {footer.motto}
          </p>
          <address className="flex flex-col gap-1 text-sm text-muted not-italic">
            <a className="self-start hover:text-foreground" href={`mailto:${contact.email}`}>
              {contact.email}
            </a>
            {contact.phone ? (
              <a
                className="self-start hover:text-foreground"
                dir="ltr"
                href={`tel:${contact.phone.replace(/[^\d+]/g, "")}`}
              >
                {contact.phone}
              </a>
            ) : null}
            {contact.address ? (
              <span className="whitespace-pre-line">{contact.address}</span>
            ) : null}
          </address>
          {social?.length ? (
            <ul className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
              {social.map((s) => (
                <li key={s.url}>
                  <a
                    aria-label={s.label}
                    className="text-muted hover:text-foreground"
                    href={s.url}
                    rel="noopener noreferrer"
                    target="_blank"
                  >
                    {s.platform === "x"
                      ? "X"
                      : s.platform.charAt(0).toUpperCase() + s.platform.slice(1)}
                  </a>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        <nav aria-label={chrome.footerNavLabel} className="grid md:grid-cols-5 md:gap-8">
          {nav.footer.map((col) => (
            <FooterColumn
              key={col.heading}
              heading={col.heading}
              items={col.items}
              newBadge={chrome.newBadge}
            />
          ))}
        </nav>
      </div>
      <div className="mx-auto mt-10 flex max-w-7xl flex-col gap-3 border-t border-separator pt-6 text-sm text-muted sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-4">
          <p>{fill(footer.copyright, { year: COPYRIGHT_YEAR })}</p>
          <PrivacyChoicesButton />
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <LanguageSwitch />
          <CurrencyPicker id={CURRENCY_PICKER_ID} />
          <ThemeToggle />
        </div>
      </div>
      <p className="type-caption mx-auto mt-4 max-w-7xl text-muted">{footer.legalNotice}</p>
    </footer>
  );
}
