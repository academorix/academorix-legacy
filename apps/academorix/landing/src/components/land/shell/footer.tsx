import { hostingFlagLabel } from "@/src/functions/marketing/hosting-flag.function";
import { ChevronDown } from "@gravity-ui/icons";
import Link from "@/src/components/land/kit/page-link";
import type { ReactNode } from "react";

import { localePath, type Locale } from "@/src/functions/i18n/locale.function";
import type { NavItem, NavigationDoc, SiteSettingsDoc } from "@/src/constants/marketing/content";
import { fill } from "@/src/constants/marketing/copy.constant";
import { LEGAL_ENTITY } from "@/src/functions/marketing/site.function";

import { Wordmark } from "../brand/wordmark";
import { CountryFlag } from "../kit/country-flag";
import { More, Status } from "../kit/base";
import { TitleLine } from "../kit/link";
import {
  CURRENCY_PICKER_ID,
  CurrencyPicker,
  LanguageSwitch,
  PrivacyChoicesButton,
} from "../util/preferences";
import { FOOTER_LEGAL_ID } from "../sections/sticky-watch";
import { isExternal } from "../util/smart-link";
import { FooterFrame, FooterLink } from "./footer-link";
import { statusKind } from "./mega-panel";
import { ThemeSwitch } from "./theme-switch";

// Evaluated once per process; the footer is rendered on the server.
const COPYRIGHT_YEAR = new Date().getFullYear();
const COMPANY = LEGAL_ENTITY.legalName;

/** The copyright line with the company name isolated: a Latin name inside Arabic keeps its order. */
function Copyright({ text }: { text: string }) {
  const [before, after] = text.split(COMPANY);
  if (after === undefined) return text;
  return (
    <>
      {before}
      <bdi>{COMPANY}</bdi>
      {after}
    </>
  );
}

/** A column longer than this runs over two tracks on desktop (Product, 21 pages); Solutions'
 * fourteen links stay one column (LandFooterMega). */
const LONG = 16;

/** The most links a phone footer group shows before its "All <group>" link (ACA-2360). */
const PHONE_MAX = 6;

type PhoneGroup = { key: string; heading: string; items: NavItem[]; all: NavItem | null };

/**
 * The phone footer's groups (ACA-2360, ACA-2819): the navigation's seven (Product, Scale, Solutions,
 * Sports, Resources, Company, Trust), each capped at six links, closed by "All <group>" to the More
 * page where the picks do not cover the column. A navigation without them (an old dataset, before the loader fills it) keeps its columns, capped the same way.
 */
function phoneGroups(nav: NavigationDoc): PhoneGroup[] {
  if (nav.phoneFooter?.groups.length)
    return nav.phoneFooter.groups.map((g) => ({
      key: g.key,
      heading: g.heading,
      items: g.items.slice(0, PHONE_MAX),
      all: g.all ?? null,
    }));
  return nav.footer.map((c) => ({
    key: c.heading,
    heading: c.heading,
    items: [...c.items, ...(c.extra ?? [])].slice(0, PHONE_MAX),
    all: null,
  }));
}

/** "Personal data hosted in Helsinki, Finland, for now", with the flag (a country, so a flag is right here). */
export function DataResidencyLine({
  settings,
  locale,
}: {
  settings: SiteSettingsDoc;
  locale: Locale;
}) {
  return (
    // states: styled by `.lk-foot-res` in land.css (hover, pressed, focus)
    <Link className="lk-foot-res" href={localePath("/trust/data-residency", locale)}>
      <CountryFlag code="FI" label={hostingFlagLabel(settings.land)} size="xs" />
      {settings.land.dataResidency}
    </Link>
  );
}

/** One footer link: words, its status chip, and the outward arrow when it leaves the site. */
export function FootItem({ item, settings }: { item: NavItem; settings: SiteSettingsDoc }) {
  const out = isExternal(item.href);
  return (
    <FooterLink
      aria-label={
        out
          ? `${item.title} (${fill(settings.land.opens, { host: new URL(item.href).host })})`
          : undefined
      }
      href={item.href}
    >
      {/* the chip and the external mark close the title line, wrapping with its last word */}
      <TitleLine
        chip={
          item.badge ? (
            <Status kind={statusKind(item.badge, settings.land.status)}>{item.badge}</Status>
          ) : null
        }
        external={out}
      >
        {item.title}
      </TitleLine>
    </FooterLink>
  );
}

/**
 * The mega footer (board LandFooterMega; the kit's footer snippets): the brand row (wordmark, what
 * Academorix is, where personal data is stored, Book a demo), seven columns on eight tracks
 * (Product runs over two), then the legal row with privacy choices and the language, currency and
 * theme controls. On a phone (ACA-2360, ACA-2819) the columns become seven groups (Trust, Scale and Sports
 * included, so Security, Data residency and Legal are reachable), each an accordion (native
 * disclosure, closed at rest, 48 px rows) whose open state lists at most six links in two columns and
 * then "All <group>" to the More page; the legal links sit on one wrapping line with 44 px targets,
 * and the legal row carries `FOOTER_LEGAL_ID`, where the phone's sticky bar steps aside. Dark pages
 * (Enterprise) get the same markup on night.
 */
export function LandFooter({
  nav,
  locale,
  settings,
  darkPaths = [],
}: {
  nav: NavigationDoc;
  locale: Locale;
  settings: SiteSettingsDoc;
  /** Pages on night: the footer flips with them. */
  darkPaths?: readonly string[];
}) {
  const { chrome, footer, land } = settings;
  const columns = nav.footer;
  const tracks: ReactNode[] = [];
  for (const col of columns) {
    const split = col.items.length > LONG ? Math.ceil(col.items.length / 2) : col.items.length;
    const first = col.items.slice(0, split);
    const rest = col.items.slice(split);
    tracks.push(
      <div key={col.heading} className="ld-fcol">
        <h2 className="ld-label">{col.heading}</h2>
        <ul>
          {first.map((l) => (
            <li key={l.href + l.title}>
              <FootItem item={l} settings={settings} />
            </li>
          ))}
          {!rest.length && col.extra?.length ? (
            <ExtraLinks items={col.extra} settings={settings} />
          ) : null}
        </ul>
      </div>,
    );
    if (rest.length) {
      tracks.push(
        <div key={`${col.heading}-2`} className="ld-fcol">
          <span aria-hidden="true" className="ld-label">
            &nbsp;
          </span>
          <ul>
            {rest.map((l) => (
              <li key={l.href + l.title}>
                <FootItem item={l} settings={settings} />
              </li>
            ))}
            {col.extra?.length ? <ExtraLinks items={col.extra} settings={settings} /> : null}
          </ul>
        </div>,
      );
    }
  }

  return (
    <FooterFrame className="ld-footer lk-foot" darkPaths={darkPaths}>
      <div className="ld-wrap flex flex-col gap-10 max-md:gap-5">
        <div className="lk-foot-top">
          <div className="flex min-w-0 flex-col gap-4 max-md:gap-3">
            <Link
              aria-label={chrome.homeLabel}
              className="self-start rounded-(--radius) hover:opacity-80 active:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              href={localePath("/", locale)}
            >
              <Wordmark className="h-7 w-auto" locale={locale} />
            </Link>
            <p className="lk-foot-tag max-md:hidden">{land.footer.tagline}</p>
            <p className="lk-foot-tag md:hidden">{land.footer.short}</p>
          </div>
          <div className="lk-foot-end">
            <DataResidencyLine locale={locale} settings={settings} />
            <More className="max-md:hidden" href={nav.ctas.demo.href}>
              {nav.ctas.demo.label}
            </More>
          </div>
        </div>

        <nav aria-label={chrome.footerNavLabel}>
          <div className="lk-foot-cols max-md:hidden">{tracks}</div>
          {/* Phone: seven groups, one accordion each, closed at rest (ACA-2360, ACA-2819). */}
          <div className="lk-foot-acc md:hidden">
            {phoneGroups(nav).map((g) => (
              <details key={g.key} className="lk-foot-d">
                {/* states: styled by `.lk-foot-q` in land.css (hover, pressed, focus, open) */}
                <summary className="lk-foot-q">
                  {g.heading}
                  <ChevronDown aria-hidden="true" />
                </summary>
                <ul className="lk-foot-sub">
                  {g.items.map((l) => (
                    <li key={l.href + l.title}>
                      <FootItem item={l} settings={settings} />
                    </li>
                  ))}
                  {g.all ? (
                    <li className="lk-foot-all">
                      <More href={g.all.href}>{g.all.title}</More>
                    </li>
                  ) : null}
                </ul>
              </details>
            ))}
          </div>
        </nav>

        <div className="flex flex-col gap-3">
          <div className="ld-legal lk-foot-legal" id={FOOTER_LEGAL_ID}>
            <p className="max-md:order-last">
              <Copyright text={fill(footer.copyright, { year: COPYRIGHT_YEAR })} />
            </p>
            <ul className="lk-foot-ll">
              {(nav.legal ?? []).slice(0, 3).map((l) => (
                <li key={l.href}>
                  <FooterLink href={l.href}>{l.title}</FooterLink>
                </li>
              ))}
              <li>
                <PrivacyChoicesButton />
              </li>
              {(nav.legal ?? []).slice(3).map((l) => (
                <li key={l.href}>
                  <FooterLink href={l.href}>{l.title}</FooterLink>
                </li>
              ))}
            </ul>
            <div className="lk-foot-prefs">
              <LanguageSwitch />
              <CurrencyPicker id={CURRENCY_PICKER_ID} />
              <ThemeSwitch />
            </div>
          </div>
        </div>
      </div>
    </FooterFrame>
  );
}

/** Links under a hairline at a column's foot (Pricing, Download). */
function ExtraLinks({ items, settings }: { items: NavItem[]; settings: SiteSettingsDoc }) {
  return (
    <>
      <li aria-hidden="true" className="lk-foot-sep" />
      {items.map((l) => (
        <li key={l.href + l.title}>
          <FootItem item={l} settings={settings} />
        </li>
      ))}
    </>
  );
}
