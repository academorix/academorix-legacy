import { VisualEditing } from "next-sanity/visual-editing";
import type { ReactNode } from "react";

import { Providers } from "@/app/providers";
import { MarketingFooter } from "@/components/marketing/footer";
import { MarketingHeader } from "@/components/marketing/header";
import { JsonLd } from "@/components/marketing/json-ld";
import { DraftModeToolbar } from "@/components/sanity/draft-mode-toolbar";
import { LOCALE_META, type Locale } from "@/lib/i18n/locale";
import { ui } from "@/lib/i18n/ui";
import { getNavigation } from "@/lib/marketing/content";
import { ORGANIZATION_LD } from "@/lib/marketing/seo";
import { visualEditingEnabled } from "@/lib/sanity/fetch";

import { fontClasses } from "./fonts";

/**
 * The document for one locale: `<html lang dir>`, fonts, providers and the marketing shell
 * (skip link, header and footer from that locale's navigation document). Each locale's route
 * tree (`app/(en)`, `app/ar`) has its own root layout rendering this.
 */
export async function RootShell({ locale, children }: { locale: Locale; children: ReactNode }) {
  const [nav, editing] = await Promise.all([getNavigation(locale), visualEditingEnabled()]);
  const meta = LOCALE_META[locale];
  const t = ui(locale);
  return (
    <html suppressHydrationWarning className={fontClasses(locale)} dir={meta.dir} lang={meta.htmlLang}>
      <body className="min-h-screen bg-background text-foreground antialiased">
        <Providers>
          <div className="flex min-h-screen flex-col overflow-x-clip">
            <a
              className="sr-only z-50 rounded-(--radius) bg-accent px-4 py-2 font-semibold text-accent-foreground focus:not-sr-only focus:fixed focus:start-4 focus:top-3 focus:outline-2 focus:outline-offset-2 focus:outline-focus"
              href="#main"
            >
              {t.skipToContent}
            </a>
            <MarketingHeader locale={locale} nav={nav} />
            <main className="flex-1 focus:outline-none" id="main" tabIndex={-1}>
              {children}
            </main>
            <MarketingFooter locale={locale} nav={nav} />
            <JsonLd data={ORGANIZATION_LD} />
            {editing && (
              <>
                <VisualEditing />
                <DraftModeToolbar />
              </>
            )}
          </div>
        </Providers>
      </body>
    </html>
  );
}
