import { type SiteLiveItem, type SiteText } from "@academorix/domain";
import type { Metadata } from "next";
import type { ReactNode } from "react";

import {
  generatedAlternates,
  generatedItem,
  generatedKey,
  generatedLocales,
  generatedPath,
  generatedUrl,
  type GeneratedItem,
  type GeneratedLiveKind,
} from "@/src/functions/generated-pages.function";
import { breadcrumbLd, organizationId } from "@/src/functions/ld.function";
import { ogLocale, shareCardUrl, shareImage, siteOrigin } from "@/src/functions/seo.function";
import { siteIndexable } from "@/src/functions/site.function";
import { httpsUrl } from "@/src/functions/site-url.function";
import type { V2Labels } from "@/src/functions/words.function";
import { tx } from "@/src/functions/v2-view.function";

import type { SiteCtx } from "../ctx";
import type { GeneratedInput } from "../generated/types";
import { Ic } from "../icons";
import { hrefIn, SiteNavLink } from "../kit";
import { AcademyShell, generatedCtx } from "../page";
import { words } from "./links";
import { siteMoney } from "@/src/functions/intl.function";

/*
 * What the generated branch and programme pages share (decision G): finding the item by the key
 * in the path (any key the live data does not hold, or a language the site does not publish, is
 * a 404), the frame with the visited language, the breadcrumb (home, the page that lists the item,
 * the item) as links and as JSON-LD, and the page's metadata on the primary host. Indexed only
 * where the site is: production, and not marked "don't index".
 */

/** The item a generated path names, or null. */
export function resolveLive(input: GeneratedInput, kind: GeneratedLiveKind): GeneratedItem | null {
  const doc = input.found.v2;
  const key = generatedKey(input.path, kind);
  if (!key || !doc.locales.includes(input.locale)) return null;
  return generatedItem(doc, input.live, kind, key);
}

/** A fee as words: "AED 450.00 a month", "Free". */
export function feeText(ctx: SiteCtx, fee: SiteLiveItem["fee"]): string | null {
  if (!fee) return null;
  if (fee.amountMinor === 0) return words(ctx).priceFree;
  const cadence = fee.cadence ? ctx.v2.cadence[fee.cadence as keyof V2Labels["cadence"]] : "";
  return `${siteMoney({ amountMinor: fee.amountMinor, currency: fee.currency })}${cadence ? ` ${cadence}` : ""}`;
}

interface Trail {
  home: { name: string; href: string; path: string };
  parent: { name: string; href: string; path: string } | null;
}

function trail(ctx: SiteCtx, hit: GeneratedItem): Trail {
  const home = ctx.doc.pages.find((p) => p.path === "/");
  return {
    home: {
      name: (home && tx(home.title, ctx.locale, ctx.fallback)) || ctx.labels.home,
      href: hrefIn(ctx, "/"),
      path: "/",
    },
    parent:
      hit.page.path === "/"
        ? null
        : {
            name: tx(hit.page.title, ctx.locale, ctx.fallback),
            href: hrefIn(ctx, hit.page.path),
            path: hit.page.path,
          },
  };
}

/** The visible breadcrumb. */
export function Crumbs({ ctx, hit }: { ctx: SiteCtx; hit: GeneratedItem }) {
  const tr = trail(ctx, hit);
  return (
    <nav aria-label={words(ctx).breadcrumb} className="st-crumbs">
      <SiteNavLink ctx={ctx} href={tr.home.href}>
        {tr.home.name}
      </SiteNavLink>
      <Ic name="chevronEnd" size={14} />
      {tr.parent ? (
        <>
          <SiteNavLink ctx={ctx} href={tr.parent.href}>
            {tr.parent.name}
          </SiteNavLink>
          <Ic name="chevronEnd" size={14} />
        </>
      ) : null}
      <span aria-current="page">{tx(hit.item.label, ctx.locale, ctx.fallback)}</span>
    </nav>
  );
}

/** The frame of a generated page, with its breadcrumb and any JSON-LD of its own. */
export function LivePage({
  input,
  hit,
  kind,
  ld,
  children,
}: {
  input: GeneratedInput;
  hit: GeneratedItem;
  kind: GeneratedLiveKind;
  ld: (ctx: SiteCtx, org: { id: string; name: string; url: string }) => object[];
  children: (ctx: SiteCtx) => ReactNode;
}) {
  const doc = input.found.v2;
  const path = generatedPath(kind, hit.key);
  const ctx = generatedCtx({
    found: input.found,
    path,
    title: hit.item.label,
    locale: input.locale,
    fallback: input.fallback,
    languages: generatedLocales(doc),
    live: input.live,
    now: input.now,
    query: input.query,
  });
  const origin = siteOrigin(input.found.primaryHost);
  const abs = (p: string) => generatedUrl(origin, doc, p, input.locale);
  const tr = trail(ctx, hit);
  const crumbs = [
    { name: tr.home.name, url: abs("/") },
    ...(tr.parent ? [{ name: tr.parent.name, url: abs(tr.parent.path) }] : []),
    { name: tx(hit.item.label, ctx.locale, ctx.fallback), url: abs(path) },
  ];
  const org = { id: organizationId(origin), name: input.found.academy.name, url: `${origin}/` };
  return (
    <AcademyShell ctx={ctx} ld={[breadcrumbLd(crumbs), ...ld(ctx, org)]}>
      {children(ctx)}
    </AcademyShell>
  );
}

/** Title, description, robots, canonical and hreflang of a generated page. */
export function liveMetadata(
  input: GeneratedInput,
  hit: GeneratedItem,
  kind: GeneratedLiveKind,
  description: SiteText | string | null,
): Metadata {
  const { found, locale, fallback } = input;
  const doc = found.v2;
  const origin = siteOrigin(found.primaryHost);
  const path = generatedPath(kind, hit.key);
  const url = generatedUrl(origin, doc, path, locale);
  const title = `${tx(hit.item.label, locale, fallback)} · ${found.academy.name}`;
  const about =
    (typeof description === "string" ? description : tx(description, locale, fallback)) ||
    undefined;
  const image = shareImage({
    ogImageKey: doc.seo.ogImageKey,
    ogImage: httpsUrl(doc.seo.ogImage),
    generated: shareCardUrl({ origin, path, locale, publishedAt: found.publishedAt }),
    origin,
  });
  return {
    metadataBase: new URL(origin),
    title,
    description: about,
    robots: doc.seo.noIndex || !siteIndexable() ? { index: false, follow: false } : undefined,
    alternates: { canonical: url, languages: generatedAlternates(origin, doc, path) },
    openGraph: {
      type: "website",
      title,
      description: about,
      siteName: found.academy.name,
      locale: ogLocale(locale, found.academy.country),
      alternateLocale: generatedLocales(doc)
        .filter((l) => l !== locale)
        .map((l) => ogLocale(l, found.academy.country)),
      url,
      images: [{ url: image.url, width: image.width, height: image.height }],
    },
    twitter: { card: image.card, title, description: about, images: [image.url] },
  };
}
