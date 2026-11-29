import { DocsLayout } from "fumadocs-ui/layouts/notebook";
import { RootProvider } from "fumadocs-ui/provider/next";
import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import "@/styles/globals.css";

import { HelpFooter } from "@/components/help-footer";
import { HelpHeader } from "@/components/help-header";
import { LineIcon } from "@/components/line-icons";
import { Logo } from "@/components/logo";
import { ProductMark } from "@/components/product-mark";
import HelpSearchDialog from "@/components/search-dialog";
import { SearchStartProvider } from "@/components/search-start";
import { SidebarBanner } from "@/components/sidebar-banner";
import { COPY, UI_TRANSLATIONS } from "@/lib/copy";
import { i18n, isLang, LANG_META, LANGS, langPath, type Lang } from "@/lib/i18n";
import { SHELL } from "@/lib/shell-copy";
import { SITE_URL, STATUS_URL, SUPPORT_URL } from "@/lib/site";
import { shareImage } from "@/lib/seo";
import { startLists } from "@/lib/start-lists";
import { helpFolders, helpTree } from "@/lib/catalog";
import { productOfPath } from "@/lib/help-nav";
import { DEFAULT_THEME } from "@/lib/theme";

/** One root layout per language: a static `<html lang dir>`; any other segment is a 404. */
export function generateStaticParams() {
  return LANGS.map((lang) => ({ lang }));
}

export const dynamicParams = false;

/** The search dialog's product filters: one tag per product folder of `lang`'s menu (its tab name). */
function searchTags(lang: Lang): { name: string; value: string }[] {
  return helpFolders(lang).flatMap((f) =>
    f.path.includes("/") ? [] : [{ name: f.title, value: f.path }],
  );
}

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

// The page runs under the notch and the home indicator (viewport-fit=cover); the header, the
// search sheet and the footer keep clear of them with the safe-area insets (styles/globals.css).
export const viewport: Viewport = {
  viewportFit: "cover",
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
        {/* The search dialog's start lists (nothing typed): roles and Popular. */}
        <SearchStartProvider value={startLists(lang)}>
          <RootProvider
            dir={dir}
            i18n={{
              locale: lang,
              defaultLanguage: i18n.defaultLanguage,
              hideLocale: i18n.hideLocale,
              translations: ui,
              locales: LANGS.map((l) => ({ locale: l, name: UI_TRANSLATIONS[l].displayName })),
            }}
            search={{ SearchDialog: HelpSearchDialog, options: { tags: searchTags(lang) } }}
            theme={{ attribute: "class", defaultTheme: DEFAULT_THEME, enableSystem: true }}
          >
            {/*
             * Fumadocs' notebook layout (Help Centre style v2): nav mode "top" (the bar spans the page)
             * and tab mode "navbar" (one tab per `root: true` product folder,
             * content/docs/<product>/meta.json). The header slot (components/help-header.tsx) draws the
             * two rows: search, the `links` (System status, Contact support on Zoho Desk), Ask the
             * Assistant and the language, then the tab row with the More menu and Developers last.
             * The sidebar lists only the open product's sections under its head (`banner`). Fumadocs'
             * language and theme pickers are off: the language sits in the header and the footer, the
             * theme in the footer only (components/help-footer.tsx, drawn after the layout).
             */}
            <DocsLayout
              containerProps={{ className: "help-layout [--fd-layout-width:100vw]" }}
              links={[
                { text: SHELL[lang].header.status, url: STATUS_URL, external: true },
                { text: copy.contact, url: SUPPORT_URL, icon: <LineIcon name="chat" /> },
              ]}
              nav={{
                mode: "top",
                title: <Logo label={copy.title} lang={lang} />,
                url: langPath("/", lang),
              }}
              sidebar={{ banner: <SidebarBanner />, collapsible: false }}
              slots={{ header: HelpHeader, languageSelect: false, themeSwitch: false }}
              tabMode="navbar"
              tabs={{
                // Every product folder is a tab (the phone drawer's product list too); the header puts
                // each in the tab row or the More menu (lib/help-nav.ts). The mark is the product's.
                transform: (option, node) => {
                  const product = productOfPath(option.url) ?? "";
                  return { ...option, title: node.name, icon: <ProductMark product={product} /> };
                },
              }}
              tree={helpTree(lang)}
            >
              {children}
            </DocsLayout>
            <HelpFooter lang={lang} />
          </RootProvider>
        </SearchStartProvider>
      </body>
    </html>
  );
}
