/*
 * What the Assistant's opener and its "Looking at" chip say (apps/academorix/docs/src/internal/standards/ui.md, "The Assistant's
 * fixed places"): the page's name, or the record the page registered, and nothing on a page the
 * context sanitizer closes. Pure, so the rules are tested without a browser.
 */

/** The path alone ("/people/athletes"), as the context registry keeps it. */
export const pathOf = (pathname: string): string => pathname.split(/[?#]/)[0] || "/";

/**
 * The route the Assistant may name, or null. The sanitizer (`sanitizeAssistantContext` in
 * `@academorix/api`) swaps a closed route (medical, safeguarding, incidents, the access log) for
 * "/": when the context's route is not the page the person is on, the page is closed and is never
 * named.
 */
export function nameableRoute(contextRoute: string, pathname: string): string | null {
  const here = pathOf(pathname);
  return pathOf(contextRoute) === here ? here : null;
}

/** The opener's words: "Ask about <page>", or "Ask the Assistant" with no page to name. */
export type PillWords =
  | { key: "console.assistant.pill.askAbout"; vars: { page: string } }
  | { key: "console.assistant.pill.ask"; vars?: undefined };

export function pillWords(page: string | null): PillWords {
  const name = page?.trim();
  return name
    ? { key: "console.assistant.pill.askAbout", vars: { page: name } }
    : { key: "console.assistant.pill.ask" };
}

/** What the "Looking at" chip shows: the record, else the page, else nothing. */
export type LookingAtView =
  | { source: "record"; kind: string | null; label: string }
  | { source: "page"; kind: "page"; label: string }
  | null;

export function lookingAtView(
  record: { kind: string | null; label: string | null },
  page: string | null,
): LookingAtView {
  const recordLabel = record.label?.trim();
  if (recordLabel) return { source: "record", kind: record.kind, label: recordLabel };
  const pageLabel = page?.trim();
  return pageLabel ? { source: "page", kind: "page", label: pageLabel } : null;
}
