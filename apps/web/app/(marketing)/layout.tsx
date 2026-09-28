import type { Metadata } from "next";
import { VisualEditing } from "next-sanity/visual-editing";
import type { ReactNode } from "react";

import { MarketingFooter } from "@/components/marketing/footer";
import { MarketingHeader } from "@/components/marketing/header";
import { JsonLd } from "@/components/marketing/json-ld";
import { DraftModeToolbar } from "@/components/sanity/draft-mode-toolbar";
import { getNavigation, getSiteSettings } from "@/lib/marketing/content";
import { ORGANIZATION_LD, shareImage } from "@/lib/marketing/seo";
import { SITE_URL } from "@/lib/marketing/site";
import { visualEditingEnabled } from "@/lib/sanity/fetch";

/** Site-wide defaults from `siteSettings`; each page's own SEO overrides them. */
export async function generateMetadata(): Promise<Metadata> {
  const settings = await getSiteSettings();
  const image = shareImage(settings.ogImage);
  return {
    metadataBase: new URL(SITE_URL),
    description: settings.description,
    openGraph: image ? { images: [image] } : undefined,
  };
}

/** Marketing shell: skip link, sticky header (from the navigation document), page, footer. */
export default async function MarketingLayout({ children }: { children: ReactNode }) {
  const [nav, editing] = await Promise.all([getNavigation(), visualEditingEnabled()]);
  return (
    <div className="flex min-h-screen flex-col overflow-x-clip">
      <a
        className="sr-only z-50 rounded-(--radius) bg-accent px-4 py-2 font-semibold text-accent-foreground focus:not-sr-only focus:fixed focus:start-4 focus:top-3 focus:outline-2 focus:outline-offset-2 focus:outline-focus"
        href="#main"
      >
        Skip to content
      </a>
      <MarketingHeader nav={nav} />
      <main className="flex-1 focus:outline-none" id="main" tabIndex={-1}>
        {children}
      </main>
      <MarketingFooter nav={nav} />
      <JsonLd data={ORGANIZATION_LD} />
      {editing && (
        <>
          <VisualEditing />
          <DraftModeToolbar />
        </>
      )}
    </div>
  );
}
