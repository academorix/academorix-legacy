"use client";

import { useStaticSearch } from "fumadocs-core/search/client/orama-static";
import Link from "fumadocs-core/link";
import { useEffect, useId } from "react";

import type { HelpCopy } from "@/src/constants/copy.constant";
import { guideVisual } from "@/src/functions/guides.function";
import type { Lang } from "@/src/functions/i18n.function";

import { GuideFrame } from "../guide-frame/guide-frame";

/**
 * `/search` (and `/ar/search`, `/ru/search`): the page the in-app help panel opens
 * (`<helpCentreUrl>/<lang>/search`, services/platform/support/src/modules/support/actions/help.action.ts). The same static index as
 * the dialog; `?q=` fills the box.
 */
/** The words the search page needs: plain strings only, so a Server Component can pass them (no functions). */
export type SearchPageCopy = Pick<
  HelpCopy,
  "searchPlaceholder" | "searchEmpty" | "searchNoResults"
>;

export function SearchPage({ lang, copy }: { lang: Lang; copy: SearchPageCopy }) {
  const { search, onSearchChange, data, isLoading, error } = useStaticSearch({
    from: "/api/search",
    locale: lang,
  });
  const inputId = useId();

  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("q");
    if (q) onSearchChange(q);
    // Only the address the page was opened with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
      <div aria-live="polite" className="flex flex-col gap-2">
        {search.trim() === "" ? (
          <p className="text-fd-muted-foreground">{copy.searchEmpty}</p>
        ) : error ? (
          <p className="text-fd-error">{error.message}</p>
        ) : !isLoading && pages.length === 0 ? (
          <p className="text-fd-muted-foreground">{copy.searchNoResults}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-fd-border rounded-(--radius) border border-fd-border bg-fd-card">
            {pages.map((item) =>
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
                  <Link
                    className="help-row block py-2.5 ps-[7.5rem] pe-4 focus-visible:outline-2 focus-visible:outline-fd-ring"
                    href={item.url}
                  >
                    <span className="text-sm text-fd-muted-foreground">{item.content}</span>
                  </Link>
                </li>
              ),
            )}
          </ul>
        )}
      </div>
    </div>
  );
}
