import type { SiteChoice, SiteDocumentV2, SiteLocale } from "@academorix/domain";

/*
 * The records a panel can name from what the site already shows (an open day's place, a form's
 * branch): pure, so the panels and a test share it.
 */

/** One record a panel can name: the words the academy typed for it, and a second line. */
export interface DraftOption {
  choice: SiteChoice;
  label: string;
  address: string;
}

/**
 * The records of one live kind the site's pages choose (once each, page order): the branches a
 * Branches section shows or the programmes a Programmes section shows, with the academy's own
 * public words. A choice with no words in the default language is not offered (it could not be
 * saved as a place).
 */
export function draftChoices(
  doc: SiteDocumentV2 | null,
  kind: "branches" | "programmes",
  lang: SiteLocale,
  defaultLocale: SiteLocale,
): DraftOption[] {
  if (!doc) return [];
  const seen = new Set<string>();
  const out: DraftOption[] = [];
  for (const page of doc.pages)
    for (const s of page.sections) {
      if (s.kind !== kind) continue;
      for (const c of (s as { items?: SiteChoice[] }).items ?? []) {
        if (seen.has(c.ref) || !c.label[defaultLocale]?.trim()) continue;
        seen.add(c.ref);
        out.push({
          choice: c,
          label: c.label[lang] || c.label[defaultLocale] || "",
          address: c.address?.[lang] || c.address?.[defaultLocale] || "",
        });
      }
    }
  return out;
}
