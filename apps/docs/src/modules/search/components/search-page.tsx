// Academorix file contract:
// Purpose: The search results page of the help centre.
// Boundary: what search-page declares and nothing the rest of the search module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
"use client";

import { useStaticSearch } from "fumadocs-core/search/client/orama-static";
import Link from "fumadocs-core/link";
import { useEffect, useId } from "react";

import type { HelpCopy } from "@/src/modules/site/functions/copy.function";
import type { Lang } from "@/src/modules/site/functions/i18n.function";

/**
 * `/search` (and `/ar/search`, `/ru/search`): the page the in-app help panel opens
 * (`<helpCentreUrl>/<lang>/search`, services/platform/support/help.ts). The same static index as
 * the dialog; `?q=` fills the box.
 */
export function SearchPage({ lang, copy }: { lang: Lang; copy: HelpCopy }) {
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
        className="w-full rounded-(--field-radius) border border-fd-border bg-fd-card px-4 py-3 text-base text-fd-foreground placeholder:text-fd-muted-foreground focus-visible:outline-2 focus-visible:outline-fd-ring"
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
            {pages.map((item) => (
              <li key={item.id}>
                <Link
                  className="block px-4 py-3 hover:bg-fd-accent focus-visible:outline-2 focus-visible:outline-fd-ring"
                  href={item.url}
                >
                  <span
                    className={
                      item.type === "page"
                        ? "font-semibold text-fd-foreground"
                        : "text-sm text-fd-muted-foreground"
                    }
                  >
                    {item.content}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
