import { AE } from "country-flag-icons/react/3x2";
import Link from "next/link";

import { localePath, type Locale } from "@/lib/i18n/locale";
import type { NavigationDoc, SiteSettingsDoc } from "@/lib/marketing/content";
import { fill } from "@/lib/marketing/copy";

import { Wordmark } from "../brand/wordmark";
import { Status } from "../kit/base";
import {
  CURRENCY_PICKER_ID,
  CurrencyPicker,
  LanguageSwitch,
  PrivacyChoicesButton,
} from "../util/preferences";
import { FooterLink } from "./footer-link";
import { ThemeSwitch } from "./theme-switch";

// Evaluated once per process; the footer is rendered on the server.
const COPYRIGHT_YEAR = new Date().getFullYear();

/** "Personal data stored in the UAE", with the flag (a country, so a flag is right here). */
export function DataResidencyLine({
  settings,
  locale,
}: {
  settings: SiteSettingsDoc;
  locale: Locale;
}) {
  return (
    <Link
      className="flex items-center gap-2 self-start rounded-(--radius) text-[13px] font-medium underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      href={localePath("/trust", locale)}
    >
      <span className="block h-3.5 w-[21px] shrink-0 overflow-hidden rounded-[2px] shadow-[inset_0_0_0_1px_var(--border)]">
        <AE aria-label={settings.land.uaeFlag} className="block size-full" role="img" />
      </span>
      {settings.land.dataResidency}
    </Link>
  );
}

/**
 * Site footer: the brand column (wordmark, what Academorix is, where data is stored, contact and
 * social links from `siteSettings`), the link columns from the `navigation` document, then the
 * legal row with privacy choices and the language, currency and theme controls.
 */
export function LandFooter({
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
    <footer className="ld-footer">
      <div className="ld-wrap flex flex-col gap-12">
        <div className="ld-fcols">
          <div className="flex min-w-0 flex-col gap-4">
            <Link
              aria-label={chrome.homeLabel}
              className="self-start hover:opacity-80 active:opacity-70 rounded-(--radius) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              href={localePath("/", locale)}
            >
              <Wordmark className="h-7 w-auto" locale={locale} />
            </Link>
            <p className="max-w-xs text-sm leading-relaxed text-muted">{footer.tagline}</p>
            <DataResidencyLine locale={locale} settings={settings} />
            <address className="flex flex-col gap-1 text-sm not-italic">
              <a
                className="self-start rounded-(--radius) underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                href={`mailto:${contact.email}`}
              >
                {contact.email}
              </a>
              {contact.phone ? (
                <a
                  className="self-start rounded-(--radius) underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                  dir="ltr"
                  href={`tel:${contact.phone.replace(/[^\d+]/g, "")}`}
                >
                  {contact.phone}
                </a>
              ) : null}
              {contact.address ? (
                <span className="whitespace-pre-line text-muted">{contact.address}</span>
              ) : null}
            </address>
            {social?.length ? (
              <ul className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
                {social.map((s) => (
                  <li key={s.url}>
                    <a
                      aria-label={s.label}
                      className="rounded-(--radius) text-muted hover:text-foreground active:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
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
          <nav aria-label={chrome.footerNavLabel} className="contents">
            {nav.footer.map((col) => (
              <div key={col.heading} className="ld-fcol">
                <h2 className="ld-label">{col.heading}</h2>
                <ul>
                  {col.items.map((l) => (
                    <li key={l.href + l.title}>
                      <FooterLink href={l.href}>
                        {l.title}
                        {l.badge ? <Status kind="beta">{l.badge}</Status> : null}
                      </FooterLink>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </div>
        <div className="flex flex-col gap-4">
          <div className="ld-legal">
            <p>{fill(footer.copyright, { year: COPYRIGHT_YEAR })}</p>
            <PrivacyChoicesButton />
            <div className="ms-auto flex flex-wrap items-center gap-2 max-md:ms-0">
              <LanguageSwitch />
              <CurrencyPicker id={CURRENCY_PICKER_ID} />
              <ThemeSwitch />
            </div>
          </div>
          <p className="ld-fine">{footer.legalNotice}</p>
        </div>
      </div>
    </footer>
  );
}
