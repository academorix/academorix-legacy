import type { ReactNode } from "react";

import { Providers } from "@/src/app/providers";
import { HelpChat } from "@/src/components/land/help-chat";
import { DraftTools } from "@/src/components/sanity/draft-tools";
import { LOCALE_META, localePath, type Locale } from "@/src/functions/i18n/locale.function";
import { getLibrary, getNavigation, getSiteSettings } from "@/src/constants/marketing/content";
import { organizationId, websiteLd } from "@/src/functions/marketing/ld.function";
import { SEARCH_PATH } from "@/src/functions/marketing/search.function";
import { organizationLd, pricingCountries } from "@/src/functions/marketing/seo.function";
import { SITE_NAME, SITE_URL, absoluteUrl } from "@/src/functions/marketing/site.function";
import { manifestPath } from "@/src/functions/marketing/web-app.function";
import { visualEditingEnabled } from "@/src/functions/sanity/fetch.function";

import { MotionRuntime } from "../kit/motion";
import { JsonLd } from "../util/json-ld";
import { SiteCopyProvider } from "../util/site-copy";
import { SliderLocale } from "../util/slider-locale";
import { AnnouncementBar } from "./announcement-bar";
import { ConsoleNotice } from "./console-notice";
import { LandFooter } from "./footer";
import { FontPreload } from "./font-preload";
import { LandHeader, type HeaderPage } from "./header";
import { FeatureCard, MegaPanel, MenuBanner, MenuFoot, type LatestChange } from "./mega-panel";
import { PageExit, PageNav, PageTransition } from "./page-nav";
import { ProductBar } from "./product-bar";
import { TopStack } from "./top-stack";

/**
 * The document for one locale: `<html lang dir>`, fonts, providers and the site shell (skip link,
 * header and footer from that locale's navigation document, chrome copy from its `siteSettings`).
 * The menus' panels are rendered here, on the server, and handed to the header.
 */
export async function RootShell({ locale, children }: { locale: Locale; children: ReactNode }) {
  const [nav, settings, editing, areaServed, changes] = await Promise.all([
    getNavigation(locale),
    getSiteSettings(locale),
    visualEditingEnabled(),
    pricingCountries(),
    getLibrary("changelogEntry", locale).catch(() => []),
  ]);
  const meta = LOCALE_META[locale];
  // The newest changelog entry, beside "What's new" in the Product menu's footer row.
  const newest = [...changes].sort((a, b) => b.date.localeCompare(a.date))[0];
  const latest: LatestChange | undefined = newest
    ? {
        title: newest.title,
        date: new Intl.DateTimeFormat(meta.htmlLang, {
          day: "numeric",
          month: "short",
          timeZone: "UTC",
        }).format(new Date(newest.date)),
      }
    : undefined;
  const panels = Object.fromEntries(
    nav.menus
      .filter((m) => m.groups)
      .map((m) => [
        m.key,
        <MegaPanel key={m.key} latest={latest} locale={locale} menu={m} settings={settings} />,
      ]),
  );
  // The phone menu: a menu's second-product card (the Oversight row, LandOversightIdentity b),
  // feature card and footer row close its section, so the Oversight card sits inside the Product
  // list and every top-level row stays one tap (CTO decision on ACA-2359).
  const phonePanels: Record<string, ReactNode> = {};
  for (const m of nav.menus) {
    const band = m.banners?.find((b) => b.visual === "oversight");
    if (band || m.feature || m.foot?.length) {
      phonePanels[m.key] = (
        <div className="flex flex-col gap-3">
          {band ? (
            <MenuBanner banner={band} locale={locale} placement="row" settings={settings} />
          ) : null}
          {m.feature ? (
            <FeatureCard
              className="row"
              clipLength={settings.land.menu.clipLength}
              feature={m.feature}
              items={(m.groups ?? []).flatMap((g) => g.items)}
              locale={locale}
            />
          ) : null}
          {m.foot?.length ? <MenuFoot foot={m.foot} latest={latest} /> : null}
        </div>
      );
    }
  }
  // The header needs only each product-bar page's lit menu, night and own action.
  const bars = nav.productBar ?? [];
  const pages: HeaderPage[] = bars.map((b) => ({
    href: b.href,
    menu: b.menu,
    dark: b.dark,
    cta: b.headerCta,
  }));
  const darkPaths = bars.filter((b) => b.dark).map((b) => b.href);
  const headerNav = { ...nav, productBar: undefined };
  return (
    <html suppressHydrationWarning dir={meta.dir} lang={meta.htmlLang}>
      <head>
        {/* The page's one manifest link (metadata sets `manifest: null`). Browsers fetch a
            manifest without cookies unless told otherwise; behind Cloudflare Access (previews)
            that request is sent to the login page and fails CORS. Same origin and no Access in
            production, so the credentials mode changes nothing there. */}
        <link crossOrigin="use-credentials" href={manifestPath(locale)} rel="manifest" />
      </head>
      {/* Browser extensions (Grammarly and similar) add attributes to <body> before React
          hydrates; this only silences attribute mismatches on this one element. */}
      <body
        className="min-h-screen bg-background text-foreground antialiased"
        suppressHydrationWarning
      >
        <FontPreload locale={locale} />
        <SiteCopyProvider value={{ locale, settings }}>
          {/* React Aria reads the browser's language, not <html dir>: every control (arrow keys,
              popover side, number format) follows the page's language, not the visitor's browser. */}
          <SliderLocale>
            <Providers>
              <div className="ld-page min-h-screen overflow-x-clip">
                {/* states: the skip link shows only on keyboard focus */}
                <a
                  className="sr-only z-50 rounded-(--radius) bg-accent px-4 py-2 font-semibold text-accent-foreground focus:not-sr-only focus:fixed focus:start-4 focus:top-3 focus:outline-2 focus:outline-offset-2 focus:outline-focus"
                  href="#main"
                >
                  {settings.chrome.skipToContent}
                </a>
                {/* Order of a page: announcement bar, header, hero (PAGE-TYPES section 11). The bar
                    and the header are one sticky stack with one controller; the page's sub-nav pins
                    under it (top-stack.tsx; ui.md, "The landing's top stack"; ACA-2449). */}
                <TopStack>
                  <AnnouncementBar locale={locale} />
                  <LandHeader
                    locale={locale}
                    nav={headerNav}
                    pages={pages}
                    panels={panels}
                    phonePanels={phonePanels}
                  />
                </TopStack>
                {/* Page changes and section links (ui.md 5g.3 "Landing navigation"): before <main>,
                    so the new page is put at its top before the page's own layout effects. */}
                <PageNav />
                <main className="flex-1 focus:outline-none" id="main" tabIndex={-1}>
                  <ProductBar nav={nav} settings={settings} />
                  {/* only the page's own content cross-fades; the header and the bar stay */}
                  <PageTransition>{children}</PageTransition>
                </main>
                {/* a footer link's press comes from the footer: the footer fades out with the
                    old page (ACA-2943; page-nav.tsx PageExit) */}
                <PageExit>
                  <LandFooter
                    darkPaths={darkPaths}
                    locale={locale}
                    nav={headerNav}
                    settings={settings}
                  />
                </PageExit>
                <HelpChat />
                <MotionRuntime />
                <ConsoleNotice locale={meta.htmlLang} />
                <JsonLd data={organizationLd(settings, areaServed)} />
                <JsonLd
                  data={websiteLd({
                    name: SITE_NAME,
                    url: SITE_URL,
                    inLanguage: LOCALE_META[locale].htmlLang,
                    publisherId: organizationId(SITE_URL),
                    // ACA-2482: the website's search page in this language (`/search?q=`).
                    searchUrl: absoluteUrl(localePath(SEARCH_PATH, locale)),
                  })}
                />
                <DraftTools editing={Boolean(editing)} />
              </div>
            </Providers>
          </SliderLocale>
        </SiteCopyProvider>
      </body>
    </html>
  );
}
