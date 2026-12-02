/**
 * `siteSearch` — the website's search page (`/search`, ACA-2482), the target of the WebSite
 * SearchAction (`websiteLd`, components/land/shell/root-shell.tsx). No board exists yet (a board
 * need of ACA-2482): it is built from the kit and ui.md's patterns only, in one 720 px column: the
 * title and line, the search field, then one of the states below. Every word is the section's
 * (content model); the page fills `{query}` and `{count}` and prints the pages' own titles and
 * words as plain text (React escapes them).
 *
 * States: no words yet (the form only); one letter (a quiet hint); nothing matched (a mark, the
 * words searched, what to try and the way home); the pages that matched, with how many (a status
 * a screen reader hears once). The route (`components/land/routes/search-route.tsx`) reads `?q=`
 * and searches the site's documents (`src/functions/marketing/search.function.ts`); registered in the page builder it
 * draws the form on its own (`SiteSearchSection`).
 */
import { Magnifier } from "@gravity-ui/icons";
import { SITE_SEARCH_LIMITS } from "@academorix/domain";

import { localePath, type Locale } from "@/src/functions/i18n/locale.function";
import type { SiteSearchSection as SiteSearchContent } from "@/src/constants/marketing/content";
import { fill } from "@/src/constants/marketing/copy.constant";
import { SEARCH_PATH, type WebSearchResult } from "@/src/functions/marketing/search.function";

import { Eyebrow, Title } from "../../kit/base";
import { Cta } from "../../kit/cta";
import { SiteLink } from "../../kit/link";
import type { SectionProps } from "../types";
import { SiteSearchForm } from "./site-search-form";

/** What the page is showing. The route builds it from `?q=`. */
export type SiteSearchView =
  | { kind: "form" }
  | { kind: "short"; query: string }
  | { kind: "result"; result: WebSearchResult };

export function SiteSearch({
  section,
  locale,
  view,
}: {
  section: SiteSearchContent;
  locale: Locale;
  view: SiteSearchView;
}) {
  const id = `${section.anchor ?? section._key}-title`;
  const action = localePath(SEARCH_PATH, locale);
  const query =
    view.kind === "short" ? view.query : view.kind === "result" ? view.result.query : "";
  const empty = view.kind === "result" && view.result.total === 0;

  return (
    <section aria-labelledby={id} className="ld-search" id={section.anchor}>
      <div className="ld-search-col">
        {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
        <div className="flex flex-col gap-2">
          <Title as="h1" className="ld-flow-t" id={id} size="h1">
            {section.title ?? ""}
          </Title>
          {section.lede ? <p className="ld-lead text-muted">{section.lede}</p> : null}
        </div>
        <SiteSearchForm
          action={action}
          autoFocus={empty || view.kind === "short"}
          maxLength={SITE_SEARCH_LIMITS.query}
          value={query}
          words={section.form}
        />
        {view.kind === "short" ? (
          <p className="ld-small text-muted" role="status">
            {section.short}
          </p>
        ) : null}
        {view.kind === "result" && empty ? (
          <div className="ld-search-none">
            <span aria-hidden="true" className="ld-search-mark">
              <Magnifier />
            </span>
            <div className="flex flex-col gap-2" role="status">
              <h2 className="ld-h3">{fill(section.none.title, { query })}</h2>
              <p className="ld-body text-muted">{section.none.line}</p>
            </div>
            <Cta href={section.home.href} variant="secondary">
              {section.home.label}
            </Cta>
          </div>
        ) : null}
        {view.kind === "result" && !empty ? (
          <div className="flex w-full flex-col gap-4">
            <p className="ld-small text-muted" role="status">
              {fill(section.count, { query, count: view.result.total })}
            </p>
            <ol aria-label={section.results} className="ld-search-hits">
              {view.result.hits.map((hit) => (
                <li key={hit.path} className="ld-search-hit">
                  <h2 className="ld-h4">
                    <SiteLink className="ld-search-link" href={localePath(hit.path, locale)}>
                      {hit.title}
                    </SiteLink>
                  </h2>
                  {hit.snippet ? <p className="ld-small text-muted">{hit.snippet}</p> : null}
                  <span className="ld-search-path" dir="ltr">
                    {localePath(hit.path, locale)}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        ) : null}
      </div>
    </section>
  );
}

/** The page builder's entry: the form, with no words yet (`/search`). */
export function SiteSearchSection({ section, site }: SectionProps<SiteSearchContent>) {
  return <SiteSearch locale={site.locale} section={section} view={{ kind: "form" }} />;
}
