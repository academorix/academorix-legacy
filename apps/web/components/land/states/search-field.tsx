"use client";

import { Magnifier } from "@gravity-ui/icons";
import { useEffect, useId, useRef } from "react";

import type { StatesCopy } from "@/lib/marketing/content/schema/site";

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
  const id = useId();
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
      <Magnifier aria-hidden="true" className="st-search-ic" />
      <label className="sr-only" htmlFor={id}>
        {copy.label}
      </label>
      <input
        ref={input}
        autoComplete="off"
        className="st-search-in"
        enterKeyHint="search"
        id={id}
        name="q"
        placeholder={copy.placeholder}
        type="search"
      />
      <kbd aria-hidden="true" className="st-search-key">
        {copy.key}
      </kbd>
      {/* states: screen-reader-only submit, never shown */}
      <button className="sr-only" type="submit">
        {copy.submit}
      </button>
    </form>
  );
}
