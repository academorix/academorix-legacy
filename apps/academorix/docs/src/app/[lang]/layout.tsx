import { ChunkReloadBoundary, ChunkReloadGuard } from "@academorix/chunk-reload/react";
import { DocsLayout } from "fumadocs-ui/layouts/docs";
import { RootProvider } from "fumadocs-ui/provider/next";
import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import "@/src/styles/globals.css";

import { AssistantButton } from "@/src/components/brand-illustration/assistant-button";
import { ConsoleNotice } from "@/src/components/brand-illustration/console-notice";
import { Logo } from "@/src/components/logo/logo";
import { SidebarFoot } from "@/src/components/preferences/preferences";
import HelpSearchDialog from "@/src/components/search-dialog/search-dialog";
import { COPY, UI_TRANSLATIONS } from "@/src/constants/copy.constant";
import { i18n, isLang, LANG_META, LANGS, langPath } from "@/src/functions/i18n.function";
import { LANDING_URL, SITE_URL, STATUS_URL } from "@/src/functions/site.function";
import { shareImage } from "@/src/functions/seo.function";
import { helpTree } from "@/src/constants/catalog.constant";
import { DEFAULT_THEME } from "@/src/functions/theme.function";

/** One root layout per language: a static `<html lang dir>`; any other segment is a 404. */
export function generateStaticParams() {
  return LANGS.map((lang) => ({ lang }));
}

export const dynamicParams = false;

/**
 * The page grid: the sidebar starts at the reading edge (no empty gutter beside it), then the
 * article column (at most 72 rem) and the table of contents; the room left over is on the far side.
 */
const LAYOUT_GRID = `"sidebar sidebar header toc toc"
"sidebar sidebar toc-popover toc toc"
"sidebar sidebar tabs toc toc"
"sidebar sidebar main toc toc" 1fr / 0px var(--fd-sidebar-col) minmax(0, 72rem) var(--fd-toc-width) minmax(0, 1fr)`;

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
    // A page that sets its own openGraph (src/functions/seo.function.ts `pageMetadata`) carries the card itself; this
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
      {/* Browser extensions (Grammarly …) add attributes to <body> before React loads. */}
      <body
        className="flex min-h-screen flex-col bg-fd-background text-fd-foreground antialiased"
        suppressHydrationWarning
      >
        <ChunkReloadGuard />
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
          theme={{ attribute: "class", defaultTheme: DEFAULT_THEME, enableSystem: true }}
        >
          <DocsLayout
            containerProps={{ style: { gridTemplate: LAYOUT_GRID } }}
            links={[
              // "Ask the Assistant" (ACA-2732): renders nothing unless the backend has it on.
              { type: "custom", children: <AssistantButton lang={lang} /> },
              { text: copy.contact, url: langPath("/troubleshooting/contact-support", lang) },
              { text: copy.status, url: STATUS_URL, external: true },
              { text: copy.landing, url: LANDING_URL, external: true },
            ]}
            nav={{
              title: <Logo label={copy.title} lang={lang} />,
              url: langPath("/", lang),
            }}
            // Our own switchers sit in the sidebar foot, desktop and phone drawer alike: the language
            // list (LANGUAGE-SWITCHER-SPEC.md) in the site's field look, then the Light / Dark / System
            // segment. Fumadocs' pickers are off: their bordered icon row stayed an empty box (ACA-2350).
            sidebar={{ footer: <SidebarFoot lang={lang} /> }}
            slots={{ languageSelect: false, themeSwitch: false }}
            tree={helpTree(lang)}
          >
            <ChunkReloadBoundary>{children}</ChunkReloadBoundary>
          </DocsLayout>
        </RootProvider>
        <ConsoleNotice locale={lang} />
      </body>
    </html>
  );
}
