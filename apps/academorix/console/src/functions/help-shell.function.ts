/*
 * The help shell's pure pieces (ACA-3739, board "Panels", Shell · Help): the help panel's "Search help"
 * link, the count beside its "What's new" foot entry, and the "What's new" dialog's per-item
 * pictogram, action link ("Show me", "Try it") and release day. No React, no I/O.
 */
import type { PictogramName, UiPictogramName } from "@academorix/brand/pictograms";

import type { WhatsNewEntry } from "./whats-new-notes.function.ts";

/**
 * The Help Centre search for `query`: the served `searchUrl` with `q` set. Null when no Help Centre
 * is set (`searchUrl` is "", ACA-2124), the address is not https, or the query is blank.
 */
export function helpSearchHref(searchUrl: string, query: string): string | null {
  const q = query.trim();
  if (!searchUrl || !q) return null;
  let url: URL;
  try {
    url = new URL(searchUrl);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  url.searchParams.set("q", q);
  return url.toString();
}

/** The count beside the help panel's "What's new": the due release's console highlights, else none. */
export function whatsNewCount(
  due: { readonly items: { readonly console: readonly unknown[] } } | null,
): number {
  return due ? due.items.console.length : 0;
}

/** What an item's action link does: open a console page, or the full note on the web. */
export type WhatsNewAction =
  | { kind: "show" | "try"; to: string; external: false }
  | { kind: "show"; href: string; external: true };

/** The built-in console highlights' pages and pictograms, by item id (`whatsNew.console.<id>.title`). */
const BUILT_IN: Readonly<
  Record<string, { kind: "show" | "try"; to: string; pictogram: PictogramName | UiPictogramName }>
> = {
  commandCenter: { kind: "try", to: "/", pictogram: "report" },
  people: { kind: "show", to: "/people", pictogram: "athlete" },
  tables: { kind: "try", to: "/athletes", pictogram: "ui-filter" },
};

const BUILT_IN_KEY = /^whatsNew\.console\.([A-Za-z0-9]+)\.title\|/;

const builtIn = (entry: WhatsNewEntry) => {
  const id = BUILT_IN_KEY.exec(entry.key)?.[1];
  return id && Object.hasOwn(BUILT_IN, id) ? BUILT_IN[id] : null;
};

/**
 * An item's action link. A note with an https link: "Show me" opens it. A built-in highlight with a
 * console page: "Show me" or "Try it" opens that page. Anything else: no link.
 */
export function whatsNewAction(entry: WhatsNewEntry): WhatsNewAction | null {
  if (entry.href && entry.href.startsWith("https://"))
    return { kind: "show", href: entry.href, external: true };
  const known = builtIn(entry);
  return known ? { kind: known.kind, to: known.to, external: false } : null;
}

/** An item's pictogram tile: the built-in highlight's own, else the brand's "next" mark. */
export function whatsNewPictogram(entry: WhatsNewEntry): PictogramName | UiPictogramName {
  return builtIn(entry)?.pictogram ?? "next";
}

/**
 * A release's day for the dialog header ("19 Oct 2026"), in the viewer's language; the ISO day as
 * given when it cannot be read. The day is the UTC day the release shipped.
 */
export function releaseDay(date: string, locale: string): string {
  const at = Date.parse(date);
  if (Number.isNaN(at)) return date;
  try {
    return new Intl.DateTimeFormat(locale, {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    }).format(at);
  } catch {
    return new Intl.DateTimeFormat("en", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    }).format(at);
  }
}
