/**
 * The frame every store page shares (ACA-2603, ACA-2604; boards AppsStoreHome and
 * AppsStoreCategory): the store's header, the lime request slab and the store's footer. Server
 * components with the store's classes (styles/land/apps-store.css); every word is the page
 * document's (`appsStoreHome`).
 *
 * The store is its own site: links back to the landing are absolute (`onLanding`: a relative address
 * on the store host would open a store page), and the landing's header and footer step aside
 * (`PlainShell bare`) for these.
 */
import { appStoreCategoryById } from "@academorix/domain";
import { Link } from "@heroui/react";
import type { ReactNode } from "react";

import { storeUrl } from "@/src/functions/apps-store/hosts.function.mjs";
import { STORE_REQUEST_HREF } from "@/src/functions/apps-store/request.function";
import type { Locale } from "@/src/functions/i18n/locale.function";
import type { AppsStoreCategoryKey, AppsStoreHomeSection } from "@/src/constants/marketing/content";
import { fill } from "@/src/constants/marketing/copy.constant";
import { SITE_URL } from "@/src/functions/marketing/site.function";

import { Wordmark } from "../../brand/wordmark";
import { Eyebrow, Section, Title } from "../../kit/base";
import { Cta } from "../../kit/cta";
import { SiteLink } from "../../kit/link";
import { PlainShell } from "../../shell/plain-shell";
import { LanguageSwitch } from "../../util/preferences";
import { StorePlanPicker } from "./plan";
import { StoreRequestDialog } from "./request-dialog";

/** A landing address as an absolute one: on the store host a relative address is a store page. */
export const onLanding = (href: string): string =>
  href.startsWith("/") && !href.startsWith("//") ? `${SITE_URL}${href}` : href;

/**
 * The address of a category's page on the store (ACA-2604): `/category/<slug>`, the shared list's
 * slug (`APP_STORE_CATEGORIES` in `@academorix/domain`), under the page's language prefix and the
 * store's origin. A key the list does not hold is the store's home (never a made-up address).
 */
export function storeCategoryHref(
  prefix: string,
  origin: string | null,
): (category: AppsStoreCategoryKey) => string {
  return (category) => {
    const slug = appStoreCategoryById(category)?.slug;
    return storeUrl(slug ? `/category/${slug}` : "/", prefix, origin);
  };
}

/** The copyright year, read once per process (the pages render on the server). */
const YEAR = new Date().getFullYear();

/**
 * The store's header: the wordmark with "Apps" (the store's home), the page's own lead (the home's
 * Request an app; the category page's menu and search), then the plan the prices are for, the
 * language, Sign in and Book a demo. `below` takes its own row under the bar (the category page's
 * search on phones).
 */
export function StoreHeader({
  section,
  locale,
  home,
  plans,
  lead,
  below,
}: {
  section: AppsStoreHomeSection;
  locale: Locale;
  /** The store home's address. */
  home: string;
  plans: readonly { key: string; name: string }[];
  lead?: ReactNode;
  below?: ReactNode;
}) {
  return (
    <>
      <PlainShell bare />
      <div className="as-head">
        <nav aria-label={section.bar.label} className="ld-wrap as-bar">
          {/* states: a HeroUI Link, which carries its own hover, press and focus ring */}
          <Link className="as-brand" href={home}>
            <Wordmark className="h-6 w-auto" locale={locale} />
            <span className="as-brand-apps">{section.bar.home}</span>
          </Link>
          {lead}
          {/* phone: the actions wrap to their own row (.as-bar-actions); Sign in never hides */}
          <span className="as-bar-actions ms-auto flex items-center gap-2">
            <StorePlanPicker className="max-lg:hidden" label={section.bar.plan} plans={plans} />
            <LanguageSwitch variant="header" />
            <Cta
              href={onLanding(section.bar.signIn.href)}
              size="sm"
              track="cta.store.signIn"
              variant="ghost"
              volt={false}
            >
              {section.bar.signIn.label}
            </Cta>
            <Cta
              href={onLanding(section.bar.bookDemo.href)}
              size="sm"
              track="cta.store.bookDemo"
              variant="primary"
              volt={false}
            >
              {section.bar.bookDemo.label}
            </Cta>
          </span>
        </nav>
        {below}
      </div>
    </>
  );
}

/**
 * The lime slab that closes every store page: the request. Its action is a link to `#request`, which
 * opens the page's one request dialog (ACA-2607), drawn here; without script it stays on the slab.
 */
export function StoreRequestSlab({ section }: { section: AppsStoreHomeSection }) {
  const request = section.request;
  return (
    <Section head={false} kind="lk-cta" label={request.title} section={{ _key: "request" }}>
      <div className="as-request">
        <div className="flex flex-col gap-4">
          <Eyebrow>{request.eyebrow}</Eyebrow>
          <Title as="h2" size="display">
            {request.title}
          </Title>
          <p className="ld-lead">{request.body}</p>
        </div>
        <div className="as-request-act">
          <Cta
            block
            href={STORE_REQUEST_HREF}
            size="lg"
            track="cta.store.request"
            variant="primary"
          >
            {request.action.label}
          </Cta>
          <p className="as-request-fine">{request.fine}</p>
        </div>
      </div>
      <StoreRequestDialog words={request.dialog} />
    </Section>
  );
}

/**
 * The store's footer: the wordmark with what the store is, the categories in two columns (each a
 * link to its page), the landing's columns, and the fine print (works with, not endorsed by; the
 * prices; the copyright).
 */
export function StoreFooter({
  section,
  locale,
  categoryHref,
}: {
  section: AppsStoreHomeSection;
  locale: Locale;
  /** The address of a category's page on the store. */
  categoryHref: (category: AppsStoreCategoryKey) => string;
}) {
  const cats = section.categories.items;
  // The footer's "Request an app" opens the page's request dialog (ACA-2607).
  const requestHref = STORE_REQUEST_HREF;
  const footerCats = (list: typeof cats) =>
    list.map((c) => (
      <li key={c.category}>
        {/* states: a HeroUI Link, which carries its own hover, press and focus ring */}
        <Link className="as-foot-link" href={categoryHref(c.category)}>
          {c.name}
        </Link>
      </li>
    ));

  return (
    // Not a <footer>: the bare plain shell hides every footer of the page (styles/land/flows.css).
    <div className="ld-wrap as-foot">
      <div className="as-foot-top">
        <div className="as-foot-brand">
          <span className="as-brand">
            <Wordmark className="h-6 w-auto" locale={locale} />
            <span className="as-brand-apps">{section.bar.home}</span>
          </span>
          <p className="as-foot-blurb">{section.footer.blurb}</p>
        </div>
        <nav aria-label={section.bar.label} className="as-foot-cols">
          <div>
            <p className="as-foot-h">{section.footer.apps}</p>
            <ul>{footerCats(cats.slice(0, 4))}</ul>
          </div>
          <div>
            <p className="as-foot-h">{section.footer.moreApps}</p>
            <ul>
              {footerCats(cats.slice(4))}
              <li>
                {/* states: a HeroUI Link, which carries its own hover, press and focus ring */}
                <Link className="as-foot-link" href={requestHref}>
                  {section.bar.request}
                </Link>
              </li>
            </ul>
          </div>
          {section.footer.columns.map((col) => (
            <div key={col._key ?? col.title}>
              <p className="as-foot-h">{col.title}</p>
              <ul>
                {col.links.map((l) => (
                  <li key={l.href}>
                    <SiteLink className="as-foot-link" href={onLanding(l.href)}>
                      {l.label}
                    </SiteLink>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
      </div>
      <div className="as-foot-fine">
        <p>{section.footer.worksWith}</p>
        <p>{section.footer.prices}</p>
        <p className="ms-auto">{fill(section.footer.copyright, { year: YEAR })}</p>
      </div>
    </div>
  );
}
