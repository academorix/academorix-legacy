import { VisualEditing } from "next-sanity/visual-editing";
import type { ReactNode } from "react";

import { Providers } from "@/app/providers";
import { MarketingFooter } from "@/components/marketing/footer";
import { MarketingHeader } from "@/components/marketing/header";
import { HelpChat } from "@/components/marketing/help-chat";
import { JsonLd } from "@/components/marketing/json-ld";
import { DraftModeToolbar } from "@/components/sanity/draft-mode-toolbar";
import { LOCALE_META, type Locale } from "@/lib/i18n/locale";
import { getNavigation, getSiteSettings } from "@/lib/marketing/content";
import { organizationId, websiteLd } from "@/lib/marketing/ld";
import { organizationLd, pricingCountries } from "@/lib/marketing/seo";
import { SITE_NAME, SITE_URL } from "@/lib/marketing/site";
import { visualEditingEnabled } from "@/lib/sanity/fetch";

import { SiteCopyProvider } from "./site-copy";
import { SpotIllustration } from "./spot-illustration";

/**
 * The document for one locale: `<html lang dir>`, fonts, providers and the marketing shell
 * (skip link, header and footer from that locale's navigation document, chrome copy from its
 * `siteSettings`). Each locale's route tree (`app/(en)`, `app/ar`) has its own root layout
 * rendering this.
 */
export async function RootShell({ locale, children }: { locale: Locale; children: ReactNode }) {
  const [nav, settings, editing, areaServed] = await Promise.all([
    getNavigation(locale),
    getSiteSettings(locale),
    visualEditingEnabled(),
    pricingCountries(),
  ]);
  const meta = LOCALE_META[locale];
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
            <div className="flex min-h-screen flex-col overflow-x-clip">
              <a
                className="sr-only z-50 rounded-(--radius) bg-accent px-4 py-2 font-semibold text-accent-foreground focus:not-sr-only focus:fixed focus:start-4 focus:top-3 focus:outline-2 focus:outline-offset-2 focus:outline-focus"
                href="#main"
              >
                {settings.chrome.skipToContent}
              </a>
              <MarketingHeader
                locale={locale}
                nav={nav}
                trustArt={
                  // Drawn here, on the server: the illustration set stays out of the header's
                  // first-load JavaScript (the menu is a client component).
                  <SpotIllustration
                    className="pointer-events-none absolute -end-10 -bottom-8 w-52 opacity-25"
                    name="security"
                  />
                }
              />
              <main className="flex-1 focus:outline-none" id="main" tabIndex={-1}>
                {children}
              </main>
              <MarketingFooter locale={locale} nav={nav} settings={settings} />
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
