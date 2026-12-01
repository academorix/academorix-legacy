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
      className="help-row help-hero-search"
      data-help-hero-search
      onClick={() => setOpenSearch(true)}
      type="button"
    >
      <SearchIcon className="help-hero-search-icon" />
      <span className="help-hero-search-hint">{label}</span>
      <span aria-hidden className="help-hero-search-keys">
        {hotKey.map((k, i) => (
          <kbd key={i}>{k.display}</kbd>
        ))}
      </span>
    </button>
  );
}
