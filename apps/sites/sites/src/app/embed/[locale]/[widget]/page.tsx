import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";

import { EmbedFrame } from "@/src/components/site/widgets/frame";
import { widgetLive } from "@/src/components/site/widgets/data";
import { siteQuery } from "@/src/components/site/ctx";
import {
  embedOptions,
  isEmbedWidget,
  refererOrigin,
  widgetsOn,
} from "@/src/functions/embed.function";
import { currentSite, requestHost } from "@/src/functions/site.function";
import { httpsUrl, localeFor } from "@/src/functions/site-url.function";
import { fill, wordsFor } from "@/src/functions/words.function";

/*
 * One widget frame: `/~embed/<widget>`, optionally after a language prefix, rewritten here by
 * next.config.mjs. The display widgets (timetable, programmes, open day, trial hand-off, branches,
 * fixtures and results) and the two form widgets (registration start, the question form), drawn
 * from the same published document, live data and forms as the site itself. A request
 * a browser makes for anything but a frame (`Sec-Fetch-Dest` present and not `iframe`) is a 404,
 * as is a widget that is off, unknown, or a site that isn't a revamped one.
 */

type Props = {
  params: Promise<{ locale: string; widget: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

async function resolve(params: Props["params"]) {
  if (!widgetsOn(process.env.SITES_WIDGETS)) return null;
  const { locale: segment, widget } = await params;
  if (!isEmbedWidget(widget)) return null;
  const dest = (await headers()).get("sec-fetch-dest");
  if (dest && dest !== "iframe") return null;
  const found = await currentSite();
  if (!found?.v2) return null;
  const asked = localeFor(segment, found.v2.defaultLocale);
  if (!asked) return null;
  const locale = found.v2.locales.includes(asked) ? asked : found.v2.defaultLocale;
  return { found: { ...found, v2: found.v2 }, widget, locale };
}

/** The frame's document title names the widget and the academy (the loader's iframe title too). */
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const r = await resolve(params);
  if (!r) return {};
  const name = r.found.academy.name;
  const title = wordsFor(r.found.words, r.locale).widgets.title[r.widget];
  return { title: `${fill(title, { name }, r.locale)} · ${name}` };
}

export default async function EmbedPage({ params, searchParams }: Props) {
  const r = await resolve(params);
  if (!r) notFound();
  const { found, widget, locale } = r;
  const host = await requestHost();
  const raw = await searchParams;
  return (
    <EmbedFrame
      academy={{
        name: found.academy.name,
        logo: httpsUrl(found.academy.logoUrl),
        primary: found.academy.theme?.primary,
        brandColor: found.academy.brandColor,
        radius: found.academy.theme?.radius,
      }}
      doc={found.v2}
      terms={found.terms}
      words={found.words}
      live={await widgetLive(host)}
      locale={locale}
      now={new Date()}
      options={embedOptions(raw)}
      parent={refererOrigin((await headers()).get("referer"))}
      query={siteQuery(raw)}
      siteAddress={found.primaryHost}
      widget={widget}
    />
  );
}
