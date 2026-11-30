import { sitePage, siteText } from "@academorix/domain";

import {
  DEFAULT_SHARE_IMAGE,
  shareCardColors,
  shareCardText,
  siteOrigin,
} from "@/src/functions/seo.function";
import { currentSite } from "@/src/functions/site.function";
import { httpsUrl, localeFor, safeColor } from "@/src/functions/site-url.function";

import { renderShareCard } from "./card";

/*
 * `/share-image.png?p=<page path>&l=<language>&v=<publish>`: the generated share card of an
 * academy page (SEO-T09), named by every page's og:image / twitter:image when the academy set no
 * share image of its own. The host decides the academy, as for every page; `p` and `l` only pick
 * a published page and language of that academy (an unknown page draws the home card). Nothing
 * here reads a visitor, a cookie or a person.
 */

/** Logo formats Satori draws reliably; anything else is left off the card. */
const LOGO_TYPES = new Set(["image/png", "image/jpeg"]);
const LOGO_MAX_BYTES = 2 * 1024 * 1024;

function base64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/**
 * The academy's logo as a `data:` URI, or null. Fetched here (not by Satori) so a slow, missing,
 * oversized or unsupported logo leaves the card without one instead of breaking it. The address
 * is already `httpsUrl`-checked (never one of our own hosts); redirects are not followed.
 */
async function logoData(url: string | null): Promise<string | null> {
  if (!url) return null;
  try {
    const res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(3000) });
    const type = (res.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
    if (!res.ok || !LOGO_TYPES.has(type)) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (!bytes.byteLength || bytes.byteLength > LOGO_MAX_BYTES) return null;
    return `data:${type};base64,${base64(bytes)}`;
  } catch {
    return null;
  }
}

export async function GET(request: Request): Promise<Response> {
  const found = await currentSite();
  if (!found) return new Response(null, { status: 404 });
  const q = new URL(request.url).searchParams;
  const fallback = found.site.defaultLocale;
  const locale = localeFor(q.get("l") ?? "", fallback) ?? fallback;
  const page = sitePage(found.site, q.get("p") ?? "/");
  const text = shareCardText({
    name: found.academy.name,
    pageTitle: page ? siteText(page.title, locale, fallback) : "",
    home: !page || page.path === "/",
  });
  const colors = shareCardColors(
    safeColor(found.academy.theme?.primary) ?? safeColor(found.academy.brandColor),
  );
  try {
    return renderShareCard(
      {
        rtl: locale === "ar",
        ...text,
        host: found.primaryHost,
        logo: await logoData(httpsUrl(found.academy.logoUrl)),
        ...colors,
      },
      // The address changes with each publish (`v`); an hour covers a name or colour change.
      { "Cache-Control": "public, max-age=3600, s-maxage=3600" },
    );
  } catch {
    // The frame's own fallback picture, never a broken image.
    return Response.redirect(`${siteOrigin(found.primaryHost)}${DEFAULT_SHARE_IMAGE}`, 302);
  }
}
