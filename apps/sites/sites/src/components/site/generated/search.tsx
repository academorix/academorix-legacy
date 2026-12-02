import { SITE_SEARCH_LIMITS, cleanSearchQuery, searchTerms } from "@academorix/domain";
import type { Metadata } from "next";

import { SEARCH_PARAM } from "@/src/functions/ld.function";
import { getSiteSearch } from "@/src/functions/search.function";
import { localizeHref } from "@/src/functions/site-url.function";
import { fill, plural, wordsFor } from "@/src/functions/words.function";

import { bookingMetadata, bookingTrail } from "../booking/meta";
import { bookingLocales } from "../booking/model";
import type { SiteCtx } from "../ctx";
import { Ic } from "../icons";
import { SiteNavLink } from "../kit";
import { AcademyShell, generatedCtx } from "../page";
import { SiteButton } from "../site-button";
import type { GeneratedInput, GeneratedPage } from "./types";

/*
 * The site's search page (ACA-2482): `/search`, generated on every redesigned site unless the
 * academy wrote a page of its own there (which always wins). The home page's WebSite JSON-LD names
 * it as the SearchAction's target (`/search?q={search_term_string}`, app/[locale]/[[...path]]).
 *
 * A plain GET form (no script needed): the visitor's words come back as `?q=`, the server asks
 * `GET /sites/search` (lib/search.ts: the host names the academy, the live published pages are
 * read) and draws the result as plain links. No board exists yet (board need, ACA-2482): it is
 * built from the kit's parts only (`st-form`, the one field look, `st-btn`, `a.st-card`,
 * `st-unavail`), every word from the catalogue (`v2.search.*`).
 *
 * States: no query (the form only); one letter (a hint); the search did not answer (the
 * neutral "not available" notice); nothing matched (what to try, the way home); the pages that
 * matched, with how many. Never indexed (a result list is a thin copy of the site's own pages).
 */

/** The search page's path in the document's terms (the language prefix is added per visit). */
export const SEARCH_PATH = "/search";

const ctxOf = (input: GeneratedInput, title: string) =>
  generatedCtx({
    found: input.found,
    path: SEARCH_PATH,
    title: { [input.locale]: title },
    locale: input.locale,
    fallback: input.fallback,
    languages: bookingLocales(input.found.v2),
    live: null,
    now: input.now,
    query: input.query,
  });

/** The visitor's words from the address (`?q=`), as the search reads them. */
const queryOf = (input: GeneratedInput): string => cleanSearchQuery(input.query?.[SEARCH_PARAM]);

/** The answer under the form: one of the page's states. */
async function Results({ ctx, input, query }: { ctx: SiteCtx; input: GeneratedInput; query: string }) {
  const w = ctx.v2.search;
  if (!query) return null;
  if (!searchTerms(query).length)
    return (
      <p className="st-small st-muted" role="status">
        {w.short}
      </p>
    );
  const result = await getSiteSearch({
    host: input.host ?? null,
    query,
    locale: input.locale,
    doc: input.found.v2,
  });
  if (!result)
    return (
      <p className="st-unavail" role="status">
        <Ic name="info" size={18} />
        <span>{w.failed}</span>
      </p>
    );
  if (!result.total)
    return (
      <div className="st-stack">
        <h2 className="st-h3">{fill(w.none, { query }, ctx.locale)}</h2>
        <p className="st-body st-muted">{w.noneBody}</p>
        <div className="st-actions">
          <SiteNavLink
            className="st-btn st-btn-ghost"
            ctx={ctx}
            href={localizeHref("/", ctx.locale, ctx.fallback)}
          >
            {w.home}
          </SiteNavLink>
        </div>
      </div>
    );
  return (
    <div className="st-stack">
      <p className="st-small st-muted" role="status">
        {fill(plural(ctx.locale, w.count, result.total), { query }, ctx.locale)}
      </p>
      <ol aria-label={w.results} className="st-stack">
        {result.hits.map((hit) => (
          <li key={hit.path}>
            <SiteNavLink
              className="st-card"
              ctx={ctx}
              href={localizeHref(hit.path, ctx.locale, ctx.fallback)}
            >
              <span className="st-h4">{hit.title}</span>
              {hit.snippet ? <span className="st-small st-muted">{hit.snippet}</span> : null}
            </SiteNavLink>
          </li>
        ))}
      </ol>
    </div>
  );
}

export const searchPage: GeneratedPage = {
  kind: "search",
  matches: (path) => path === SEARCH_PATH,
  needsLive: false,
  render(input) {
    if (!bookingLocales(input.found.v2).includes(input.locale)) return null;
    const title = wordsFor(input.found.words, input.locale).v2.search.title;
    const ctx = ctxOf(input, title);
    const w = ctx.v2.search;
    const query = queryOf(input);
    return (
      <AcademyShell ctx={ctx} ld={[bookingTrail(input, SEARCH_PATH, title, ctx.labels.home)]}>
        <section aria-labelledby="search-h" className="st-sec">
          <div className="st-wrap st-stack">
            <div className="st-sec-h">
              <h1 className="st-h1" id="search-h">
                {title}
              </h1>
              <p className="st-lead">
                {fill(w.lead, { academy: input.found.academy.name }, ctx.locale)}
              </p>
            </div>
            <form
              action={localizeHref(SEARCH_PATH, ctx.locale, ctx.fallback)}
              className="st-form"
              method="get"
              role="search"
            >
              <label className="field">
                <span>{w.label}</span>
                <input
                  autoComplete="off"
                  className="input"
                  defaultValue={query}
                  enterKeyHint="search"
                  maxLength={SITE_SEARCH_LIMITS.query}
                  name={SEARCH_PARAM}
                  placeholder={w.placeholder}
                  type="search"
                />
              </label>
              <div className="st-actions">
                <SiteButton className="st-btn" type="submit">
                  {w.submit}
                </SiteButton>
              </div>
            </form>
            <Results ctx={ctx} input={input} query={query} />
          </div>
        </section>
      </AcademyShell>
    );
  },
  metadata(input): Metadata | null {
    if (!bookingLocales(input.found.v2).includes(input.locale)) return null;
    const w = wordsFor(input.found.words, input.locale).v2.search;
    return bookingMetadata(input, {
      base: SEARCH_PATH,
      title: w.title,
      description: fill(w.lead, { academy: input.found.academy.name }, input.locale),
      // A result list is never indexed (`real: false` closes it), whatever the address.
      real: false,
      atBase: true,
    });
  },
};
