"use client";

import { useSearchContext } from "fumadocs-ui/contexts/search";

import { SearchIcon } from "../icons/icons";

/**
 * The home page's search field (ACA-2351): the field look at 48 px, the full width of the hero on
 * a phone. It opens the same search dialog as the menu's search and Ctrl K; its key caps show the
 * shortcut (ui.md "Keyboard keys": search may show them).
 */
export function HeroSearch({ label }: { label: string }) {
  const { enabled, hotKey, setOpenSearch } = useSearchContext();
  if (!enabled) return null;
  return (
    <button
      className="help-row flex h-12 w-full max-w-[32rem] items-center gap-2.5 rounded-[4px] bg-(--field-background) ps-3.5 pe-2 text-start text-base text-fd-muted-foreground shadow-[inset_0_0_0_1px_var(--field-border)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--focus)"
      data-help-hero-search
      onClick={() => setOpenSearch(true)}
      type="button"
    >
      <SearchIcon className="size-4 shrink-0" />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <span aria-hidden className="hidden gap-0.5 sm:inline-flex">
        {hotKey.map((k, i) => (
          <kbd
            className="rounded-[4px] border border-fd-border bg-fd-background px-1.5 text-xs"
            key={i}
          >
            {k.display}
          </kbd>
        ))}
      </span>
    </button>
  );
}
