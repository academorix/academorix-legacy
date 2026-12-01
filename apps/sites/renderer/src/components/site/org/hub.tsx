import {
  CITIES,
  type PublicOrgHub,
  type PublicOrgHubAcademy,
  type SiteLocale,
} from "@academorix/domain";
import type { CSSProperties } from "react";

import { v3Colors } from "@/src/functions/color.function";
import { fill, LANGUAGE_NAMES, plural } from "@/src/functions/words.function";
import { httpsUrl, localizeHref, safeColor } from "@/src/functions/site-url.function";

import type { SiteCtx } from "../ctx";
import { ExtLink } from "../ext";
import { SkipLink } from "../frame";
import { SiteNavLink, sportName } from "../kit";
import { SportTag } from "../live/sport";
import { Crest } from "../media";
import { siteList } from "@/src/functions/intl.function";

/*
 * The organisation hub page (canvas SiteOrgHub): the organisation's name in the header with the
 * other language, the intro on the raised band ("Our academies", how many, which sports where),
 * one card per listed academy (its crest in its own colour, branches, towns and ages, its sports,
 * its own address, "Visit the website" and, when its site has one, "Book a free trial"), and the
 * short footer (copyright, the platform's privacy and terms, "Powered by"). Every fact is from the
 * academy's own published site; nothing is stored, sent or measured.
 */

/** A town of the registry in the visited language (ids from the API; an unknown id is dropped). */
const townName = (id: string, locale: SiteLocale): string | null =>
  (() => {
    const c = CITIES.find((x) => x.id === id) as unknown as Record<string, string> | undefined;
    return c ? (c[locale] ?? c.en ?? null) : null;
  })();

/** Sentence case for a list of sport names: the first word capitalised, the rest as words. */
function sportsPhrase(ctx: SiteCtx, keys: readonly string[]): string {
  const names = keys.flatMap((k) => sportName(ctx, k) ?? []);
  if (!names.length) return "";
  const cased =
    ctx.locale === "ar"
      ? names
      : names.map((n, i) => (i === 0 ? n : n.toLocaleLowerCase(ctx.locale)));
  return listOf(ctx).format(cased);
}

/** "A, B and C" in the visited language (British English: no comma before "and", as the board). */
const listOf = (ctx: SiteCtx) => ({
  format: (xs: readonly string[]) =>
    siteList(ctx.locale, xs, { style: "long", type: "conjunction" }),
});

const unique = <T,>(xs: readonly T[]): T[] => [...new Set(xs)];

/** The intro's lead line: sports across towns, then "Each academy runs its own …". */
export function hubLead(ctx: SiteCtx, hub: PublicOrgHub): string {
  const w = ctx.words.org;
  const sports = sportsPhrase(ctx, unique(hub.academies.flatMap((a) => a.sports)));
  const towns = unique(hub.academies.flatMap((a) => a.cities)).flatMap(
    (id) => townName(id, ctx.locale) ?? [],
  );
  const list = listOf(ctx);
  if (sports && towns.length)
    return fill(w.leadSportsCities, { sports, cities: list.format(towns) }, ctx.locale);
  if (sports) return fill(w.leadSports, { sports }, ctx.locale);
  return w.leadOnly;
}

/** The hub's heading: "Three academies, one family of coaches". */
export const hubTitle = (ctx: SiteCtx, hub: PublicOrgHub): string =>
  plural(ctx.locale, ctx.words.org.title, hub.academies.length, ctx.words.org.numberWords);

/** A card's facts line: "3 branches · Dubai and Al Ain · ages 4 to 16" (each part when known). */
export function cardMeta(ctx: SiteCtx, a: PublicOrgHubAcademy): string {
  const w = ctx.words.org;
  const list = listOf(ctx);
  const towns = a.cities.flatMap((id) => townName(id, ctx.locale) ?? []);
  const ages =
    a.minAge != null && a.maxAge != null
      ? fill(w.ages, { min: a.minAge, max: a.maxAge }, ctx.locale)
      : a.minAge != null
        ? fill(w.agesFrom, { min: a.minAge }, ctx.locale)
        : a.maxAge != null
          ? fill(w.agesTo, { max: a.maxAge }, ctx.locale)
          : "";
  return [
    a.branches ? plural(ctx.locale, w.branches, a.branches) : "",
    towns.length ? list.format(towns) : "",
    ages,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** The card's crest in the academy's own colour, with its readable ink. */
function crestStyle(color: string): CSSProperties | undefined {
  const brand = safeColor(color);
  if (!brand) return undefined;
  const ink = v3Colors(brand)?.onBrand;
  return { "--st-crest": brand, ...(ink ? { "--st-crest-ink": ink } : {}) } as CSSProperties;
}

function AcademyCard({ ctx, a, n }: { ctx: SiteCtx; a: PublicOrgHubAcademy; n: number }) {
  const w = ctx.words.org;
  const origin = `https://${a.host}`;
  const meta = cardMeta(ctx, a);
  const id = `org-a-${n}`;
  return (
    <li>
      <article
        aria-labelledby={id}
        className="st-card st-site st-org"
        style={crestStyle(a.brandColor)}
      >
        <div className="row g12">
          <Crest logo={httpsUrl(a.logoUrl)} name={a.name} />
          <span className="col g2">
            <h2 className="st-h3" id={id}>
              {a.name}
            </h2>
            {meta ? <span className="st-meta">{meta}</span> : null}
          </span>
        </div>
        {a.sports.length ? (
          <ul aria-label={ctx.v2.sports} className="row g6 st-org-tags">
            {a.sports.map((k) =>
              sportName(ctx, k) ? (
                <li key={k}>
                  <SportTag ctx={ctx} sportKey={k} />
                </li>
              ) : null,
            )}
          </ul>
        ) : null}
        <span className="mono st-meta" dir="ltr" lang="en">
          {a.host}
        </span>
        <div className="st-card-foot">
          <ExtLink
            className="st-btn st-btn-sm st-btn-ghost"
            href={`${origin}/`}
            label={fill(w.visitOf, { name: a.name }, ctx.locale)}
            rel="noopener"
            v2={ctx.v2}
          >
            {w.visit}
          </ExtLink>
          {a.trialPath ? (
            <ExtLink
              className="st-link"
              href={`${origin}${a.trialPath}`}
              label={fill(w.trialAt, { name: a.name }, ctx.locale)}
              rel="noopener"
              v2={ctx.v2}
            >
              {w.trial}
            </ExtLink>
          ) : null}
        </div>
      </article>
    </li>
  );
}

/** The whole hub page: header, intro, cards, footer. */
export function OrgHubPage({ ctx, hub }: { ctx: SiteCtx; hub: PublicOrgHub }) {
  const w = ctx.words.org;
  const other = ctx.languages.find((l) => l !== ctx.locale) ?? null;
  return (
    <>
      <SkipLink ctx={ctx} />
      <header className="st-head">
        <div className="st-wrap">
          <SiteNavLink
            ctx={ctx}
            aria-label={fill(ctx.frame.homeOf, { name: hub.name }, ctx.locale)}
            className="st-logo"
            href={localizeHref("/", ctx.locale, ctx.fallback)}
          >
            <Crest logo={null} name={hub.name} />
            <b>{hub.name}</b>
          </SiteNavLink>
          {other ? (
            <div className="st-headtools">
              <SiteNavLink
                ctx={ctx}
                className="st-lang"
                href={localizeHref("/", other, ctx.fallback)}
                hrefLang={other}
                lang={other}
              >
                {LANGUAGE_NAMES[other]}
              </SiteNavLink>
            </div>
          ) : null}
        </div>
      </header>
      <main className="st-main" id="content" tabIndex={-1}>
        <section aria-labelledby="org-h" className="st-sec st-sec-alt">
          <div className="st-wrap">
            <div className="st-sec-h">
              <span className="st-eyebrow">{w.eyebrow}</span>
              <h1 className="st-h1" id="org-h">
                {hubTitle(ctx, hub)}
              </h1>
              <p className="st-lead st-muted">{hubLead(ctx, hub)}</p>
            </div>
          </div>
        </section>
        <section aria-labelledby="org-h" className="st-sec st-tight">
          <div className="st-wrap">
            <ul className="st-grid st-c3 st-orgs">
              {hub.academies.map((a, i) => (
                <AcademyCard a={a} ctx={ctx} key={a.host} n={i + 1} />
              ))}
            </ul>
          </div>
        </section>
      </main>
      <footer className="st-foot dark">
        <div className="st-wrap">
          <div className="st-foot-bottom">
            <span>
              {fill(
                ctx.frame.copyright,
                { year: ctx.now.getUTCFullYear(), name: hub.name },
                ctx.locale,
              )}
            </span>
            <nav aria-label={w.policies} className="row g12">
              <ExtLink href={hub.policies.privacy} rel="noopener" v2={ctx.v2}>
                {w.privacy}
              </ExtLink>
              <ExtLink href={hub.policies.terms} rel="noopener" v2={ctx.v2}>
                {w.terms}
              </ExtLink>
            </nav>
            <span className="st-powered" lang="en">
              <span lang={ctx.locale}>{ctx.frame.poweredBy}</span> <b>Academorix</b>
            </span>
          </div>
        </div>
      </footer>
    </>
  );
}
