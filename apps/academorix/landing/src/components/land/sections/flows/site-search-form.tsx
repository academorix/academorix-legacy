"use client";

/**
 * The search field of the website's search page (`/search`, ACA-2482). A real GET form: the words go
 * to `/search?q=…` and the server draws the result, so it works without JavaScript; HeroUI's search
 * field adds the clear button and the search key on phones. The label is shown (the page's title
 * says what the page is; the label says what the field takes). Every word is the section's.
 */
import { Button, Label, SearchField } from "@heroui/react";

import type { SiteSearchSection } from "@/src/constants/marketing/content";

export function SiteSearchForm({
  action,
  words,
  value = "",
  maxLength,
  autoFocus,
}: {
  /** The search page's address in the page's language (`/search`, `/ar/search`). */
  action: string;
  words: SiteSearchSection["form"];
  /** The words just searched, shown again in the field. */
  value?: string;
  /** Characters the search reads (the rest would be dropped). */
  maxLength: number;
  /** Back from a search with no result: the field is ready for the next words. */
  autoFocus?: boolean;
}) {
  return (
    <form action={action} className="ld-search-form" method="get" role="search">
      <SearchField
        fullWidth
        autoComplete="off"
        className="flex min-w-0 flex-1 flex-col gap-1.5"
        defaultValue={value}
        name="q"
      >
        <Label>{words.label}</Label>
        <SearchField.Group className="h-12">
          <SearchField.SearchIcon />
          <SearchField.Input
            autoFocus={autoFocus}
            className="text-base"
            enterKeyHint="search"
            maxLength={maxLength}
            placeholder={words.placeholder}
          />
          <SearchField.ClearButton />
        </SearchField.Group>
      </SearchField>
      <Button className="ld-search-submit h-(--ld-control-lg)" data-volt="" size="lg" type="submit">
        {words.button}
      </Button>
    </form>
  );
}
