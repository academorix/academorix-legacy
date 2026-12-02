/**
 * The words of the widgets loader (`/embed/v1/words?lang=en|ar|ru`, version 1.1.0 of
 * `/embed/v1/loader.js`): its buttons and the panel that says why a frame did not open, in the
 * language asked for (default: this academy site's own), read from the site's word catalogue like
 * every other word of the site; none of them is in the loader itself. A public answer with no
 * cookie and no data about anyone: any page may read it (`Access-Control-Allow-Origin: *`), a
 * browser may keep it for five minutes. Off (a 404) unless SITES_WIDGETS=on, like the frames.
 */
import type { NextRequest } from "next/server";

import { widgetsOn } from "@/src/functions/embed.function";
import { currentSite } from "@/src/functions/site.function";
import { localeFor } from "@/src/functions/site-url.function";
import { wordsFor } from "@/src/functions/words.function";

export const dynamic = "force-dynamic";

const COMMON = { "X-Robots-Tag": "noindex, nofollow", "Access-Control-Allow-Origin": "*" };

export async function GET(req: NextRequest): Promise<Response> {
  const miss = () =>
    new Response(null, { status: 404, headers: { ...COMMON, "Cache-Control": "no-store" } });
  if (!widgetsOn(process.env.SITES_WIDGETS)) return miss();
  const found = await currentSite();
  if (!found?.v2) return miss();
  const asked = new URL(req.url).searchParams.get("lang");
  const locale = (asked && localeFor(asked, found.v2.defaultLocale)) || found.v2.defaultLocale;
  const words = wordsFor(found.words, locale).widgets.loader;
  if (!words) return miss();
  return new Response(JSON.stringify(words), {
    headers: {
      ...COMMON,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=300",
    },
  });
}
