import { DocsLayout } from "fumadocs-ui/layouts/docs";
import { RootProvider } from "fumadocs-ui/provider/next";
import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import "@/styles/globals.css";

import { Logo } from "@/components/logo";
import { HelpLanguageSelect, HelpLanguageSelectText } from "@/components/language-select";
import HelpSearchDialog from "@/components/search-dialog";
import { HelpThemeSwitch } from "@/components/theme-switch";
import { COPY, UI_TRANSLATIONS } from "@/lib/copy";
import { i18n, isLang, LANG_META, LANGS, langPath } from "@/lib/i18n";
import { LANDING_URL, SITE_URL, STATUS_URL } from "@/lib/site";
import { shareImage } from "@/lib/seo";
import { source } from "@/lib/source";

/** One root layout per language: a static `<html lang dir>`; any other segment is a 404. */
export function generateStaticParams() {
  return LANGS.map((lang) => ({ lang }));
}

export const dynamicParams = false;

type Props = { children: ReactNode; params: Promise<{ lang: string }> };

export async function generateMetadata({ params }: Pick<Props, "params">): Promise<Metadata> {
  const { lang } = await params;
  if (!isLang(lang)) notFound();
  const copy = COPY[lang];
  return {
    metadataBase: new URL(SITE_URL),
    applicationName: `Academorix ${copy.title}`,
    title: { default: `Academorix ${copy.title}`, template: `%s` },
    description: copy.description,
    icons: {
      icon: [
        { url: "/favicon.svg", type: "image/svg+xml" },
        { url: "/favicon.ico", sizes: "any" },
      ],
      apple: "/apple-touch-icon.png",
    },
    formatDetection: { telephone: false, email: false, address: false },
    // A page that sets its own openGraph (lib/seo.ts `pageMetadata`) carries the card itself; this
    // is for the rest, such as the not-found page.
    openGraph: {
      type: "website",
      siteName: `Academorix ${copy.title}`,
      title: `Academorix ${copy.title}`,
      description: copy.description,
      locale: LANG_META[lang].ogLocale,
      images: [shareImage(lang)],
    },
    twitter: {
      card: "summary_large_image",
      title: `Academorix ${copy.title}`,
      description: copy.description,
      images: [{ url: shareImage(lang).url, alt: shareImage(lang).alt }],
    },
  };
}

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fafbf7" },
    { media: "(prefers-color-scheme: dark)", color: "#0c0d0b" },
  ],
};

export default async function LangLayout({ children, params }: Props) {
  const { lang } = await params;
  if (!isLang(lang)) notFound();
  const { dir } = LANG_META[lang];
  const copy = COPY[lang];
  const ui = UI_TRANSLATIONS[lang];
  return (
    <html dir={dir} lang={lang} suppressHydrationWarning>
      <body className="flex min-h-screen flex-col bg-fd-background text-fd-foreground antialiased">
        <RootProvider
          dir={dir}
          i18n={{
            locale: lang,
            defaultLanguage: i18n.defaultLanguage,
            hideLocale: i18n.hideLocale,
            translations: ui,
            locales: LANGS.map((l) => ({ locale: l, name: UI_TRANSLATIONS[l].displayName })),
          }}
          search={{ SearchDialog: HelpSearchDialog }}
          theme={{ attribute: "class", defaultTheme: "system", enableSystem: true }}
        >
          <DocsLayout
            i18n
            links={[
              { text: copy.contact, url: langPath("/troubleshooting/contact-support", lang) },
              { text: copy.status, url: STATUS_URL, external: true },
              { text: copy.landing, url: LANDING_URL, external: true },
            ]}
            nav={{
              title: <Logo label={copy.title} lang={lang} />,
              url: langPath("/", lang),
            }}
            // The theme switch is our own, at full width in the sidebar foot (desktop and drawer):
            // Fumadocs' slot sits in a bordered icon-link row that stayed as an empty box (ACA-2350).
            sidebar={{ footer: <HelpThemeSwitch lang={lang} /> }}
            slots={{
              languageSelect: { root: HelpLanguageSelect, text: HelpLanguageSelectText },
              themeSwitch: false,
            }}
            tree={source.getPageTree(lang)}
          >
            {children}
          </DocsLayout>
        </RootProvider>
      </body>
    </html>
  );
}
