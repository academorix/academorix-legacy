import { VisualEditing } from "next-sanity/visual-editing";
import type { ReactNode } from "react";

import { Providers } from "@/app/providers";
import { HelpChat } from "@/components/marketing/help-chat";
import { DraftModeToolbar } from "@/components/sanity/draft-mode-toolbar";
import { LOCALE_META, type Locale } from "@/lib/i18n/locale";
import { getNavigation, getSiteSettings } from "@/lib/marketing/content";
import { organizationId, websiteLd } from "@/lib/marketing/ld";
import { organizationLd, pricingCountries } from "@/lib/marketing/seo";
import { SITE_NAME, SITE_URL } from "@/lib/marketing/site";
import { visualEditingEnabled } from "@/lib/sanity/fetch";

import { JsonLd } from "../util/json-ld";
import { SiteCopyProvider } from "../util/site-copy";
import { LandFooter } from "./footer";
import { LandHeader } from "./header";
import { MegaPanel } from "./mega-panel";

/**
 * The document for one locale: `<html lang dir>`, fonts, providers and the site shell (skip link,
 * header and footer from that locale's navigation document, chrome copy from its `siteSettings`).
 * The menus' panels are rendered here, on the server, and handed to the header.
 */
export async function RootShell({ locale, children }: { locale: Locale; children: ReactNode }) {
  const [nav, settings, editing, areaServed] = await Promise.all([
    getNavigation(locale),
    getSiteSettings(locale),
    visualEditingEnabled(),
    pricingCountries(),
  ]);
  const meta = LOCALE_META[locale];
  const panels = Object.fromEntries(
    nav.menus
      .filter((m) => m.groups)
      .map((m) => [m.key, <MegaPanel key={m.key} locale={locale} menu={m} settings={settings} />]),
  );
  return (
    <html suppressHydrationWarning dir={meta.dir} lang={meta.htmlLang}>
      {/* Browser extensions (Grammarly and similar) add attributes to <body> before React
          hydrates; this only silences attribute mismatches on this one element. */}
      <body
        className="min-h-screen bg-background text-foreground antialiased"
        suppressHydrationWarning
      >
        <SiteCopyProvider value={{ locale, settings }}>
          <Providers>
            <div className="ld-page min-h-screen overflow-x-clip">
              {/* states: the skip link shows only on keyboard focus */}
              <a
                className="sr-only z-50 rounded-(--radius) bg-accent px-4 py-2 font-semibold text-accent-foreground focus:not-sr-only focus:fixed focus:start-4 focus:top-3 focus:outline-2 focus:outline-offset-2 focus:outline-focus"
                href="#main"
              >
                {settings.chrome.skipToContent}
              </a>
              <LandHeader locale={locale} nav={nav} panels={panels} />
              <main className="flex-1 focus:outline-none" id="main" tabIndex={-1}>
                {children}
              </main>
              <LandFooter locale={locale} nav={nav} settings={settings} />
              <HelpChat locale={locale} />
              <JsonLd data={organizationLd(settings, areaServed)} />
              <JsonLd
                data={websiteLd({
                  name: SITE_NAME,
                  url: SITE_URL,
                  inLanguage: LOCALE_META[locale].htmlLang,
                  publisherId: organizationId(SITE_URL),
                })}
              />
              {editing && (
                <>
                  <VisualEditing />
                  <DraftModeToolbar />
                </>
              )}
            </div>
          </Providers>
        </SiteCopyProvider>
      </body>
    </html>
  );
}
