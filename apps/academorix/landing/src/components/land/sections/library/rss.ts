/**
 * The changelog as an RSS 2.0 feed (`/resources/changelog/rss`, board LandResourcesChangelog
 * "RSS feed"): every release, newest first, from the same `changelogEntry` documents as the page
 * and the console's What's new panel. The route file is a few lines over this.
 */
import { stegaClean } from "next-sanity";

import {
  isLocale,
  localePath,
  PRERENDERED_LOCALES,
  DEFAULT_LOCALE,
} from "@/src/functions/i18n/locale.function";
import { getPage, libraryPath, type ChangelogEntryDoc } from "@/src/constants/marketing/content";
import { SITE_NAME, absoluteUrl } from "@/src/functions/marketing/site.function";

import { loadCollection } from "./list";

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function changelogRssRoute() {
  return {
    generateStaticParams() {
      return PRERENDERED_LOCALES.map((locale) => ({ locale }));
    },
    async GET(_req: Request, ctx: { params: Promise<{ locale: string }> }): Promise<Response> {
      const { locale: raw } = await ctx.params;
      const locale = isLocale(raw) ? raw : DEFAULT_LOCALE;
      const [docs, hub] = await Promise.all([
        loadCollection("changelog", locale) as Promise<ChangelogEntryDoc[]>,
        getPage("resource", "changelog", locale),
      ]);
      const page = absoluteUrl(localePath("/resources/changelog", locale));
      const title = `${SITE_NAME}: ${stegaClean(hub?.title ?? "Changelog")}`;
      const items = docs
        .map((d) => {
          const link = absoluteUrl(localePath(libraryPath(d), locale));
          return [
            "<item>",
            `<title>${esc(stegaClean(d.title))}</title>`,
            `<link>${esc(link)}</link>`,
            `<guid isPermaLink="false">${esc(`${d.slug}@${d.version}`)}</guid>`,
            `<pubDate>${new Date(`${d.date}T00:00:00Z`).toUTCString()}</pubDate>`,
            `<description>${esc(stegaClean(d.summary))}</description>`,
            "</item>",
          ].join("");
        })
        .join("\n");
      const body = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
<title>${esc(title)}</title>
<link>${esc(page)}</link>
<atom:link href="${esc(absoluteUrl(localePath("/resources/changelog/rss", locale)))}" rel="self" type="application/rss+xml"/>
<description>${esc(stegaClean(hub?.summary ?? ""))}</description>
<language>${locale}</language>
${items}
</channel>
</rss>
`;
      return new Response(body, {
        headers: { "content-type": "application/rss+xml; charset=utf-8" },
      });
    },
  };
}
