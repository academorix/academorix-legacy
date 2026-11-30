import type { JurisdictionProfile, LocalizedText } from "@academorix/oversight-api";

import { pickText, type AppLocale } from "./locales.function";

/*
 * The words of a jurisdiction (licence, inspection, case, warning, area, office) come from the
 * authority's profile, never from a screen (apps/academorix/docs/src/internal/standards/ui.md 5h). A message says
 * "{Inspections} today"; this fills `{Inspections}` with the authority's word in the reader's
 * language. The same forms as the web app (`apps/oversight/oversight/src/components/i18n/i18n.tsx` `termValues`), so a
 * message reads the same on both.
 *
 * Pure: `word` looks a catalogue key up (with an English fallback), so this runs in node.
 */

export type ProfileTerms = Pick<JurisdictionProfile, "terms"> &
  Partial<Pick<JurisdictionProfile, "termOverrides" | "levels" | "organisation" | "minCount">>;

const DEFAULT_TERMS: JurisdictionProfile["terms"] = {
  licence: "licence",
  inspection: "inspection",
  case: "case",
  warning: "warning",
  bands: "standards",
};

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** A word put inside a sentence: lower case where the language has case (Arabic has none). */
export function inSentence(word: string, locale: AppLocale): string {
  return locale === "ar" ? word : word.toLocaleLowerCase(locale);
}

export function termValues(
  profile: ProfileTerms | null,
  locale: AppLocale,
  word: (key: string, fallback: string) => string,
): Record<string, string | number> {
  const terms = profile?.terms ?? DEFAULT_TERMS;
  const text = (t: LocalizedText) => pickText(t, locale);
  const out: Record<string, string | number> = { minCount: profile?.minCount ?? 6 };

  for (const name of ["licence", "inspection", "case", "warning"] as const) {
    const base = `oversight.term.${name}.${terms[name]}`;
    const custom = profile?.termOverrides?.[name];
    const one = custom ? text(custom.one) : word(`${base}.one`, name);
    const many = custom ? text(custom.many) : word(`${base}.many`, `${name}s`);
    out[name] = one;
    out[`${name}s`] = many;
    out[cap(name)] = custom ? cap(one) : word(`${base}.cap`, cap(one));
    out[`${cap(name)}s`] = custom ? cap(many) : word(`${base}.capMany`, cap(many));
    out[`the${cap(name)}`] = custom ? one : word(`${base}.the`, `the ${one}`);
    out[`the${cap(name)}s`] = custom ? many : word(`${base}.theMany`, `the ${many}`);
  }
  // Who carries out an inspection takes the word of the authority's term for it.
  const visit = `oversight.term.inspection.${terms.inspection}`;
  out.inspector = word(`${visit}.person`, "inspector");
  out.inspectors = word(`${visit}.people`, "inspectors");
  out.Inspector = word(`${visit}.personCap`, "Inspector");
  out.Inspectors = word(`${visit}.peopleCap`, "Inspectors");
  out.licensed = word(`oversight.term.licence.${terms.licence}.done`, "licensed");
  out.Licensed = word(`oversight.term.licence.${terms.licence}.doneCap`, "Licensed");
  out.licensing = word(`oversight.term.licence.${terms.licence}.field`, "licensing");

  const leaf = profile?.levels?.[profile.levels.length - 1];
  const area = leaf ? text(leaf.label) : word("oversight.term.area.one", "area");
  const areas = leaf ? text(leaf.labelPlural) : word("oversight.term.area.many", "areas");
  out.area = inSentence(area, locale);
  out.areas = inSentence(areas, locale);
  out.Area = area;
  out.Areas = areas;
  const unit = profile?.organisation
    ? text(profile.organisation.unitLabel)
    : word("oversight.term.unit.one", "office");
  const units = profile?.organisation
    ? text(profile.organisation.unitLabelPlural)
    : word("oversight.term.unit.many", "offices");
  out.unit = inSentence(unit, locale);
  out.units = inSentence(units, locale);
  out.Unit = unit;
  out.Units = units;
  return out;
}

/** The band word of the authority's set ("Meets standards" or "Compliant"). */
export function bandKey(profile: ProfileTerms | null, band: string): string {
  return `oversight.band.${profile?.terms.bands ?? "standards"}.${band}`;
}
