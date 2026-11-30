"use client";

import { Kbd, Label, SearchField } from "@heroui/react";
import { useEffect, useRef } from "react";

import type { StatesCopy } from "@/src/constants/marketing/content/schema/site.constant";

/**
 * The error pages' search (board LandErrorPages): a real GET form, so it works without JavaScript.
 * The one key printed in the field focuses it from anywhere on the page that is not already a
 * field. The words and the address it goes to come from `states.search`.
 */
export function StateSearch({
  copy,
  action,
}: {
  copy: StatesCopy["search"];
  /** The form's address, already in the page's language. */
  action: string;
}) {
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const key = copy.key;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== key || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(input|textarea|select)$/i.test(t.tagName))) return;
      e.preventDefault();
      input.current?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [copy.key]);

  return (
    <form action={action} className="st-search" method="get" role="search">
      <SearchField fullWidth autoComplete="off" name="q">
        <Label className="sr-only">{copy.label}</Label>
        <SearchField.Group className="h-12">
          <SearchField.SearchIcon />
          <SearchField.Input
            ref={input}
            className="text-base"
            enterKeyHint="search"
            placeholder={copy.placeholder}
          />
          <SearchField.ClearButton />
          <Kbd aria-hidden="true" className="me-2">
            {copy.key}
          </Kbd>
        </SearchField.Group>
      </SearchField>
      {/* states: screen-reader-only submit, never shown */}
      <button className="sr-only" type="submit">
        {copy.submit}
      </button>
    </form>
  );
}
