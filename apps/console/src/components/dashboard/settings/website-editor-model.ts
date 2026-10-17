import {
  SITE_LIMITS,
  type SiteDocument,
  type SiteLink,
  type SiteLocale,
  type SiteSection,
  type SiteSectionKind,
  type SiteText,
} from "@academorix/domain";

/*
 * Pure edits behind Settings → Website (ADR-0021, row 15.22). The editor writes one language at
 * a time; the other languages of the same text are kept.
 */

/** `t` with `lang` set to `value`; an emptied language is dropped, an empty text is `{}`. */
export function withText(t: SiteText | undefined, lang: SiteLocale, value: string): SiteText {
  const next: SiteText = { ...t };
  if (value === "") delete next[lang];
  else next[lang] = value;
  return next;
}

/** `list` with the item at `i` moved one place up (-1) or down (+1); out of range = unchanged. */
export function move<T>(list: readonly T[], i: number, by: -1 | 1): T[] {
  const j = i + by;
  if (i < 0 || i >= list.length || j < 0 || j >= list.length) return [...list];
  const next = [...list];
  [next[i], next[j]] = [next[j]!, next[i]!];
  return next;
}

export const removeAt = <T>(list: readonly T[], i: number): T[] => list.filter((_, k) => k !== i);

export const replaceAt = <T>(list: readonly T[], i: number, item: T): T[] =>
  list.map((x, k) => (k === i ? item : x));

/** A new section of `kind` with placeholder-free empty texts (the editor asks for them). */
export function newSection(kind: SiteSectionKind): SiteSection {
  switch (kind) {
    case "hero":
      return { kind, title: {} };
    case "text":
      return { kind, body: {} };
    case "features":
      return { kind, items: [{ title: {}, body: {} }] };
    case "cta":
      return { kind, title: {}, link: newLink() };
    case "contact":
      return { kind };
  }
}

export const newLink = (): SiteLink => ({ label: {}, href: "/" });

/** The first free `/page`, `/page-2` … path, so a new page never collides. */
export function freePath(doc: SiteDocument): string {
  const used = new Set(doc.pages.map((p) => p.path));
  for (let n = 1; ; n++) {
    const p = n === 1 ? "/page" : `/page-${n}`;
    if (!used.has(p)) return p;
  }
}

/** `doc` with a new empty page appended (null when the page limit is reached). */
export function addPage(doc: SiteDocument): SiteDocument | null {
  if (doc.pages.length >= SITE_LIMITS.pages) return null;
  return { ...doc, pages: [...doc.pages, { path: freePath(doc), title: {}, sections: [] }] };
}

/** The draft differs from what the server has. */
export const isDirty = (draft: SiteDocument, saved: SiteDocument) =>
  JSON.stringify(draft) !== JSON.stringify(saved);
