"use client";

import { useStaticSearch } from "fumadocs-core/search/client/orama-static";
import Link from "fumadocs-core/link";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import { CHROME, fill } from "@/src/functions/chrome-copy";
import type { HelpCopy } from "@/src/constants/copy.constant";
import { guideVisual } from "@/src/functions/guides.function";
import type { Lang } from "@/src/functions/i18n.function";
import { readSearch, searchHref, type SearchTag } from "@/src/functions/search-filter";
import { groupByProduct } from "@/src/functions/search-groups";
import { SHELL } from "@/src/functions/shell-copy";

import { GuideFrame } from "../guide-frame/guide-frame";
import { ProductMark } from "../brand-illustration/product-mark";
import { SearchEmpty } from "../brand-illustration/search-empty";

/**
 * `/search` (and `/ar/search`, `/ru/search`): the page the in-app help panel opens
 * (`<helpCentreUrl>/<lang>/search`, services/platform/support/src/modules/support/actions/help.action.ts). The same static index as
 * the dialog, the same product filter (ACA-2692; Help canvas v3 HelpSearch): "All products" first,
 * then one pill per product tab with its mark, and the results grouped by product with each
 * group's page count. `?q=` fills the box and `?product=` chooses a tab (only one of this
 * language's tabs counts); the address follows the box and the pills, so a search can be shared.
 */
/** The words the search page needs: plain strings only, so a Server Component can pass them (no functions). */
export type SearchPageCopy = Pick<HelpCopy, "searchPlaceholder" | "searchEmpty">;

export function SearchPage({
  lang,
  copy,
  tags,
}: {
  lang: Lang;
  copy: SearchPageCopy;
  /** The product tabs of `lang`'s menu (lib/catalog.ts `searchTags`). */
  tags: SearchTag[];
}) {
  const words = CHROME[lang].search;
  const [tag, setTag] = useState<string | undefined>();
  const { search, onSearchChange, data, isLoading, error } = useStaticSearch({
    from: "/api/search",
    locale: lang,
    tag,
  });
  const inputId = useId();
  const opened = useRef(false);

  useEffect(() => {
    const asked = readSearch(window.location.search, tags);
    if (asked.product) setTag(asked.product);
    if (asked.q) onSearchChange(asked.q);
    // Only the address the page was opened with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The address follows the box and the pills (after the first render, which read it).
  useEffect(() => {
    if (!opened.current) {
      opened.current = true;
      return;
    }
    const next = searchHref(window.location.pathname, search, tag);
    if (next !== `${window.location.pathname}${window.location.search}`)
      window.history.replaceState(window.history.state, "", next);
  }, [search, tag]);

  // Results carry the article's Markdown; the list shows plain text, and skips component markup.
  const plain = (text: string) =>
    text
      .replace(/<[^>]*>/g, " ")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/(\*\*|__|`)/g, "")
      .replace(/\s+/g, " ")
      .trim();
  const pages = (data?.items ?? [])
    .filter((item) => item.type !== "table")
    .map((item) => ({ ...item, content: plain(item.content) }))
    .filter((item) => item.content !== "");
  const names = useMemo(() => Object.fromEntries(tags.map((t) => [t.value, t.name])), [tags]);
  const { items, heads } = groupByProduct(pages, names);
  // One list per product, headed by its mark, name and page count (`.help-dlg-grp`).
  const groups: { id: string; items: typeof items }[] = [];
  for (const item of items) {
    if (heads.has(item.id) || groups.length === 0) groups.push({ id: item.id, items: [] });
    groups.at(-1)?.items.push(item);
  }
  const chosen = tags.find((t) => t.value === tag);

  return (
    <div className="flex flex-col gap-6">
      <label className="sr-only" htmlFor={inputId}>
        {copy.searchPlaceholder}
      </label>
      <input
        autoFocus
        className="w-full rounded-(--field-radius) border border-(--field-border) bg-(--field-background) px-4 py-3 text-base text-(--field-foreground) placeholder:text-(--field-placeholder) focus-visible:outline-2 focus-visible:outline-fd-ring"
        id={inputId}
        onChange={(e) => onSearchChange(e.target.value)}
        placeholder={copy.searchPlaceholder}
        type="search"
        value={search}
      />
      <div aria-label={words.filters} className="help-tags" role="group">
        <button
          aria-pressed={tag === undefined}
          className="help-pill help-row"
          type="button"
          onClick={() => setTag(undefined)}
        >
          {words.allProducts}
        </button>
        {tags.map((t) => (
          <button
            key={t.value}
            aria-pressed={tag === t.value}
            className="help-pill help-row"
            type="button"
            onClick={() => setTag(t.value)}
          >
            <ProductMark product={t.value} />
            {t.name}
          </button>
        ))}
      </div>
      <div aria-live="polite" className="flex flex-col gap-2">
        {search.trim() === "" ? (
          <p className="text-fd-muted-foreground">{copy.searchEmpty}</p>
        ) : error ? (
          <p className="text-fd-error">{error.message}</p>
        ) : !isLoading && pages.length === 0 ? (
          <SearchEmpty
            contact={SHELL[lang].header.contact}
            product={chosen}
            q={search}
            words={words}
            onSearchAll={() => setTag(undefined)}
          />
        ) : (
          groups.map((group) => {
            const head = heads.get(group.id);
            return (
              <section
                key={group.id}
                aria-label={
                  head ? fill(words.groupLabel, { product: head.name, n: head.count }) : undefined
                }
              >
                {head ? (
                  <div aria-hidden className="help-dlg-grp">
                    <ProductMark product={head.product} />
                    {head.name}
                    <span className="help-dlg-grp-n">{head.count}</span>
                  </div>
                ) : null}
                <ul className="flex flex-col divide-y divide-fd-border rounded-(--radius) border border-fd-border bg-fd-card">
                  {group.items.map((item) =>
                    item.type === "page" ? (
                      <li key={item.id}>
                        {/* A guide leads with its thumbnail and its section (ACA-2351). */}
                        <Link
                          className="help-row help-result flex items-center gap-3 px-3 py-2.5 focus-visible:outline-2 focus-visible:outline-fd-ring"
                          href={item.url}
                        >
                          <GuideFrame
                            kind={guideVisual(item.url).frame}
                            name={guideVisual(item.url).picture}
                            size="thumb"
                          />
                          <span className="flex min-w-0 flex-col">
                            {item.breadcrumbs?.at(-1) ? (
                              <span className="text-xs text-fd-muted-foreground">
                                {item.breadcrumbs.at(-1)}
                              </span>
                            ) : null}
                            <span className="font-semibold text-fd-foreground">{item.content}</span>
                          </span>
                        </Link>
                      </li>
                    ) : (
                      <li key={item.id}>
                        <Link className="help-row help-result-sub" href={item.url}>
                          <span className="text-sm text-fd-muted-foreground">{item.content}</span>
                        </Link>
                      </li>
                    ),
                  )}
                </ul>
              </section>
            );
          })
        )}
      </div>
    </div>
  );
}
