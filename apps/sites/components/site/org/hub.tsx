import {
  CITIES,
  type PublicOrgHub,
  type PublicOrgHubAcademy,
  type SiteLocale,
} from "@academorix/domain";
import type { CSSProperties } from "react";

import { brandColors } from "@/lib/color";
import { LANGUAGE_NAMES } from "@/lib/labels";
import { fill } from "@/lib/strings/frame";
import { ORG, plural } from "@/lib/strings/org";
import { httpsUrl, localizeHref, safeColor } from "@/lib/site-url";

import type { SiteCtx } from "../ctx";
import { SkipLink } from "../frame";
import { Ic } from "../icons";
import { sportName } from "../kit";
import { SportTag } from "../live/sport";
import { Crest } from "../media";
import { intl } from "@/lib/intl";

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
  CITIES.find((c) => c.id === id)?.[locale] ?? null;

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
const listOf = (ctx: SiteCtx) =>
  new Intl.ListFormat(intl(ctx.locale) === "en" ? "en-GB" : ctx.locale, {
    style: "long",
    type: "conjunction",
  });

const unique = <T,>(xs: readonly T[]): T[] => [...new Set(xs)];

/** The intro's lead line: sports across towns, then "Each academy runs its own …". */
export function hubLead(ctx: SiteCtx, hub: PublicOrgHub): string {
  const w = ORG[ctx.locale];
  const sports = sportsPhrase(ctx, unique(hub.academies.flatMap((a) => a.sports)));
  const towns = unique(hub.academies.flatMap((a) => a.cities)).flatMap(
    (id) => townName(id, ctx.locale) ?? [],
  );
  const list = listOf(ctx);
  if (sports && towns.length)
    return fill(w.leadSportsCities, { sports, cities: list.format(towns) });
  if (sports) return fill(w.leadSports, { sports });
  return w.leadOnly;
}

/** The hub's heading: "Three academies, one family of coaches". */
export const hubTitle = (ctx: SiteCtx, hub: PublicOrgHub): string =>
  plural(ctx.locale, ORG[ctx.locale].title, hub.academies.length, ORG[ctx.locale].numberWords);

/** A card's facts line: "3 branches · Dubai and Al Ain · ages 4 to 16" (each part when known). */
export function cardMeta(ctx: SiteCtx, a: PublicOrgHubAcademy): string {
  const w = ORG[ctx.locale];
  const list = listOf(ctx);
  const towns = a.cities.flatMap((id) => townName(id, ctx.locale) ?? []);
  const ages =
    a.minAge != null && a.maxAge != null
      ? fill(w.ages, { min: a.minAge, max: a.maxAge })
      : a.minAge != null
        ? fill(w.agesFrom, { min: a.minAge })
        : a.maxAge != null
          ? fill(w.agesTo, { max: a.maxAge })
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
  const ink = brandColors(brand)?.onBrand;
  return { "--st-crest": brand, ...(ink ? { "--st-crest-ink": ink } : {}) } as CSSProperties;
}

function AcademyCard({ ctx, a, n }: { ctx: SiteCtx; a: PublicOrgHubAcademy; n: number }) {
  const w = ORG[ctx.locale];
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
          <a
            aria-label={fill(w.visitOf, { name: a.name })}
            className="st-btn st-btn-sm st-btn-ghost"
            href={`${origin}/`}
          >
            {w.visit}
          </a>
          {a.trialPath ? (
            <a
              aria-label={fill(w.trialAt, { name: a.name })}
              className="st-link"
              href={`${origin}${a.trialPath}`}
            >
              {w.trial}
              <Ic name="arrow" size={16} />
            </a>
          ) : null}
        </div>
      </article>
    </li>
  );
}

/** The whole hub page: header, intro, cards, footer. */
export function OrgHubPage({ ctx, hub }: { ctx: SiteCtx; hub: PublicOrgHub }) {
  const w = ORG[ctx.locale];
  const other = ctx.languages.find((l) => l !== ctx.locale) ?? null;
  return (
    <>
      <SkipLink ctx={ctx} />
      <header className="st-head">
        <div className="st-wrap">
          <a
            aria-label={fill(ctx.frame.homeOf, { name: hub.name })}
            className="st-logo"
            href={localizeHref("/", ctx.locale, ctx.fallback)}
          >
            <Crest logo={null} name={hub.name} />
            <b>{hub.name}</b>
          </a>
          {other ? (
            <div className="st-headtools">
              <a
                className="st-lang"
                href={localizeHref("/", other, ctx.fallback)}
                hrefLang={other}
                lang={other}
              >
                {LANGUAGE_NAMES[other]}
              </a>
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
              {fill(ctx.frame.copyright, { year: ctx.now.getUTCFullYear(), name: hub.name })}
            </span>
            <nav aria-label={w.policies} className="row g12">
              <a href={hub.policies.privacy}>{w.privacy}</a>
              <a href={hub.policies.terms}>{w.terms}</a>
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
